/**
 * Benchmark: native (Rust NAPI) plugin vs JS plugin, both applying
 * `foo` → `bar` to source code through Bun.build's onBeforeParse hook.
 *
 * Run:   bun run bench
 *
 * The bench measures end-to-end Bun.build time, which includes:
 *  - JS/native plugin invocation cost
 *  - Bundler overhead (resolve + parse + emit)
 *  - File I/O for writing outputs
 *
 * Bundler overhead is constant across both variants, so the *delta*
 * between the two ops/sec is attributable to the plugin boundary.
 */
import { Bench } from "tinybench";
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// napi-rs generates index.js — the platform-triple dispatcher. Import it
// rather than rolling our own .node lookup.
import napiModule from "../index.js";
import { formatBuildDiagnostics } from "../tests/helpers/bun-build-diagnostics.ts";

assert(napiModule, "NAPI module failed to load from ../index.js (did you run `bun run build`?).");

// Isolate each run in its own OS-level temp directory so concurrent bench
// invocations cannot collide on a shared path, and cleanup is scoped to
// just the temp dir. Everything after mkdtempSync is wrapped in try/finally
// so an exception during fixture setup still cleans up the temp dir.
const benchDir = mkdtempSync(join(tmpdir(), "bun-plugin-bench-"));
try {
  const fixturePath = join(benchDir, "fixture.tsx");
  const lines: string[] = [];
  for (let i = 0; i < 500; i++) {
    lines.push(`export const foo${i} = "foo value ${i} foo again";`);
    lines.push(`// comment mentioning foo in line ${i}`);
  }
  lines.push("console.log(Object.keys(globalThis).length);");
  const fixtureText = lines.join("\n");
  writeFileSync(fixturePath, fixtureText, "utf8");
  const fixtureSize = fixtureText.length;
  const fooCount = (fixtureText.match(/foo/g) ?? []).length;

  function assertBuildOk(
    label: string,
    result: { success: boolean; logs: ReadonlyArray<unknown> },
  ): void {
    // tinybench silently absorbs thrown errors per-op; surface logs to stderr
    // so failures don't degrade into "one variant mysteriously ran zero ops."
    if (result.logs.length > 0) {
      console.warn(`[${label}] Bun.build logs:\n${formatBuildDiagnostics(result.logs)}`);
    }
    if (!result.success) {
      throw new Error(
        `[${label}] Bun.build failed\n${formatBuildDiagnostics(result.logs)}`,
      );
    }
  }

  async function buildWithNativePlugin(): Promise<void> {
    const result = await Bun.build({
      entrypoints: [fixturePath],
      target: "bun",
      plugins: [
        {
          name: "replace-foo-with-bar-native",
          setup(build) {
            build.onBeforeParse(
              { filter: /\.tsx?$/, namespace: "file" },
              { napiModule, symbol: "replace_foo_with_bar" },
            );
          },
        },
      ],
    });
    assertBuildOk("native", result);
  }

  async function buildWithJsPlugin(): Promise<void> {
    const result = await Bun.build({
      entrypoints: [fixturePath],
      target: "bun",
      plugins: [
        {
          name: "replace-foo-with-bar-js",
          setup(build) {
            build.onLoad({ filter: /\.tsx?$/, namespace: "file" }, async ({ path }) => {
              const contents = await Bun.file(path).text();
              return { loader: "tsx", contents: contents.replaceAll("foo", "bar") };
            });
          },
        },
      ],
    });
    assertBuildOk("js", result);
  }

  async function buildWithNoPlugin(): Promise<void> {
    const result = await Bun.build({
      entrypoints: [fixturePath],
      target: "bun",
    });
    assertBuildOk("baseline", result);
  }

  console.log(`Fixture: ${fixtureSize.toLocaleString()} bytes, ${fooCount} foo occurrences`);
  console.log("Each sample = one full Bun.build invocation.\n");

  const bench = new Bench({ name: "bun-plugin-demo: native vs JS", time: 2000 });
  bench
    .add("baseline (no plugin)", buildWithNoPlugin)
    .add("native onBeforeParse (Rust)", buildWithNativePlugin)
    .add("JS onLoad (equivalent)", buildWithJsPlugin);

  await bench.run();

  console.log(bench.name);
  console.table(bench.table());
} finally {
  rmSync(benchDir, { recursive: true, force: true });
}
