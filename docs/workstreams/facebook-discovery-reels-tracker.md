# Facebook Discovery and Reels

Status: **ACTIVE**

- Branch `feat/facebook-discovery-reels` starts at reviewed main [#920](https://github.com/yiwssx/new-www.rcat.ac.th/pull/920), `6f1ed22f71d0ddde7e2b0be0bbeb2a25e25dd00e`. Baseline Actions runs 52443537994, 52445825195 and 52466401659 succeeded.
- Scope includes read-only source, mocked tests, PR and CI. No merge, deployment, provider operations, token changes, D1 writes or scheduled publication.
- Implemented bounded posts and Reels reads, isolated read-only snapshot reconciliation, manual workflow gates and the separate future authorization plan in [the operational guide](../operations/facebook-import-automation.md).
- Local verification on Node 26 and pnpm 12.26.0 includes strict lint, formatting, root and Worker type checks, P5F and 38/38 focused tests. Full unit and PR CI evidence are tracked in the PR checks and checklist.
- Next — verify the exact branch head and CI conclusion before accepting the source. Live Graph, preview bytes, credentials and D1 behavior remain unverified and require separate authorization.
