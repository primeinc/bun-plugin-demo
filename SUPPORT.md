# Support

This repository is a **reference implementation** — an exemplar of a
native Bun plugin written in Rust. It is maintained on a best-effort
basis by the author. There is no commercial support or SLA.

## Where to ask what

| Question type | Right place |
|---|---|
| "I found a bug in this repo's code or CI" | Open a [GitHub issue](https://github.com/primeinc/bun-plugin-demo/issues) |
| "I found a security vulnerability" | See [SECURITY.md](./SECURITY.md) — do NOT open a public issue |
| "I want to extend this plugin for my own use" | Fork it; see [CONTRIBUTING.md](./CONTRIBUTING.md) for dev workflow |
| "How does Bun's plugin API work?" | [Bun docs — Plugins](https://bun.com/docs/runtime/plugins) |
| "How does napi-rs work?" | [napi-rs docs](https://napi.rs) |
| "My own Bun plugin isn't working" | Bun's [GitHub discussions](https://github.com/oven-sh/bun/discussions) — this repo is a reference, not a plugin development forum |
| "General Bun usage questions" | [Bun Discord](https://bun.com/discord) or [Stack Overflow `bun.js` tag](https://stackoverflow.com/questions/tagged/bun.js) |

## What this repo will NOT do for you

- Serve as a drop-in starting point for a specific production plugin
  (it's intentionally minimal — read, fork, extend, don't `git clone` and
  ship)
- Add new features beyond demonstrating the plugin API surface
- Support older Bun / Rust versions than documented in `package.json`'s
  `engines` field and `Cargo.toml`'s `rust-version`
- Cross-compile support for platforms outside the three in the CI matrix
  (add your own matrix cells; see [CONTRIBUTING.md](./CONTRIBUTING.md))

## Response expectations

Issues and PRs are reviewed when the maintainer has time. No turnaround
commitment. For time-sensitive work, fork and adapt rather than waiting
for upstream response.
