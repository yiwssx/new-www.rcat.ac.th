# E-Service V3

**Status: ACTIVE — source review and CI only.**

- Owner approved V3: compact two-column / single-column directory, unchanged CMS service content and links, calendar-style semantic status chip aligned to the name. No service count, polling-text, or legend. Status indicates HTTPS-origin/port reachability only. The existing O14 hash/position remains unchanged.
- Baseline: `main` `a1dd5183edadc2ef657fcaa338bb02ae22e41726`; proposed branch `feat/eservice-v3-reachability`.
- Source: optional cached snapshot, fixed approved public origin inventory, five-minute Worker Cron and bounded D1 row. No scheme/user-controlled destination, redirect following or request-time probe. Unsupported, missing, or stale results are neutral.
- Local validation: pinned Node 26 and pnpm 12.26.0; focused Worker/D1, UI and hash tests, TypeScript, frontend build, performance, media, layout and design governance passed. Chromium download unavailable in local environment (HTTP 403); actual functional test remains a required CI check.
- Pending: exact-head repository CI including functional tests; owner visual review/merge approval. A separately approved protected Worker/D1 migration/release and separately approved frontend release are required before live status and production layout can be accepted. No merge, production mutation, DNS change or deployment under this approval.
