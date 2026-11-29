# Cloudflare failover functional parity — #760

**Status: ACTIVE — F1/F2 verified; F3a sitemap source candidate in review.**

Issue: [#760](https://github.com/yiwssx/new-www.rcat.ac.th/issues/760). Retain full CMS/Auth/Media/Complaint parity and live failover/return acceptance. Do not reopen #796 or the closed staging experiment.

## Verified baseline (2026-11-29)

- F1 PR [#798](https://github.com/yiwssx/new-www.rcat.ac.th/pull/798) merged after [exact-head CI 46275991059](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46275991059) 11/11, offline failover and CodeQL PASS. Main `c9cadca0a5183789b1648e7f600021894727fb51`.
- F2 [standby deploy 46276971508](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46276971508) PASS: exact SHA, hashed asset, lightweight organization index, live public data/CORS, route protection, real browser hydration. Provider readback Worker version `62daa932-d822-40da-b358-4a759481dfcb` at 100%; previous version `2e65d776-3865-4054-b4ca-7259c5951670` retained. See [release checkpoint](https://github.com/yiwssx/new-www.rcat.ac.th/issues/760#issuecomment-7257919339).
- Vercel primary alias still READY at `1831371b2d63873410f91184cab4b9c58d993cf6`; automatic new-main deploy CANCELED. Standby-only paths are excluded by the existing Vercel build-impact policy; the cancellation reason was not independently confirmed. Do not assume Vercel is on the same SHA. Primary-flow UAT and #796 D1 release acceptance retained. Post-merge [main CI 46276971511](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46276971511) now PASS 11/11 on exact main SHA.
- Gateway version `cc792d22-4fe0-427d-85d9-4e7776739116` and Public API deployment unchanged. Actual standby still public read-only CSR; gateway never replays unsafe/private requests to it. No live failover/return or authenticated standby field acceptance.

## Ordered acceptance gates

| Gate                                                     | Status             | Evidence / next step                                                                                                                                                      |
| -------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F0 — primary recovery and source identity reconciliation | COMPLETE           | Historical primary release and old standby checkout matched.                                                                                                              |
| F1 — standby release identity, lightweight read contract | COMPLETE           | #798, exact-head CI PASS.                                                                                                                                                 |
| F2 — reviewed public read-only standby refresh           | COMPLETE           | Owner-approved release and independent provider readback above.                                                                                                           |
| F3 — source-first parity contract and implementation     | IN PROGRESS        | F3a source-only sitemap candidate and tests (branch `feature/failover-sitemap-parity-760`); no runtime wiring. F3b public SSR, then authentication and dependent proxies. |
| F4 — integrated parity/security evidence                 | PENDING            | Required CI, negative and side-effect/duplicate prevention tests, SSR/SEO/browser behavior and authorized field checks.                                                   |
| F5 — controlled real failover, return and closure        | PENDING / APPROVAL | Separate maintenance window, explicit rollback and real transition evidence. Synthetic evidence is not a substitute.                                                      |

## F3a — shared sitemap core (source only)

- Extract existing registry/URL/XML/public snapshot logic into `server/publicSitemap/core.mjs`; the Vercel adapter re-exports the existing helper API and preserves its request/response, in-memory cache, last-known-good, CDN headers and fallback behavior.
- `cloudflare/web-parity/sitemap-candidate.mjs` is a standalone Fetch handler, **not** imported by any deployed Worker, Gateway or deploy configuration. Candidate uses fixed canonical hostname, exact path and GET/HEAD; service binding requests are fixed public snapshot reads without credentials/caller headers/query, redirects or network fetch fallback. No duplicated route registry or database.
- Candidate has request-local state and drained parallel reads; explicit conservative 12 announcement-page, 2 MiB snapshot and 8 MiB aggregate input limits. Reject malformed/over-budget snapshots, return explicit static-fallback XML rather than partial live output. No cross-request I/O promises, no cache activation. Limits are provisional until measured snapshots and D1 cost evidence exist; do not equate isolated handler tests with production SSR, cache or runtime parity.
- Offline tests compare complete Vercel and candidate XML from identical fixtures; confirm exclusions, canonical URLs, Unicode organization slugs, paging, healthy and degraded modes, HEAD, write/host blocking, credential stripping, size/pagination budgets and concurrent isolation. Existing CI and offline failover check must pass. No persistent staging or deployment. Merge of runtime-impacting Vercel source would be separately authorized because it can trigger the existing Vercel deployment.

## Remaining F3 contract inventory

- Public SSR: `api/ssr.ts`, `src/vercelSsr.ts`, shared route registry and request-local runtime. Preserve canonical, redirects, CSP nonce/Emotion, hydration and safe noindex on degraded CSR; Vercel rewrite marker is not a Cloudflare routing authority. Public reads stay canonical Worker/D1.
- CMS authentication: `server/cmsAuth/dispatcher.mjs`, cookie, handlers, upstream and rate limiter. Keep canonical Worker identity, lifecycle, session TTL/revocation, MFA and CSRF; no alternate identity or role DB.
- Admin: `server/adminProxy/handlers.mjs`; canonical capabilities, revision-aware writes and audit; method/path allowlists, streaming limits/statuses.
- Media and complaint: `server/appsScriptProxy/handler.mjs`, `server/complaint/handler.mjs`; approved server-only bounded upstreams, file/body validation and same-origin controls; isolated complaint boundary. Include CSP report routing and explicit-refresh health aggregation; do not silently drop functionality.
- Route private/unsafe traffic to exactly one runtime **before** dispatch; no retries to another origin on ambiguous sends. Require duplicate-prevention/outcome, authorization and rollback evidence before write failover. A read-only degradation is preferable to false success or duplication.

## Guardrails and next action

No source work authorizes production. Do not change institutional DNS/NS, siblings, routes, Vercel settings, production D1, Apps Script, Drive, paid plans or credentials. Reuse existing protected gates and `X-RCAT-Request-ID`; keep #713 independent. No new persistent Preview and no browser direct Apps Script.

Next: validate this F3a draft's exact head and existing CI/offline checks; reconcile main CI; inspect actual Workers runtime compatibility/cache strategy without deployment. Then proceed to public SSR seams and the protected feature slices. F3 remains incomplete until all acceptance tests and deployment decisions are covered.
