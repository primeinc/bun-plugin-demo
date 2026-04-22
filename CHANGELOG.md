# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] — 2026-04-22

### Added

- Native Bun plugin implementing `onBeforeParse` in Rust via the
  `bun-native-plugin` crate (`#[bun]` proc macro).
- `rewrite` function with a 100 MiB input-size guard.
- Rust unit tests (7) covering happy path, unicode, empty input,
  size-guard boundary, and oversize rejection.
- JS integration tests (5) across multiple tsx fixtures (happy,
  no-match, unicode, strings/comments).
- Combined native + JS plugin example in `examples/combined-plugins.ts`
  demonstrating `onBeforeParse` + `onResolve` + `onLoad` together with
  an allowlisted virtual env-module plugin.
- Cross-platform CI matrix: Linux x64, Windows x64, macOS arm64. Every
  GitHub Action pinned to a full 40-char commit SHA. (x86_64-apple-darwin
  intentionally excluded — `macos-latest` is arm64 since 2024; add a
  `macos-13` cell if Intel Mac support is needed.)
- Supply-chain gates: `cargo audit` (RustSec DB) and `cargo deny`
  (advisories / bans / licenses / sources) in CI.
- Dependabot config covering cargo, npm, and github-actions ecosystems.
- Governance docs: `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`.
- Dual license: `MIT OR Apache-2.0` (`LICENSE-MIT` + `LICENSE-APACHE`).
- Reproducibility pins: `rust-toolchain.toml`, `rustfmt.toml`,
  `.editorconfig`, engines field in `package.json`.
- `#![deny(unsafe_code)]` + pedantic + nursery + cargo clippy lints.

### Security

- Input-size guard (100 MiB) to prevent OOM on pathological source files.
- Example plugin uses explicit env-variable allowlist rather than
  blanket `process.env` export, preventing credential leakage into build
  artifacts.

<!-- Compare links activate once a v0.1.0 tag is pushed. -->
[Unreleased]: https://github.com/primeinc/bun-plugin-demo/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/primeinc/bun-plugin-demo/releases/tag/v0.1.0
