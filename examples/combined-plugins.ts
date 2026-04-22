/**
 * Combined plugin example — native (Rust) `onBeforeParse` + JS `onLoad`
 * working together in a single `Bun.build()` call.
 *
 * The native plugin (from this crate) rewrites every `foo` to `bar` in the
 * source bytes before Bun parses them. The JS plugin synthesizes a virtual
 * module named `plugin-env` that exposes a snapshot of process.env.
 *
 * Together they demonstrate the full Bun plugin surface: native lifecycle
 * hooks for parser-thread-speed transformations, plus JS hooks for dynamic
 * module synthesis that doesn't need the perf budget of native.
 *
 * Run:  bun run examples/combined-plugins.ts
 */
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// napi-rs generates index.js — a platform-triple dispatcher. Use it
// instead of rolling our own .node lookup.
import napiModule from "../index.js";

assert(napiModule, "NAPI module failed to load from ../index.js (did you run `bun run build`?).");

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");

// 2. Write a temporary entry file that imports both the normal source (which
//    the native plugin will rewrite) and the virtual env module (which the JS
//    plugin will synthesize). Uses mkdtempSync so concurrent example runs
//    don't collide on a shared dist/examples path, and cleanup is scoped.
const tmpDir = mkdtempSync(join(tmpdir(), "bun-plugin-example-"));
const entryPath = join(tmpDir, "combined-entry.tsx");
// The synthesized entry lives outside the repo, so use a relative path
// back to app.tsx rather than a repo-relative `../../app` (which only
// worked when the entry sat under `dist/examples/`).
const appImport = relative(tmpDir, join(repoRoot, "app")).split("\\").join("/");
writeFileSync(
  entryPath,
  `
import env from "plugin-env";
import { greet } from "${appImport}";

console.log("foo-token becomes bar via native plugin:", "foo");
console.log("env injected via JS plugin, PATH is a string:", typeof env.PATH === "string");
console.log(greet("world"));
`.trim(),
  "utf8",
);

// 3. Run Bun.build with BOTH plugins active.
try {
  const result = await Bun.build({
    entrypoints: [entryPath],
    outdir: join(tmpDir, "out"),
    target: "bun",
    plugins: [
      // Native plugin — rewrites foo to bar at the byte level.
      {
        name: "replace-foo-with-bar (native)",
        setup(build) {
          build.onBeforeParse(
            { filter: /\.tsx?$/, namespace: "file" },
            { napiModule, symbol: "replace_foo_with_bar" },
          );
        },
      },
      // JS plugin — synthesizes a virtual `plugin-env` module.
      //
      // SECURITY NOTE: This demo exposes ONLY an explicit allowlist of env
      // variables. Real plugins that inject process.env wholesale will leak
      // credentials (AWS_SECRET_ACCESS_KEY, *_TOKEN, etc.) into the bundled
      // output, which is usually committed or shipped to clients. Always
      // allowlist — never blanket-include process.env in a build artifact.
      {
        name: "plugin-env (js)",
        setup(build) {
          build.onResolve({ filter: /^plugin-env$/ }, () => ({
            path: "plugin-env",
            namespace: "env-ns",
          }));
          build.onLoad({ filter: /.*/, namespace: "env-ns" }, () => {
            const allowlist = ["NODE_ENV", "CI", "PATH"] as const;
            const safeEnv: Record<string, string | undefined> = {};
            for (const key of allowlist) safeEnv[key] = process.env[key];
            return {
              loader: "js",
              contents: `export default ${JSON.stringify(safeEnv)};`,
            };
          });
        },
      },
    ],
  });

  console.log("\n=== BUILD RESULT ===");
  console.log("success:", result.success);
  for (const log of result.logs) console.log(log);
  assert(result.success, "Bun.build failed — see logs above.");

  const [output] = result.outputs;
  assert(output, "No build output produced.");
  const bundled = await output.text();
  console.log(`\n--- ${output.path} (first 800 chars) ---`);
  console.log(bundled.slice(0, 800) + (bundled.length > 800 ? "\n..." : ""));

  // 4. Verify both plugins ran.
  const nativePluginDidItsJob = !/\bfoo-token\b/.test(bundled) && /\bbar-token\b/.test(bundled);
  const jsPluginDidItsJob = bundled.includes("env injected via JS plugin");
  console.log("\n--- plugin verification ---");
  console.log(`native onBeforeParse rewrote 'foo-token' → 'bar-token': ${nativePluginDidItsJob}`);
  console.log(`JS onLoad injected virtual module:                      ${jsPluginDidItsJob}`);

  assert(nativePluginDidItsJob, "native onBeforeParse did not rewrite 'foo-token' → 'bar-token'");
  assert(jsPluginDidItsJob, "JS onLoad did not inject the virtual module");
  console.log("\nPROOF: both native and JS plugins contributed to the final bundle.");
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
