import { test, expect, beforeAll } from "bun:test";
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const fixturesDir = join(here, "fixtures");
const require = createRequire(import.meta.url);

type NapiModule = Record<string, unknown>;

let napiModule: NapiModule;

beforeAll(() => {
  const nodeFile = readdirSync(repoRoot).find(
    (f) => f.startsWith("bun_plugin_demo.") && f.endsWith(".node"),
  );
  if (!nodeFile) {
    throw new Error(
      `No .node addon found at ${repoRoot}. Run \`bun run build\` before \`bun test\`.`,
    );
  }
  napiModule = require(join(repoRoot, nodeFile)) as NapiModule;
});

async function buildWithPlugin(entryPath: string): Promise<string> {
  const result = await Bun.build({
    entrypoints: [entryPath],
    target: "bun",
    plugins: [
      {
        name: "replace-foo-with-bar",
        setup(build) {
          build.onBeforeParse(
            { filter: /\.tsx?$/, namespace: "file" },
            { napiModule, symbol: "replace_foo_with_bar" },
          );
        },
      },
    ],
  });
  expect(result.success).toBe(true);
  expect(result.outputs.length).toBeGreaterThan(0);
  return await result.outputs[0]!.text();
}

test("rewrites every `foo` to `bar` in a realistic tsx file", async () => {
  const out = await buildWithPlugin(join(fixturesDir, "happy.tsx"));
  expect(out).not.toMatch(/\bfoo\b/);
  expect(out).toContain("bar was here");
  expect(out).toContain('{ bar: "friend" }');
});

test("leaves files with no `foo` unaffected", async () => {
  const out = await buildWithPlugin(join(fixturesDir, "no-match.tsx"));
  expect(out).not.toContain("bar");
  expect(out).toContain("hello world");
});

test("handles multibyte unicode without corrupting surrounding characters", async () => {
  const out = await buildWithPlugin(join(fixturesDir, "unicode.tsx"));

  // Core invariant: plugin rewrote foo→bar and preserved the transformation
  // count. This part is stable across Bun versions.
  expect(out).not.toMatch(/\bfoo\b/);
  expect((out.match(/\bbar\b/g) ?? []).length).toBeGreaterThanOrEqual(2);

  // Secondary invariant: the unicode chunks survive the round-trip.
  // NOTE: Bun currently escapes non-ASCII to \uXXXX / \xNN sequences in
  // bundled output. If a future Bun version emits raw UTF-8 instead, these
  // `toContain` calls will fail. That's a signal to update the test (the
  // plugin itself is unaffected), not evidence of a real regression.
  expect(out).toContain("\\u65E5\\u672C\\u8A9E"); // 日本語
  expect(out).toContain("\\u4E2D\\u6587"); // 中文
  expect(out).toContain("\\uD83C\\uDF89"); // 🎉 (surrogate pair)
  expect(out).toContain("\\xF1o\\xF1o"); // ñoño
});

test("rewrites `foo` inside string literals and template literals", async () => {
  const out = await buildWithPlugin(join(fixturesDir, "strings-and-comments.tsx"));
  expect(out).not.toMatch(/\bfoo\b/);
  expect(out).toContain("bar inside a string literal");
  expect(out).toContain("templated bar");
});

test("the NAPI module loads and exposes the expected registration symbol", () => {
  expect(typeof napiModule).toBe("object");
  // `define_bun_plugin!` in lib.rs expands to `#[napi] fn bun_plugin_register`,
  // which napi-rs exports under the camelCased name `bunPluginRegister`.
  // If this symbol disappears, native plugin registration is broken.
  expect(napiModule).toHaveProperty("bunPluginRegister");
  expect(typeof (napiModule as { bunPluginRegister: unknown }).bunPluginRegister).toBe("function");
});

test("preserves the loader for .tsx inputs (TypeScript types get stripped in output)", async () => {
  // The plugin reads `handle.output_loader()` and passes it back unchanged
  // when setting the rewritten source. If the loader were mis-routed (e.g.,
  // downgraded to plain JS), Bun's parser would leave TypeScript annotations
  // in the output instead of stripping them.
  const out = await buildWithPlugin(join(fixturesDir, "happy.tsx"));
  // Type annotations present in the source:
  //   name: string
  //   : string (return type)
  //   : { foo: string }
  // All should be stripped in the bundled JS if loader was preserved as TSX.
  expect(out).not.toMatch(/:\s*string/);
  expect(out).not.toMatch(/:\s*\{\s*\w+:\s*string\s*\}/);
  // Runtime values should remain.
  expect(out).toContain("greet");
});

test("rejects source files that exceed the 100 MiB size guard (end-to-end)", async () => {
  // Mirrors the Rust unit-level check, but exercises the full Bun.build
  // pipeline so we'd catch regressions where the guard is bypassed between
  // the NAPI boundary and Rust code.
  const oversizeDir = join(repoRoot, "dist", "oversize-test");
  const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  mkdirSync(oversizeDir, { recursive: true });
  const oversizePath = join(oversizeDir, "oversize.tsx");
  // 100 MiB is the hardcoded MAX_SOURCE_BYTES in lib.rs; we write one byte
  // over to force the reject path.
  const MAX_MIB = 100;
  const contents = "a".repeat(MAX_MIB * 1024 * 1024 + 1);
  writeFileSync(oversizePath, contents);

  // Bun's plugin-error propagation can surface either as (a) a thrown
  // exception from Bun.build, or (b) result.success=false with messages in
  // result.logs, depending on internal timing. The contract we test is "the
  // guard fires with a recognizable error" — not the exact propagation
  // path.
  let errorText = "";
  let errored = false;
  try {
    const result = await Bun.build({
      entrypoints: [oversizePath],
      target: "bun",
      plugins: [
        {
          name: "replace-foo-with-bar",
          setup(build) {
            build.onBeforeParse(
              { filter: /\.tsx?$/, namespace: "file" },
              { napiModule, symbol: "replace_foo_with_bar" },
            );
          },
        },
      ],
    });
    if (!result.success) {
      errored = true;
      errorText = JSON.stringify(result.logs);
    }
  } catch (err) {
    errored = true;
    errorText = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
  } finally {
    rmSync(oversizeDir, { recursive: true, force: true });
  }

  // End-to-end contract: Bun reacts to the plugin error by failing the
  // build. The specific error text ("exceeds plugin limit") is asserted in
  // the Rust unit tests (see `rejects_oversize_input` in `src/lib.rs`) —
  // Bun's current JS boundary does not propagate the plugin's error
  // message into the caught exception (throws a generic "Bundle failed"),
  // so we can only rely on the failure signal here.
  expect(errored).toBe(true);
  expect(errorText.length).toBeGreaterThan(0);
}, 30_000);
