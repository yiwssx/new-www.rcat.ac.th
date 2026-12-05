# Development, toolchain, and release history

Status: **HISTORICAL / CONSOLIDATED** — 2026-12-05. This archive is not an operational runbook.

Historical warning cleanups, dependency incident recovery, Node/Ubuntu migration, early performance measurements and versioned release work retain their original evidence. Node 26/pnpm 12 is the current application contract; historic Node 22/24 or pnpm 10 values are not current. Current dependency and warning documents and release baselines govern maintenance. Old measurements are not current provider quota guarantees.

Current sources: [Project state](../architecture/current-project-state.md), [Runtime ownership](../architecture/current-runtime-ownership.md), [Deployment guide](../deployment/runtime-deployment-guide.md).

## Original records

The immutable links preserve the full original content, including dated acceptance criteria, measurements, decisions, and limitations. Older checkpoint statuses do not supersede later acceptance.

- [RCAT selective CI canary — 2026-10-28](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/architecture/ci-selective-canary-2026-10-28.md) — original `docs/architecture/ci-selective-canary-2026-10-28.md`.
- [Warning Cleanup Baseline](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/development/warning-cleanup-baseline.md) — original `docs/development/warning-cleanup-baseline.md`.
- [Warning Cleanup Final Report](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/development/warning-cleanup-final-report.md) — original `docs/development/warning-cleanup-final-report.md`.
- [Frontend Dependency and Bundle Risk Report](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/performance/frontend-dependency-bundle-risk-2026-05-15.md) — original `docs/performance/frontend-dependency-bundle-risk-2026-05-15.md`. Checkpoint: Status: Updated 2026-05-19 with the auth import-graph hardening follow-up.
- [Public API Cache Diagnostics - 2026-05-20](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/performance/public-api-cache-diagnostics-2026-05-20.md) — original `docs/performance/public-api-cache-diagnostics-2026-05-20.md`.
- [Vercel Speed Investigation: 2026-05-15](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/performance/vercel-speed-investigation-2026-05-15.md) — original `docs/performance/vercel-speed-investigation-2026-05-15.md`.
- [Production Smoke Test Report: 2026-05-15](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/releases/2026-05-15-production-smoke-report.md) — original `docs/releases/2026-05-15-production-smoke-report.md`.
- [Stabilization Release Report](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/releases/stabilization-release-2026-05-23.md) — original `docs/releases/stabilization-release-2026-05-23.md`.
- [December 2026 dependency artifact recovery](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/dependency-artifact-recovery-tracker.md) — original `docs/workstreams/dependency-artifact-recovery-tracker.md`. Checkpoint: Status: COMPLETE — all three dependency PRs merged and CI verified on 2026-12-02.
- [RCAT SaaS/O2O and institutional service isolation — cross-project tracker](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/dns-cross-project-integrity-tracker.md) — original `docs/workstreams/dns-cross-project-integrity-tracker.md`. Checkpoint: Status: COMPLETE — #786 closed by owner acceptance on 2026-11-10; ongoing DNS guard remains normal maintenance.
- [Ubuntu 26.04 CI runner migration: final acceptance](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/node24-ubuntu26-github-actions-migration-tracker.md) — original `docs/workstreams/node24-ubuntu26-github-actions-migration-tracker.md`. Checkpoint: Status: Completed by owner acceptance on 2026-11-18.
- [v3.3.1 Content Operations Workstream Tracker](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/v3.3.1-content-ops-tracker.md) — original `docs/workstreams/v3.3.1-content-ops-tracker.md`. Checkpoint: Status: COMPLETE / RELEASED
- [v3.3.2 Content Editor Performance Workstream Tracker](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/v3.3.2-content-editor-performance-tracker.md) — original `docs/workstreams/v3.3.2-content-editor-performance-tracker.md`. Checkpoint: Status: COMPLETE / RELEASED

## Retained historical contracts

- [ci-impact-aware-optimization-plan.md](../architecture/ci-impact-aware-optimization-plan.md) — source/test/config consumer: scripts/ci/run-affected-static.test.mjs.
- [v3.3.2-editor-behavior-parity.md](../workstreams/v3.3.2-editor-behavior-parity.md) — retained live contract or residual field-acceptance evidence.
- [v3.3.2-editor-dependency-isolation.md](../workstreams/v3.3.2-editor-dependency-isolation.md) — retained live contract or residual field-acceptance evidence.
