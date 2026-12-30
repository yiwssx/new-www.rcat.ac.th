# Development, toolchain, and release history

Status: **HISTORICAL / CONSOLIDATED** — 2026-12-05. This archive is not an operational runbook.

Historical warning cleanups, dependency incident recovery, Node/Ubuntu migration, early performance measurements and versioned release work retain their original evidence. Node 26/pnpm 12 is the current application contract; historic Node 22/24 or pnpm 10 values are not current. Current dependency and warning documents and release baselines govern maintenance. Old measurements are not current provider quota guarantees.

Current sources: [Project state](../architecture/current-project-state.md), [Runtime ownership](../architecture/current-runtime-ownership.md), [Deployment guide](../deployment/runtime-deployment-guide.md).

## Original records

- [Public Auth Isolation Evidence](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/performance/public-auth-isolation.md) — original `docs/performance/public-auth-isolation.md`. Historical measured entry-graph comparison (Node 24/pnpm 10); not a current build or deployed latency result. Current isolation remains enforced by `src/test/publicAuthImportBoundary.test.ts` and functional CMS auth tests.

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

## Additional consolidated records

- [v3.3.1 Release Baseline](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/releases/v3.3.1-release-baseline.md) — v3.3.1 released and verified at e1c7f0181adff746457e15a6a6d35743f9326763 (PR #505). D1 migrations 0018/0019 and protected Worker release completed; no replay.
- [v3.3.2 Release Baseline](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/releases/v3.3.2-release-baseline.md) — v3.3.2 released at 2ec76e8bd4a58578145f1308641a7b77b4db56b1 on 2026-10-04 (PR #520). Main CI 37187823374, Production Verification 37188044774, operator-confirmed read-only Admin editor smoke. No new D1/Worker/Apps Script action. Live editor guards are in performance governance.
- [v3.3.2 Content Editor Behavior Parity](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/v3.3.2-editor-behavior-parity.md) — v3.3.2 Task 6 behavior parity matrix is release evidence; existing tests and unchanged data contracts remain required.
- [v3.3.2 Editor Dependency Graph Isolation](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/v3.3.2-editor-dependency-isolation.md) — v3.3.2 Task 8 isolation implementation is release evidence; live fail-closed graph policy is maintained in performance governance.

## Tracker retirement — 2026-12-30 (immutable evidence)

- [December dependency/Vercel maintenance](https://github.com/yiwssx/new-www.rcat.ac.th/blob/e03c17f34f78787d6ef9e7b28772543762e90851/docs/workstreams/december-dependency-vercel-warning-tracker.md) — consolidated [#858](https://github.com/yiwssx/new-www.rcat.ac.th/pull/858) merged; #855–#857 closed without merge. Historical preview/provider/optional skill warnings are not claimed resolved by source integration. Routine dependency state remains in the Dependency Dashboard and exact CI, not another tracker.
- [Dependency-aware CI V2](https://github.com/yiwssx/new-www.rcat.ac.th/blob/e03c17f34f78787d6ef9e7b28772543762e90851/docs/workstreams/dependency-aware-ci-v2-tracker.md) — authoritative final acceptance and deliberate generalized E2E deferral: closed [#873](https://github.com/yiwssx/new-www.rcat.ac.th/issues/873), not reopened.
- [Documentation reconciliation](https://github.com/yiwssx/new-www.rcat.ac.th/blob/e03c17f34f78787d6ef9e7b28772543762e90851/docs/workstreams/documentation-current-state-reconciliation-tracker.md) — source consolidation [#853](https://github.com/yiwssx/new-www.rcat.ac.th/pull/853) merged. The [dated file audit manifest](../workstreams/documentation-reconciliation-audit-manifest.md) is evidence only, not a current status ledger.
