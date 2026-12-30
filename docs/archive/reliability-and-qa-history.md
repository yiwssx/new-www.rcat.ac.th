# Reliability, QA, and failover history

Status: **HISTORICAL / CONSOLIDATED** — 2026-12-05. This archive is not an operational runbook.

Completed P5/P6 and field QA records preserve dated scope and evidence. The original emergency standby and O2O feasibility/staging plans are historical; automatic eligible public-read failover was activated on 2026-12-04 via #847. Actual natural outage/recovery and full protected parity remain unverified. Do not replay historical provider or DNS steps; use the live failover tracker and runtime deployment guide.

Current sources: [Project state](../architecture/current-project-state.md), [Runtime ownership](../architecture/current-runtime-ownership.md), [Deployment guide](../deployment/runtime-deployment-guide.md).

## Original records

The immutable links preserve the full original content, including dated acceptance criteria, measurements, decisions, and limitations. Older checkpoint statuses do not supersede later acceptance.

- [B3 Health Aggregation — Implementation Record](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/architecture/b3-health-aggregation-implementation-2026-09-11.md) — original `docs/architecture/b3-health-aggregation-implementation-2026-09-11.md`. Checkpoint: Status: complete and production-verified.
- [P5E Cache Consistency — 2026-08-16](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/architecture/p5e-cache-consistency-2026-08-16.md) — original `docs/architecture/p5e-cache-consistency-2026-08-16.md`. Checkpoint: Status: historical implementation record — PR [#110](https://github.com/yiwssx/new-www.rcat.ac.th/pull/110) merged on 2026-08-16 at df4fafdb50bbfb58ad658585a83dc3f48ef9c90f.
- [RCAT O2O/SaaS Gateway feasibility and safe owner-side execution](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/operations/cloudflare-o2o-saas-feasibility.md) — original `docs/operations/cloudflare-o2o-saas-feasibility.md`.
- [P5F Security Evidence — 2026-08-16](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/operations/p5f-security-evidence-2026-08-16.md) — original `docs/operations/p5f-security-evidence-2026-08-16.md`.
- [P5H Maintainability / Observability — 2026-08-16](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/operations/p5h-maintainability-observability-2026-08-16.md) — original `docs/operations/p5h-maintainability-observability-2026-08-16.md`.
- [RCAT O2O Staging execution — Issue #760](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/operations/saas-o2o-staging-execution.md) — original `docs/operations/saas-o2o-staging-execution.md`.
- [CMS editorial governance completion — 2026-09-23](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/qa/cms-editorial-governance-completion-2026-09-23.md) — original `docs/qa/cms-editorial-governance-completion-2026-09-23.md`.
- [Phase A completion checklist](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/qa/phase-a-completion-checklist.md) — original `docs/qa/phase-a-completion-checklist.md`.
- [Phase A runtime findings — 2026-09-03](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/qa/phase-a-runtime-findings-2026-09-03.md) — original `docs/qa/phase-a-runtime-findings-2026-09-03.md`.

## Retained historical contracts

- [cloudflare-web-failover-emergency.md](../operations/cloudflare-web-failover-emergency.md) — source/test/config consumer: .github/workflows/cloudflare-web-failover-check.yml.

## Additional consolidated records

- [P6D Product/UX Improvements](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/operations/p6d-product-ux-improvements.md) — P6D closed 2026-08-30 through PR #176, CI 33299665776 and exact deployment smoke. No further P6 phase was opened.
- [RCAT production automatic failover — provider-side handoff](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/operations/rcat-production-o2o-handoff.md) — Historical O2O provider handoff of 2026-10-30, superseded by guarded automatic public failover activation on 2026-12-04. Do not replay DNS changes.

## Tracker retirement — 2026-12-30 (immutable evidence)

- [Cloudflare failover parity](https://github.com/yiwssx/new-www.rcat.ac.th/blob/e03c17f34f78787d6ef9e7b28772543762e90851/docs/workstreams/cloudflare-failover-parity-tracker.md) — scope history with closed #800/#810 and guarded activation; current residual field, resource, recovery and parity criteria belong exclusively to [Master Issue #905](https://github.com/yiwssx/new-www.rcat.ac.th/issues/905). No field waiver or replay authorization.
- [Vercel Fluid Active CPU optimization](https://github.com/yiwssx/new-www.rcat.ac.th/blob/e03c17f34f78787d6ef9e7b28772543762e90851/docs/workstreams/vercel-fluid-cpu-optimization-tracker.md) — prior measured/provider evidence and sustained quota limitations retained; active work and acceptance in [#905](https://github.com/yiwssx/new-www.rcat.ac.th/issues/905). No inferred current quota or achieved savings.
- [E-Service V3](https://github.com/yiwssx/new-www.rcat.ac.th/blob/e03c17f34f78787d6ef9e7b28772543762e90851/docs/workstreams/eservice-v3-tracker.md) — original reachability work; [#889](https://github.com/yiwssx/new-www.rcat.ac.th/pull/889), [#890](https://github.com/yiwssx/new-www.rcat.ac.th/pull/890), [#891](https://github.com/yiwssx/new-www.rcat.ac.th/pull/891) and [#892](https://github.com/yiwssx/new-www.rcat.ac.th/pull/892) merged. Historical unknown results do not imply present outages or authorize new probes; use current contracts and exact status evidence.
