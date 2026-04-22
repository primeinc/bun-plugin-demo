# bun-plugin-demo

A minimal, end-to-end exemplar of a **native Bun plugin written in Rust**. It
demonstrates Bun's `onBeforeParse` hook by rewriting every occurrence of `foo`
to `bar` in TypeScript/TSX source files before Bun parses them.

The plugin itself is trivial. The point of this repo is to show the
**complete toolchain** wiring end-to-end — Rust crate, NAPI module, Bun
bundler integration, CI — in the smallest project that still exercises every
piece.

## What it proves

- A Rust function, annotated with `#[bun]`, compiles to a NAPI addon via
  `@napi-rs/cli` and runs inside Bun's bundler at parse time.
- The transformation happens **before** Bun's TypeScript parser sees the
  source, so it's indistinguishable from the original code from Bun's
  perspective.
- The full build chain — Rust → MSVC link → NAPI `.node` → Bun bundler — is
  reproducible from CI with a single `bun run verify`.

## Quick start

Requirements: Rust 1.95+ (stable), Bun 1.3+, MSVC build tools (Windows).

```bash
bun install            # installs @napi-rs/cli + @types/bun
bun run build          # compiles Rust → bun_plugin_demo.*.node
bun run bundle.ts      # runs the bundler through the plugin and verifies
```

Expected output ends with:

```
PROOF: plugin rewrote every 'foo' to 'bar' before parse. (1 of 5 were stripped as type annotations.)
```

## How the pieces fit together

```
 app.tsx  ──►  Bun bundler  ──►  [ onBeforeParse hook ]  ──►  parse/transform  ──►  dist/app.js
                                        │
                                        ▼
                               bun_plugin_demo.node
                               (Rust cdylib, NAPI)
                                        │
                                        ▼
                             fn replace_foo_with_bar
                             (src/lib.rs, #[bun])
```

Three files do all the work:

| File | Role |
|---|---|
| `src/lib.rs` | The plugin. Uses `bun-native-plugin`'s `#[bun]` macro so the function's signature dispatches to the right lifecycle hook (`onBeforeParse` is inferred from `&mut OnBeforeParse`). |
| `bundle.ts` | Loads the compiled `.node` addon and passes it to `Bun.build()`'s `plugins` array. |
| `Cargo.toml` | Declares the crate as a `cdylib` and pulls `bun-native-plugin` + `napi`. `@napi-rs/cli` handles the rest. |

## Project layout

```
.
├── src/
│   └── lib.rs           — Rust plugin implementation
├── app.tsx              — sample TSX input (contains 'foo')
├── bundle.ts            — runner that invokes Bun.build with the plugin
├── Cargo.toml           — Rust crate manifest (cdylib + napi-rs)
├── package.json         — Bun/npm side (napi metadata, scripts)
├── deny.toml            — cargo-deny license/bans/sources policy
├── .github/workflows/
│   └── ci.yml           — build + audit + e2e verification
└── README.md            — this file
```

## What's NOT in scope

This is a *demo*, not a distributable npm package.

- Single target (`x86_64-pc-windows-msvc`). For a real npm-published plugin,
  expand the CI matrix to Linux/macOS and add `npm publish` automation per
  the [napi-rs docs](https://napi.rs/docs/cli/new).
- No prebuilt-binary distribution strategy (platform-specific
  `@<scope>/bun-plugin-demo-<triple>` packages + fallback).
- No telemetry / observability hooks. For production plugins, use
  `handle.log()` / `handle.log_error()` which surface in Bun's build log.

## Supply chain

Green on the relevant auditors:

```
cargo audit        → 0 advisories across 46 transitive crates (RustSec DB)
cargo deny check   → advisories: ok, bans: ok, licenses: ok, sources: ok
```

Both are gated in CI — PRs that introduce a CVE, a forbidden license, or a
git-direct dependency will fail.

## Acknowledgements

Built on:

- [`bun-native-plugin`](https://crates.io/crates/bun-native-plugin) — Bun's
  Rustified wrapper for native lifecycle hooks.
- [`napi-rs`](https://napi.rs) — Rust framework for Node-API addons, providing
  the CLI (`@napi-rs/cli`) and proc-macros (`napi-derive`) this repo uses.

## License

MIT. See [LICENSE](./LICENSE).
