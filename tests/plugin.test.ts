import { test, expect } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
// napi-rs generates index.js — a platform-triple dispatcher. Import the
// dispatcher instead of reaching for the .node file directly so the test
// exercises the same public import path downstream consumers will use.
import napiModule from "../index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, "fixtures");

// Bun.build returns BuildMessage / ResolveMessage objects. They extend
// Error, so `instanceof Error` usually catches them, but we still pull
// `level` and `message` explicitly — Copilot review found earlier pass
// relied on String(l) which could collapse to "[object Object]" for any
// plain diagnostic object that doesn't extend Error.
function formatDiagnosticEntry(log: unknown): string {
  if (log instanceof Error) return `${log.name}: ${log.message}`;
  if (typeof log === "string") return log;
  if (log && typeof log === "object") {
    const record = log as { level?: unknown; message?: unknown; text?: unknown };
    const level = typeof record.level === "string" ? `${record.level}: ` : "";
    if (typeof record.message === "string") return `${level}${record.message}`;
    if (typeof record.text === "string") return `${level}${record.text}`;
    try {
      return JSON.stringify(log);
    } catch {
      return String(log);
    }
  }
  return String(log);
}

function formatBuildDiagnostics(logs: ReadonlyArray<unknown>): string {
  if (logs.length === 0) return "(no logs)";
  return logs.map(formatDiagnosticEntry).join("\n");
}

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
  // Surface any build diagnostics in the test output so CI failures are
  // diagnosable without re-running locally. We do not want silent swallowing
  // of warnings/errors — if the build produced logs, they get printed
  // regardless of success, and a hard failure throws with the full set.
  if (result.logs.length > 0) {
    console.warn(
      `Bun.build produced ${result.logs.length} log(s) for ${entryPath}:\n${formatBuildDiagnostics(result.logs)}`,
    );
  }
  if (!result.success) {
    throw new Error(
      `Bun.build failed for ${entryPath}\n${formatBuildDiagnostics(result.logs)}`,
    );
  }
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
  const { mkdtempSync, openSync, ftruncateSync, closeSync, rmSync } = await import(
    "node:fs"
  );
  const { tmpdir } = await import("node:os");
  // Isolate this test's file in its own OS-level temp directory. A fixed
  // path under dist/ would collide across concurrent runs and a crashed
  // prior run could leave state that an unscoped rm would remove.
  const oversizeDir = mkdtempSync(join(tmpdir(), "bun-plugin-oversize-"));
  const oversizePath = join(oversizeDir, "oversize.tsx");
  // 100 MiB is the hardcoded MAX_SOURCE_BYTES in lib.rs; we size the file
  // one byte over to force the reject path without materializing >100 MiB
  // in JS memory (which would inflate CI RSS and can flake on constrained
  // runners).
  const MAX_MIB = 100;
  const oversizeBytes = MAX_MIB * 1024 * 1024 + 1;
  const fd = openSync(oversizePath, "w");
  try {
    ftruncateSync(fd, oversizeBytes);
  } finally {
    closeSync(fd);
  }

  // Bun surfaces plugin errors by throwing an AggregateError from
  // Bun.build, with the individual plugin error messages in `err.errors`.
  // We assert both the failure signal AND the specific error text so a
  // regression where the wrong error surfaces (or is silenced) would fail
  // this test — not just a degraded "any error at all" check.
  let caught: AggregateError | Error | undefined;
  try {
    await Bun.build({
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
  } catch (err) {
    caught = err as AggregateError | Error;
  } finally {
    rmSync(oversizeDir, { recursive: true, force: true });
  }

  expect(caught).toBeDefined();
  // AggregateError.errors carries the plugin's actual message.
  // If Bun ever changes this shape, update here — not by weakening the
  // assertion to "any error is fine."
  const aggregate = caught as AggregateError;
  expect(Array.isArray(aggregate.errors)).toBe(true);
  const joinedMessages = aggregate.errors
    .map((e) => (e instanceof Error ? e.message : String(e)))
    .join("\n");
  expect(joinedMessages).toMatch(/exceeds plugin limit/i);
}, 30_000);
