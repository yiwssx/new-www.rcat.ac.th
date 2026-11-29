# Cloudflare failover functional parity — #760

**Status: ACTIVE — F1/F2 verified; F3a/F3b source CI passed; F3b workerd gate in progress.**

Issue: [#760](https://github.com/yiwssx/new-www.rcat.ac.th/issues/760). Retain full CMS/Auth/Media/Complaint parity and live failover/return acceptance. Do not reopen #796 or the closed staging experiment.

## Verified baseline (2026-11-29)

- F1 PR [#798](https://github.com/yiwssx/new-www.rcat.ac.th/pull/798) merged after [exact-head CI 46275991059](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46275991059) 11/11, offline failover and CodeQL PASS. Main `c9cadca0a5183789b1648e7f600021894727fb51`.
- F2 [standby deploy 46276971508](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46276971508) PASS: exact SHA, hashed asset, lightweight organization index, live public data/CORS, route protection, real browser hydration. Provider readback Worker version `62daa932-d822-40da-b358-4a759481dfcb` at 100%; previous version `2e65d776-3865-4054-b4ca-7259c5951670` retained. See [release checkpoint](https://github.com/yiwssx/new-www.rcat.ac.th/issues/760#issuecomment-7257919339).
- Vercel primary alias still READY at `1831371b2d63873410f91184cab4b9c58d993cf6`; automatic new-main deploy CANCELED. Standby-only paths are excluded by the existing Vercel build-impact policy; the cancellation reason was not independently confirmed. Do not assume Vercel is on the same SHA. Primary-flow UAT and #796 D1 release acceptance retained. Post-merge [main CI 46276971511](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46276971511) now PASS 11/11 on exact main SHA.
- Gateway version `cc792d22-4fe0-427d-85d9-4e7776739116` and Public API deployment unchanged. Actual standby still public read-only CSR; gateway never replays unsafe/private requests to it. No live failover/return or authenticated standby field acceptance.

## Ordered acceptance gates

| Gate                                                     | Status             | Evidence / next step                                                                                                           |
| -------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| F0 — primary recovery and source identity reconciliation | COMPLETE           | Historical primary release and old standby checkout matched.                                                                   |
| F1 — standby release identity, lightweight read contract | COMPLETE           | #798, exact-head CI PASS.                                                                                                      |
| F2 — reviewed public read-only standby refresh           | COMPLETE           | Owner-approved release and independent provider readback above.                                                                |
| F3 — source-first parity contract and implementation     | IN PROGRESS        | Draft #799: F3a/F3b source CI PASS; isolated built-SSR workerd gate queued next, no production wiring. Then protected proxies. |
| F4 — integrated parity/security evidence                 | PENDING            | Required CI, negative and side-effect/duplicate prevention tests, SSR/SEO/browser behavior and authorized field checks.        |
| F5 — controlled real failover, return and closure        | PENDING / APPROVAL | Separate maintenance window, explicit rollback and real transition evidence. Synthetic evidence is not a substitute.           |

## F3a — shared sitemap core (source only)

- Extract existing registry/URL/XML/public snapshot logic into `server/publicSitemap/core.mjs`; the Vercel adapter re-exports the existing helper API and preserves its request/response, in-memory cache, last-known-good, CDN headers and fallback behavior.
- `cloudflare/web-parity/sitemap-candidate.mjs` is a standalone Fetch handler, **not** imported by any deployed Worker, Gateway or deploy configuration. Candidate uses fixed canonical hostname, exact path and GET/HEAD; service binding requests are fixed public snapshot reads without credentials/caller headers/query, redirects or network fetch fallback. No duplicated route registry or database.
- Candidate has request-local state and drained parallel reads; explicit conservative 12 announcement-page, 2 MiB snapshot and 8 MiB aggregate input limits. Reject malformed/over-budget snapshots, return explicit static-fallback XML rather than partial live output. No cross-request I/O promises, no cache activation. Limits are provisional until measured snapshots and D1 cost evidence exist; do not equate isolated handler tests with production SSR, cache or runtime parity.
- Offline tests compare complete Vercel and candidate XML from identical fixtures; confirm exclusions, canonical URLs, Unicode organization slugs, paging, healthy and degraded modes, HEAD, write/host blocking, credential stripping, size/pagination budgets and concurrent isolation. Exact F3a head `ed62bed9d55f347877ea732317b0b41326be8c43`: [CI 46277959264](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46277959264) and [offline failover 46277959194](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46277959194) PASS. No persistent staging or deployment. Merge of runtime-impacting Vercel source would be separately authorized because it can trigger the existing Vercel deployment.

## F3b — shared public SSR document + request-scoped transport (source only)

- `src/publicSsr.ts` extracts the existing route/legacy permalink resolver and calls the same React renderer; `src/vercelSsr.ts` remains the Vercel rewrite/cache adapter. No public registry changes; legacy redirects/not-found and HTTP semantics kept. Portable Web Crypto nonce preserves the existing 192-bit CSP nonce contract.
- Optional `PublicReadTransport` flows from SSR runtime -> Router context -> public route loader/query options -> `getPublicJson`. Browser and Vercel defaults unchanged; no global fetch/env mutations, no serialization of a binding into hydration data. The candidate creates one bounded transport per request. Legacy lookup uses the same transport. Keep request-local Router/QueryClient/Emotion and hydration keys.
- `cloudflare/web-parity/ssr-candidate.ts` handles only direct canonical public URLs/methods, excludes internal rewrite markers and private/static endpoints, strips caller credential/forwarding headers, preserves actual renderer status, canonical redirect and CSP nonce, sends no-store/noindex on errors, rejects unsafe redirect targets. `ssr-transport.ts` uses the existing bound API only; fixed GET allowlist (no analytics writes), combined cancellation, redirect rejection, sanitized response headers and provisional 16-read / 2 MiB per-response / 8 MiB aggregate limits. Not imported by deployed Workers or gateway.
- Node transport suite 5/5 locally: path/query/credential boundaries, HTTP errors/redirects, streamed and aggregate budgets, cancellation. Actual React renderer candidate tests added to existing `src/test/vercelSsrCutover.test.tsx` with fixture service binding and global network fetch disabled. Require full CI (including SSR tests), real Workers compatibility, asset packaging, no-JS and hydration browser tests, CPU/memory/cost/cache evidence before activation; no claim of actual Workers runtime parity yet. Current Emotion finalizer buffers full SSR HTML; validate bounded Worker memory/CPU before enabling.
- Exact head `d9b1a72007b4165bb970daa54805ab6b631f7d46`: [CI 46279462096](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46279462096) 11/11 PASS; full unit 2,968 + 47 tests PASS (SSR cutover fixtures 16/16); Functional E2E 149/149; [offline failover 46279462086](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46279462086) 93/93 plus existing dry runs PASS. These logs do not demonstrate workerd SSR compatibility.
- Added an isolated workerd gate in the existing offline workflow: shared fixture payloads, production Vite manifest and SSR build, explicit Wrangler dry-run and Miniflare using the locked Wrangler runtime. Local fixture Service Binding only, denied unbound egress, no production resources, persistent preview, cache or route activation. Assert actual HTML, nonce isolation, document size/existing asset references, no-store, method/status/redirect guards, and provisional fixture read counts. New gate awaits CI; asset serving/hydration, production CPU/memory/billing/D1 and cache behavior remain unproven.
- Keep existing candidate/source-only change in #799; merge impacts Vercel runtime build and requires separate approval. No gateway, DNS, D1, credentials or live route changes.

## Remaining F3 contract inventory

- Public SSR: complete real Worker build/isolated-runtime evidence and asset/cache integration for F3b. Maintain SSR canonical + CSP + hydration, canonical Public Worker/D1 reads, noindex degraded CSR.
- CMS authentication: `server/cmsAuth/dispatcher.mjs`, cookie, handlers, upstream and rate limiter. Keep canonical Worker identity, lifecycle, session TTL/revocation, MFA and CSRF; no alternate identity or role DB.
- Admin: `server/adminProxy/handlers.mjs`; canonical capabilities, revision-aware writes and audit; method/path allowlists, streaming limits/statuses.
- Media and complaint: `server/appsScriptProxy/handler.mjs`, `server/complaint/handler.mjs`; approved server-only bounded upstreams, file/body validation and same-origin controls; isolated complaint boundary. Include CSP report routing and explicit-refresh health aggregation; do not silently drop functionality.
- Route private/unsafe traffic to exactly one runtime **before** dispatch; no retries to another origin on ambiguous sends. Require duplicate-prevention/outcome, authorization and rollback evidence before write failover. A read-only degradation is preferable to false success or duplication.

## Guardrails and next action

No source work authorizes production. Do not change institutional DNS/NS, siblings, routes, Vercel settings, production D1, Apps Script, Drive, paid plans or credentials. Reuse existing protected gates and `X-RCAT-Request-ID`; keep #713 independent. No new persistent Preview and no browser direct Apps Script.

Next: verify the new exact-head #799 CI and isolated workerd gate logs (including bundle and fixture read/HTML size evidence); fix any runtime incompatibility. Then validate asset serving, hydration and cache/limits and proceed to protected feature slices. F3 remains incomplete until all acceptance tests and deployment decisions are covered.
