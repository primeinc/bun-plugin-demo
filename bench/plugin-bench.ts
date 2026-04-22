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

assert(napiModule, "NAPI module failed to load from ../index.js (did you run `bun run build`?).");

// Synthesize a fixture with a realistic density of `foo` occurrences.
// Isolate each run in its own OS-level temp directory so concurrent bench
// invocations cannot collide on a shared dist/bench path, and cleanup is
// scoped to just the temp dir.
const benchDir = mkdtempSync(join(tmpdir(), "bun-plugin-bench-"));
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

// Bun.build returns BuildMessage / ResolveMessage objects. They extend
// Error, so `instanceof Error` usually catches them, but we still read
// `level` / `message` / `text` explicitly so a diagnostic object that
// doesn't extend Error can't collapse to "[object Object]".
function formatLogEntry(log: unknown): string {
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

function formatLogs(logs: ReadonlyArray<unknown>): string {
  if (logs.length === 0) return "(no logs)";
  return logs.map(formatLogEntry).join("\n");
}

function assertBuildOk(label: string, result: { success: boolean; logs: ReadonlyArray<unknown> }): void {
  // tinybench silently absorbs thrown errors per-op; surface logs to stderr
  // so failures don't degrade into "one variant mysteriously ran zero ops."
  if (result.logs.length > 0) {
    console.warn(`[${label}] Bun.build logs:\n${formatLogs(result.logs)}`);
  }
  if (!result.success) {
    throw new Error(`[${label}] Bun.build failed\n${formatLogs(result.logs)}`);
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

try {
  await bench.run();

  console.log(bench.name);
  console.table(bench.table());
} finally {
  rmSync(benchDir, { recursive: true, force: true });
}
