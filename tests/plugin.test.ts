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
