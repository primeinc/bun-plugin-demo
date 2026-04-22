---
"bun-plugin-demo": patch
---

chore(ci): upgrade all pinned actions to current latest SHAs — `actions/checkout` to v6.0.2, `actions/upload-artifact` to v7.0.1, `Swatinem/rust-cache` to v2.9.1, `dtolnay/rust-toolchain` to current stable head. Add proactive opt-in to Node.js 24 via `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24=true` at the workflow env level, ahead of the Node 20 removal from GitHub-hosted runners. Pin `setup-bun`'s bun-version from `latest` to `1.3.12` for build reproducibility.
