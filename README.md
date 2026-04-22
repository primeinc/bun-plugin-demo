# bun-plugin-demo

[![CI](https://github.com/primeinc/bun-plugin-demo/actions/workflows/ci.yml/badge.svg)](https://github.com/primeinc/bun-plugin-demo/actions/workflows/ci.yml)
[![Rust](https://img.shields.io/badge/rust-1.95%2B-orange?logo=rust)](https://www.rust-lang.org)
[![Bun](https://img.shields.io/badge/bun-1.3%2B-ff69b4?logo=bun)](https://bun.sh)
[![License: MIT OR Apache-2.0](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue)](#license)

A reference implementation of a **native Bun plugin written in Rust**,
demonstrating Bun's `onBeforeParse` lifecycle hook. The plugin rewrites
every `foo` to `bar` in TypeScript/TSX source files before Bun's parser
sees them.

The 11-line plugin is almost beside the point. The repo exists to show the
**complete toolchain wiring** — Rust crate → NAPI addon → Bun bundler → CI
— in the smallest project that still hits every piece of the production
path.

---

## Table of contents

- [Why this repo](#why-this-repo)
- [Quick start](#quick-start)
- [Architecture](#architecture)
- [Plugin API tour](#plugin-api-tour)
- [Performance: native vs JS plugins](#performance-native-vs-js-plugins)
- [Debugging](#debugging)
- [Troubleshooting](#troubleshooting)
- [Extending the plugin](#extending-the-plugin)
- [Post-push setup](#post-push-setup)
- [Supply-chain posture](#supply-chain-posture)
- [Project layout](#project-layout)
- [What's NOT in scope](#whats-not-in-scope)
- [Acknowledgements](#acknowledgements)
- [License](#license)

---

## Why this repo

Bun plugins written in JavaScript are single-threaded and pay a
UTF-8 ↔ UTF-16 conversion cost on every source buffer that crosses the
JS boundary. For hot-path transformations applied to every module in a
large bundle, this overhead stacks up.

Native plugins — compiled Rust exposed via Node-API (NAPI) — run directly
on Bun's parser threads with zero string-conversion overhead. The tradeoff
is build complexity: you need a Rust toolchain, a cross-platform CI
matrix, and an npm-publishable artifact for each target triple.

This repo demonstrates the minimum viable scaffold for that tradeoff,
hardened to a level that would survive code review in a security-conscious
codebase: pinned action SHAs, license policy, CVE gating, pedantic lints,
size-bounded input, unit + integration tests, dual-license.

**Scope note:** this is a *scaffolding reference*, not a *domain reference*.
The plugin payload itself is a trivial `foo` → `bar` rewrite chosen for
how cleanly it demonstrates the NAPI boundary. If you fork this for a
production plugin in any domain (fintech, PII handling, etc.), the
scaffolding is the keep; the plugin code is the throw.

## Quick start

Requirements:

- **Rust** 1.95+ (stable) — pinned via `rust-toolchain.toml`
- **Bun** 1.3+ — pinned via `engines` field
- **Platform build tools:**
  - Windows: MSVC + Windows 10 SDK
  - Linux: `build-essential`, `pkg-config`
  - macOS: Xcode Command Line Tools

```bash
bun install            # installs @napi-rs/cli + @types/bun + typescript + tinybench
bun run build          # compiles Rust → bun_plugin_demo.<triple>.node
bun test               # runs the integration suite (tests/plugin.test.ts)
```

The full CI gauntlet locally:

```bash
bun run ci             # lint + fmt:check + typecheck + build + test
```

The integration tests in `tests/plugin.test.ts` exercise the plugin
end-to-end against real `Bun.build()` invocations with multiple fixtures
(happy path, no-match, unicode, strings/comments, oversize rejection,
loader preservation, module symbol exposure). The canonical way to see
the plugin work is to run `bun test` and read the output.

## Architecture

```
                  ┌──────────────────────────────────────────┐
                  │              Bun bundler                 │
                  │  ┌───────────────┐   ┌───────────────┐   │
  entry.tsx  ───▶ │  │ resolve       │──▶│ read bytes    │   │
                  │  └───────────────┘   └───────┬───────┘   │
                  │                              │           │
                  │                              ▼           │
                  │                   ┌──────────────────┐   │
                  │                   │  onBeforeParse   │   │  parser thread
                  │                   │   hook (native)  │◀──┼──── one of N
                  │                   └─────────┬────────┘   │
                  │                             │            │
                  └─────────────────────────────┼────────────┘
                                                │
                                                ▼
                          ┌─────────────────────────────────────┐
                          │  bun_plugin_demo.<triple>.node      │
                          │  (NAPI cdylib, Rust)                │
                          │                                     │
                          │   fn replace_foo_with_bar(&mut     │
                          │       OnBeforeParse) -> Result<()>  │
                          │                                     │
                          │   rewrite(input) -> "foo"→"bar"     │
                          └─────────────────────────────────────┘
                                                │
                          ┌─────────────────────┼────────────┐
                          │                     ▼            │
                          │   ┌───────────────────────────┐  │
                          │   │  rewritten source bytes   │  │
                          │   │  returned to Bun          │  │
                          │   └─────────────┬─────────────┘  │
                          │                 │                │
                          │                 ▼                │
                          │   ┌───────────────────────────┐  │
                          │   │  Bun parses (TS → JS,     │  │
                          │   │  types stripped, etc.)    │  │
                          │   └─────────────┬─────────────┘  │
                          │                 │                │
                          │                 ▼                │
                          │          dist/<entry>.js         │
                          │                                  │
                          └──────────────────────────────────┘
```

Key property: **the plugin is multi-threaded**. `onBeforeParse` can be
called from any of Bun's parser worker threads. The Rust implementation
must be thread-safe — this one is because `rewrite()` is stateless.

## Plugin API tour

Bun exposes five lifecycle hooks. Only `onBeforeParse` supports native
(NAPI-backed) implementations; the rest are JS-only. This repo
demonstrates `onBeforeParse` (native) as the primary example and
`onResolve` + `onLoad` (JS) in the combined-plugins example.

| Hook               | Native? | Purpose |
|--------------------|---------|---------|
| `onStart`          | no      | Run once when a bundle begins |
| `onResolve`        | no      | Customize module resolution (rewrite import paths) |
| `onLoad`           | no      | Substitute module contents, synthesize virtual modules |
| **`onBeforeParse`** | **yes** | Transform source bytes before Bun's parser; runs on parser threads |
| `onEnd`            | no      | React to a completed bundle (e.g., upload artifacts) |

### Native `onBeforeParse` — this plugin's hook

```rust
// src/lib.rs
#[bun]
pub fn replace_foo_with_bar(handle: &mut bun_native_plugin::OnBeforeParse) -> Result<()> {
    let input = handle.input_source_code()?;
    let output = rewrite(&input)?;
    let loader = handle.output_loader();
    handle.set_output_source_code(output, loader);
    Ok(())
}
```

The `#[bun]` proc macro reads the parameter type (`&mut OnBeforeParse`) and
dispatches to the correct hook kind. `define_bun_plugin!` generates the
NAPI registration symbol Bun looks up at load time.

Wire it up JS-side:

```ts
// excerpt — see tests/plugin.test.ts or examples/combined-plugins.ts.
// Use createRequire to pull in the raw CommonJS module napi-rs generates.
// Bun's onBeforeParse validator requires the actual native binding object
// and rejects ESM namespace wrappers ("napiModule must be a Napi module
// which exports the BUN_PLUGIN_NAME symbol"), so a plain `import * as` or
// `import default` that relies on esModuleInterop is fragile across
// consumer tsconfigs. `createRequire` sidesteps both issues.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const napiModule = require("bun-plugin-demo");

await Bun.build({
  entrypoints: ["./app.tsx"],
  plugins: [{
    name: "replace-foo-with-bar",
    setup(build) {
      build.onBeforeParse(
        { filter: /\.tsx?$/, namespace: "file" },
        { napiModule, symbol: "replace_foo_with_bar" },
      );
    },
  }],
});
```

### Combined native + JS example

See `examples/combined-plugins.ts` for a single `Bun.build()` that runs
the native plugin alongside a JS plugin that synthesizes a virtual
`plugin-env` module via `onResolve` + `onLoad`. Demonstrates that native
and JS plugins compose cleanly.

## Performance: native vs JS plugins

Measured on one reference machine (Windows 11, Rust 1.95, Bun 1.3.12,
43 KB tsx fixture with 2000 `foo` occurrences, 2-second `tinybench`
sample window per variant). Run your own numbers — `bun run bench` —
before making a decision for your workload:

| Variant                       | ops/sec (avg) | latency avg | vs baseline |
|---|---|---|---|
| baseline (no plugin)          | 607           | 1.66 ms     | —           |
| native `onBeforeParse` (Rust) | 565           | 1.80 ms     | +0.14 ms (+8%) |
| JS `onLoad` (equivalent)      | 514           | 1.98 ms     | +0.31 ms (+19%) |

On this workload, native is ~10% faster than the equivalent JS plugin
(565 vs 514 ops/sec). Both add measurable overhead vs the baseline,
but JS's overhead is roughly 2.2× native's.

Note on apples-to-apples: `onBeforeParse` is native-only — there is no
JS-accessible hook that runs at the same pipeline position. The JS
comparison uses `onLoad`, which runs earlier and does the file-read
itself (`Bun.file(path).text()`). That asymmetry is itself part of why
the native path is faster — it reaches a hook position JS can't. Some
of the measured delta is the file-read JS has to do that native skips.

Two architectural reasons the native path is faster:

1. **No string conversion at the boundary.** JS plugins receive source
   code as JS strings (UTF-16); Bun stores it internally as UTF-8. Every
   boundary crossing is an O(n) re-encoding. Native plugins receive a
   `&str` view of the underlying UTF-8 buffer directly.
2. **No JS-thread contention.** Bun's bundler parses in parallel across
   worker threads. JS plugins serialize through the main JS thread.
   Native `onBeforeParse` runs on parser threads directly.

The tradeoff tilts more strongly toward native as:

- The number of modules per bundle grows (linear in module count)
- Per-module work becomes CPU-bound (AST walks, transpilation,
  minification do far more than `replace()`)
- The workload would otherwise block the JS event loop for tens of ms+

For a trivial `replace()` on a small fixture, the absolute delta is tens
of microseconds. That rounds to noise on a hot dev loop, but compounds to
real wall-clock time on a full product bundle with hundreds of modules.
JS plugins also iterate faster during development — no rebuild cycle.

Benchmark methodology is in `bench/plugin-bench.ts`. `bun run bench`
reports the table above for your machine.

## Debugging

### Native-side logging

Inside the Rust plugin, use the handle's logger — messages surface in
Bun's build log:

```rust
handle.log("informational message");
handle.log_error("something broke");
```

Do **not** `println!` from inside the plugin; plugin threads may not
have an attached stdout, and output ordering across threads is undefined.

### Inspecting the NAPI addon

The compiled addon at `bun_plugin_demo.<triple>.node` is a shared library.
On Linux/macOS you can `nm` / `objdump` it to verify the symbol is
exported:

```bash
nm bun_plugin_demo.darwin-arm64.node | grep replace_foo_with_bar
```

On Windows, use `dumpbin /exports` from the MSVC command prompt.

### Running a single JS test with full output

```bash
bun test ./tests/plugin.test.ts --verbose
```

### Verifying sccache is wiring in (local dev)

```bash
sccache --show-stats          # hits / misses
sccache --zero-stats          # reset counters
bun run build                 # exercise
sccache --show-stats
```

## Troubleshooting

### "linking with `link.exe` failed" on Windows

MSVC build tools missing. Install "Desktop development with C++" workload
from the Visual Studio installer. Verify with:

```bash
where.exe link.exe
```

### "sccache: incremental compilation is prohibited"

sccache and `CARGO_INCREMENTAL=1` are mutually exclusive. Either unset
the env var or ensure your `~/.cargo/config.toml` forces it off:

```toml
[env]
CARGO_INCREMENTAL = { value = "0", force = true }
```

### "error: linking with cc failed" on Linux

Install `build-essential`: `sudo apt-get install -y build-essential pkg-config`.

### "No .node addon found" when running tests

You haven't built the native addon yet. Run `bun run build` before
`bun test`.

### Duplicate-dependency warning from `cargo deny`

`bun-macro` (transitive via `bun-native-plugin`) pins `napi` to the v2
line, while we depend on `napi` v3 directly. The `skip` entries in
`deny.toml` track this; they can be removed once `bun-native-plugin`
ships an update that drops the v2 pin. Inline comments in `deny.toml`
document each skipped crate + version pair.

### Clippy fails with an unfamiliar lint

The crate uses `pedantic + nursery + cargo` — stricter than most projects.
If a new lint fires, either fix the underlying issue or add an explicit
`#[allow(clippy::<name>)]` with a comment explaining why it doesn't apply.
Never suppress with `#![allow(...)]` blanket at crate level.

## Extending the plugin

### Changing the transformation

Edit `rewrite()` in `src/lib.rs`. It's a pure `fn(&str) -> Result<String>`
— add unit tests to the `tests` module alongside.

### Adding a new NAPI-exported function

```rust
#[bun]
pub fn another_hook(handle: &mut bun_native_plugin::OnBeforeParse) -> Result<()> {
    // ... your logic ...
}
```

Register it JS-side with a different filter so both hooks can coexist.

### Targeting additional platforms

Edit `package.json`'s `napi.targets` array and add a matching matrix
entry in `.github/workflows/ci.yml`. Common additions:

- `aarch64-unknown-linux-gnu` (ARM Linux)
- `x86_64-unknown-linux-musl` (Alpine / static linking)
- `aarch64-pc-windows-msvc` (Windows ARM)

For a real npm-published package, also integrate `napi create-npm-dirs`
and `napi pre-publish` to generate per-platform sibling packages.

## Post-push setup

After first push, enable these GitHub settings (one-time, maintainer
action):

- **Private vulnerability reporting** — Settings → Code security → "Enable
  private vulnerability reporting." Required for the `SECURITY.md`
  disclosure flow to work.
- **Dependabot alerts & security updates** — same page; enables the CI
  workflow's `rustsec/audit-check` action to post findings to the Security
  tab.
- **Branch protection on `main`** — Settings → Branches → "Add rule".
  The exact required status check names (match the `name:` fields in the
  workflow) are:
    - `lint (rustfmt + clippy)`
    - `build+test (x86_64-unknown-linux-gnu)`
    - `build+test (x86_64-pc-windows-msvc)`
    - `build+test (aarch64-apple-darwin)`
    - `supply-chain (audit + deny)`
    - `CodeQL (rust)`
    - `CodeQL (javascript-typescript)`

## Supply-chain posture

Three layers of gating, all enforced in CI:

1. **`cargo audit`** — scans `Cargo.lock` against the RustSec advisory
   database. Any CVE fails the build.
2. **`cargo deny check`** — configured via `deny.toml`:
   - *advisories:* same as cargo-audit, plus yanked-crate detection
   - *bans:* explicit skip-list for upstream duplicate deps
   - *licenses:* allow-list of OSI-approved permissive SPDX identifiers
   - *sources:* only `crates.io` accepted (no git-direct, no alternate registries)
3. **Dependabot** — weekly PRs for cargo / npm / github-actions updates.
   Action updates are especially important since GitHub Actions run with
   write-scope by default (see tj-actions compromise, 2025).

All GitHub Actions in the workflow are pinned to full 40-char commit SHAs
with the original version tag preserved in a trailing comment.

For the threat model this repo targets (local build-time dev tool), this
is appropriate hygiene. For a distributed plugin reaching thousands of
downstream users, add SBOM generation (`cargo auditable` or similar) and
Sigstore-signed releases.

## Project layout

```
.
├── src/
│   └── lib.rs                      # Rust plugin + unit tests
├── tests/
│   ├── plugin.test.ts              # JS integration tests (bun:test)
│   └── fixtures/                   # TSX inputs for integration tests
├── examples/
│   └── combined-plugins.ts         # native onBeforeParse + JS onLoad
├── bench/
│   └── plugin-bench.ts             # tinybench: native vs JS comparison
├── app.tsx                         # sample input (used by examples/bench)
├── Cargo.toml                      # Rust crate manifest
├── build.rs                        # napi-build setup for cross-compile
├── package.json                    # Bun/npm metadata + scripts
├── rust-toolchain.toml             # MSRV + component pin
├── rustfmt.toml                    # rust formatter config
├── .editorconfig                   # cross-editor style baseline
├── deny.toml                       # cargo-deny policy
├── LICENSE-MIT                     # MIT license text
├── LICENSE-APACHE                  # Apache-2.0 license text
├── .github/
│   ├── workflows/ci.yml            # build + lint + test + supply-chain
│   └── dependabot.yml              # cargo + npm + github-actions
├── CHANGELOG.md                    # Keep-a-Changelog format
├── CONTRIBUTING.md                 # dev workflow + PR checklist
├── SECURITY.md                     # vulnerability disclosure policy
├── SUPPORT.md                      # where to ask what
└── README.md                       # this file
```

## Publishing to npm

The repo is scaffolded for the canonical napi-rs per-platform distribution
pattern. The root package (`bun-plugin-demo`) is a thin JS dispatcher
(`index.js`) that loads the correct `.node` binary based on the host
platform. The binaries themselves ship as separate per-platform sibling
packages in `npm/<triple>/` and are declared as `optionalDependencies` on
the root package.

| Package | Contents |
|---|---|
| `bun-plugin-demo` | `index.js` dispatcher + TypeScript types |
| `bun-plugin-demo-win32-x64-msvc` | Windows x64 `.node` binary |
| `bun-plugin-demo-linux-x64-gnu` | Linux x64 `.node` binary |
| `bun-plugin-demo-darwin-arm64` | macOS arm64 `.node` binary |

To go live:

1. Set `"private": false` in root `package.json`.
2. Set `"private": false` in each `npm/<triple>/package.json`.
3. Configure `NPM_TOKEN` in repo secrets.
4. Add a release workflow that runs:
   ```bash
   bun run build                  # for each target in the CI matrix
   bun run create-npm-dirs        # regenerate per-platform dirs if targets changed
   bun run artifacts              # copy .node binaries into npm/<triple>/
   bun run changeset:version      # bumps versions + updates CHANGELOG
   bun run changeset:publish      # publishes to npm and tags on GitHub
   ```
   See `CONTRIBUTING.md` for the full release flow.

## What's NOT in scope
- **Multiple native hooks in a single crate.** Only `onBeforeParse` has
  native support today. If that changes upstream, the `#[bun]` macro's
  dispatch on parameter type will handle it transparently.
- **SBOM generation / signed releases.** Appropriate for a published
  plugin; out of scope for a reference implementation.

## Acknowledgements

- [`bun-native-plugin`](https://crates.io/crates/bun-native-plugin) — the
  Rust wrapper crate providing `#[bun]` and `define_bun_plugin!`.
- [`napi-rs`](https://napi.rs) — the framework this repo builds on for
  the Node-API bridge. The canonical
  [napi-rs/package-template](https://github.com/napi-rs/package-template)
  was the structural reference for CI shape, package.json layout, and
  the per-platform distribution pattern.
- [Bun](https://bun.sh) — the runtime + bundler being plugin'd.

## License

Dual-licensed under either of:

- [MIT License](./LICENSE-MIT)
- [Apache License, Version 2.0](./LICENSE-APACHE)

at your option. This is the standard Rust-ecosystem convention.
Contributions are accepted under the same dual-license terms.

### SPDX

The SPDX expression is `MIT OR Apache-2.0`. It appears as
`license = "MIT OR Apache-2.0"` in `Cargo.toml` and
`"license": "(MIT OR Apache-2.0)"` in `package.json`. Both forms are
valid SPDX — parentheses are one of the accepted ways to write compound
expressions; SPDX does not mandate either form.
