# Contributing

Thanks for your interest. This repository exists as a *reference
implementation* — an exemplar of a native Bun plugin written in Rust. PRs
are welcome within that scope.

## Scope

**In scope:** bugs, build-correctness issues, documentation improvements,
CI hardening, better tests, demonstrating additional Bun plugin hooks in a
minimal way.

**Out of scope:** additional features beyond demonstrating the plugin API,
architectural rewrites, vendored forks of upstream crates. If you want a
feature-rich plugin, fork this repo as a starting point and build your
own.

## Development

### Requirements

- Rust stable (MSRV: 1.95 — enforced via `rust-toolchain.toml` + Cargo.toml)
- Bun 1.3+
- Platform build tools:
  - Windows: MSVC build tools + Windows 10 SDK
  - Linux: `build-essential` + pkg-config
  - macOS: Xcode command line tools

### Local loop

```bash
bun install          # install @napi-rs/cli + @types/bun + typescript + tinybench
bun run build        # compile Rust → bun_plugin_demo.<target>.node
bun run test         # cargo test (Rust) + bun test (JS integration)
bun run lint         # clippy with pedantic/nursery/cargo, warnings as errors
bun run fmt:check    # rustfmt verification
bun run typecheck    # tsc --noEmit
bun run verify       # end-to-end bundle + assertion script
bun run bench        # tinybench: native vs JS plugin
bun run ci           # the full gauntlet, mirrors CI
```

### Code style

Rust:

- `cargo fmt` (config in `rustfmt.toml`)
- `#![deny(unsafe_code)]` at crate root — no unsafe blocks in this crate
- Pedantic / nursery / cargo lints enabled; each explicit `allow` must
  document why in a comment
- Public functions get rustdoc with `# Errors` and `# Panics` sections
  where applicable

TypeScript / JS:

- Prettier-compatible (no config file; 2-space indent, double quotes,
  trailing commas — matches napi-rs reference template)
- Strict TypeScript via `@types/bun` — no `any`, no `@ts-ignore`

### Tests

Any change to `src/lib.rs` that touches transformation logic needs a new
unit test in the `tests` module. Any change to plugin registration or the
JS boundary needs a new integration test in `tests/plugin.test.ts` with a
supporting fixture under `tests/fixtures/`.

## Pull request checklist

- [ ] `bun run ci` passes locally
- [ ] New behavior has tests (unit + integration where relevant)
- [ ] `CHANGELOG.md` entry under `## [Unreleased]`
- [ ] If you added a new dependency, justify it in the PR description
      (supply-chain surface area matters)
- [ ] Commit messages follow Conventional Commits (`feat:`, `fix:`,
      `chore:`, `docs:`, etc.)

## License

By contributing, you agree that your contributions will be dual-licensed
under MIT and Apache-2.0 (see `LICENSE-MIT` and `LICENSE-APACHE`),
consistent with the rest of the repository.
