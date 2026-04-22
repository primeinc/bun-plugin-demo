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
import { createRequire } from "node:module";
import { readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const require = createRequire(import.meta.url);

// Load the native addon.
const nodeFile = readdirSync(repoRoot).find(
  (f) => f.startsWith("bun_plugin_demo.") && f.endsWith(".node"),
);
if (!nodeFile) {
  console.error("No .node addon found. Run `bun run build` first.");
  process.exit(1);
}
const napiModule = require(join(repoRoot, nodeFile));

// Synthesize a fixture with a realistic density of `foo` occurrences.
const benchDir = join(repoRoot, "dist", "bench");
mkdirSync(benchDir, { recursive: true });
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
  if (!result.success) throw new Error("native build failed");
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
  if (!result.success) throw new Error("js build failed");
}

async function buildWithNoPlugin(): Promise<void> {
  const result = await Bun.build({
    entrypoints: [fixturePath],
    target: "bun",
  });
  if (!result.success) throw new Error("no-plugin build failed");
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
