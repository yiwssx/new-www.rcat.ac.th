# D1 Content Read Budget

Status: **ACTIVE — local gates green; PR/production release pending**

- Issue: [#835](https://github.com/yiwssx/new-www.rcat.ac.th/issues/835)
- Branch: `fix/d1-content-read-budget`
- Base: `138b923eb435b16045229c878bc50e8e7d3862e4`
- Date: 2026-12-03 Asia/Bangkok

## Incident and scope

Public home data became unavailable after account-wide daily D1 read quota exhaustion. It recovered at the UTC-day rollover, not from a code release. Query Insights identified tag-filtered archive reads, expensive historic Facebook reconciliation, and excessive LIKE patterns. Production inspection confirmed existing tags are valid string arrays. No production records have been modified.

## Implementation

- Add migration 0022 for an indexed, derived public archive tag membership table, with backfill and insert/update/delete triggers. Canonical content and visibility remain authoritative; old Worker is compatible with the additive schema.
- Route tag-filtered count/page through the tag/type primary key, then look up content by id. Replace category LIKE patterns with bounded literal matching.
- Add read-only bulk Facebook snapshot reconciliation and primary-key manifest verification helpers; document operator use and mandatory fresh read/write budget preflight. Retain explicit approval, backup, mutation-time guards and audit.
- Existing report-only P6A monitor behavior remains unchanged unless an operation estimate is provided. No workflow, secret, gate or direct production data changes.

## Local acceptance

- Focused regression suite passed (36 tests), covering tag semantics, lifecycle, query plans, reconciliation, quota preflight, public read routes and migration order.
- Strict lint, full repository format check and Worker typecheck passed. Full migration sequence applied successfully in local D1 rehearsal (including 0022).
- Selective query plan starts with tag/type primary key and content id lookup; no contents scan for the filtered path. Actual production D1 rows-read savings remain unmeasured.

## Next gate

- Push branch and open PR linked to #835. Check exact-head CI and required review; do not merge until both are green.
- Before protected production Worker release, review current account-wide read/write budgets and estimate migration backfill/trigger costs. Require a fresh successful preflight, including backup and verification overhead. Use the existing protected release workflow for migration + Worker deployment; no direct production migration.
- After release, verify public home and news/archive count/page including Thai and rare tags, monitor Query Insights and per-query reads for the new SQL, verify daily account-wide rows read/written and check for quota/LIKE errors. Close only when production evidence is available.
