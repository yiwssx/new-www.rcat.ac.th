# D1 Content Read Budget

Status: **COMPLETE — production release and live verification passed**

- Issue: [#835](https://github.com/yiwssx/new-www.rcat.ac.th/issues/835)
- PR: [#836](https://github.com/yiwssx/new-www.rcat.ac.th/pull/836), merged to `main` at `177fb121529d0a2297f7776cce9438d1cbf9a1c8`
- Final evidence: [Issue #835 closure](https://github.com/yiwssx/new-www.rcat.ac.th/issues/835#issuecomment-7364642178)
- Date: 2026-12-03 Asia/Bangkok

## Incident and scope

Public home data became unavailable after account-wide daily D1 read quota exhaustion. It recovered at the UTC-day rollover, not from a code release. Query Insights identified tag-filtered archive reads, expensive historic Facebook reconciliation, and excessive LIKE patterns. Production inspection confirmed existing tags are valid string arrays. Migration 0022 adds only derived tag membership; no canonical content rows were rewritten.

## Implementation

- Add migration 0022 for an indexed, derived public archive tag membership table, with backfill and insert/update/delete triggers. Canonical content and visibility remain authoritative; old Worker is compatible with the additive schema.
- Route tag-filtered count/page through the tag/type primary key, then look up content by id. Replace category LIKE patterns with bounded literal matching.
- Add read-only bulk Facebook snapshot reconciliation and primary-key manifest verification helpers; document operator use and mandatory fresh read/write budget preflight. Retain explicit approval, backup, mutation-time guards and audit.
- Existing report-only P6A monitor behavior remains unchanged unless an operation estimate is provided. No workflow, secret or gate changes; the approved protected release applied the derived migration.

## Local acceptance

- Focused regression suite passed (36 tests), covering tag semantics, lifecycle, query plans, reconciliation, quota preflight, public read routes and migration order.
- Strict lint, full repository format check and Worker typecheck passed. Full migration sequence applied successfully in local D1 rehearsal (including 0022).
- Selective query plan starts with tag/type primary key and content id lookup; no contents scan for the filtered path. Production savings were subsequently measured below.

## Production acceptance

- [PR CI #5182](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47001484150) and [main CI #5183](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47003364533) both passed all 11 jobs. GitHub required no reviewer approval; scoped code review found no blocker, but no independent review approval is claimed.
- [Protected preflight #45](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47003515519) and [protected release #46](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47006336705) passed with owner approval. Time Travel readiness and recovery point verified. Migration 0022 and Worker deployed at approximately 07:53 ICT; the derived table, index and all three triggers were confirmed.
- Read-only count/page parity: rare tag 5,710 reads to 7 (99.88% reduction); moderate tag 3,213 reads to 742 (76.91% reduction). Counts and ordered item digests matched; no writes. Combined reduction 91.61%; moderate page alone rose from 358 to 445 reads.
- Public home and news archive, pagination, Thai tag and long filter verified on live production. Query Insights observed the new index-backed SQL and no legacy tag scan in the returned post-release window.
- Account-wide UTC-day snapshot: 139,627 reads (2.79% of daily limit), 27,092 writes (27.09% of daily limit), below the 70% warning band. Sampled telemetry is not a full future-day guarantee.
- Issue #835 closed as completed. Bulk reconciliation, indexed manifest verification and fail-closed estimates passed fixture tests; no production bulk import performed.

## Ongoing guardrails

- Keep normal D1 observability; review subsequent UTC-day usage. Before any future bulk operation, require a fresh account-wide read/write budget preflight, bounded batches, backup, approval and mutation-time guards.
- No additional production deployment, paid upgrade, restore or bypass is required for this documentation checkpoint.
