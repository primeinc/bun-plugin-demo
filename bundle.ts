import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const nodeFile = readdirSync(here).find(
  (f) => f.startsWith("bun_plugin_demo.") && f.endsWith(".node"),
);
if (!nodeFile) {
  console.error("No .node addon found. Run `bun run build` first.");
  process.exit(1);
}
console.log(`Loading native plugin: ${nodeFile}`);
const napiModule = require(join(here, nodeFile));

const entry = "./app.tsx";
const originalSource = await Bun.file(join(here, "app.tsx")).text();
const fooInOriginal = (originalSource.match(/foo/g) ?? []).length;

const result = await Bun.build({
  entrypoints: [entry],
  outdir: "./dist",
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

console.log("\n=== BUILD RESULT ===");
console.log("success:", result.success);
for (const log of result.logs) console.log("log:", log);

for (const out of result.outputs) {
  const text = await out.text();
  const fooCount = (text.match(/\bfoo\b/g) ?? []).length;
  const barCount = (text.match(/\bbar\b/g) ?? []).length;
  console.log(`\n--- ${out.path} ---`);
  console.log(text);
  console.log("---");
  console.log(`'foo' in original app.tsx : ${fooInOriginal}`);
  console.log(`'foo' in bundled output   : ${fooCount}`);
  console.log(`'bar' in bundled output   : ${barCount}`);
  if (fooInOriginal > 0 && fooCount === 0 && barCount > 0) {
    console.log(
      `PROOF: plugin rewrote every 'foo' to 'bar' before parse. ` +
        `(${fooInOriginal - barCount} of ${fooInOriginal} were stripped as type annotations.)`,
    );
  } else {
    console.log("UNEXPECTED: replacement did not occur as expected.");
    process.exit(1);
  }
}
