# Security Policy

## Supported Versions

This repository is an exemplar / reference implementation. Only the `main`
branch is supported. Tagged releases receive no separate back-porting; if
you need a patch, run it against `main`.

## Reporting a Vulnerability

Please **do not** open public GitHub issues for security vulnerabilities.

Report via **GitHub private vulnerability reports** — use the "Report a
vulnerability" button under the repository's Security tab. This is the
only supported channel; it routes directly to the maintainer with
end-to-end encryption and an audit trail.

When reporting, include:

1. A description of the vulnerability and its impact
2. Reproduction steps (minimal repo, Cargo.toml deps, build command)
3. The commit SHA you observed the issue against
4. Whether a CVE has already been assigned upstream (e.g., in
   `bun-native-plugin`, `napi-rs`, or Bun itself)

## Scope

Vulnerabilities in:

- **this repository's own code** (`src/lib.rs`, `bundle.ts`, CI workflow) —
  in scope
- **upstream dependencies** (`bun-native-plugin`, `napi-rs`, Bun) —
  report to the upstream project; we will track and bump once a patched
  release is available
- **transitive dependencies** — file via `cargo audit` and open an
  informational issue here; the automated supply-chain job in CI is the
  first line of defense

## Response

Acknowledgement: within 72 hours.
Fix + advisory: on a best-effort basis, proportional to severity.
Public disclosure: after a fix is available and downstream consumers have
had reasonable time to update, typically 30 days.

## Out of Scope

- Issues that require the attacker to already have write access to the
  developer's machine or CI runner
- Theoretical attacks without a working proof-of-concept
- Denial-of-service via pathologically large input — the plugin caps input
  at `MAX_SOURCE_BYTES` (100 MiB); exceeding that is expected to fail
