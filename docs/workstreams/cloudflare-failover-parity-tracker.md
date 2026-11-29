# Cloudflare failover functional parity — #760

**Status: ACTIVE — release identity correction in review; functional parity pending.**

Issue: [#760](https://github.com/yiwssx/new-www.rcat.ac.th/issues/760). The existing 2026-11-18 owner decisions retain full CMS/Auth/Media/Complaint parity and live failover/return acceptance. Do not reopen #796 or the closed historical staging experiment.

## Current verified baseline (2026-11-29)

- Vercel Production READY at main `1831371b2d63873410f91184cab4b9c58d993cf6`; CI [45734640698](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/45734640698) 11/11. Prior primary-flow UAT and the #796 release acceptance are retained.
- Cloudflare Standby version `2e65d776-3865-4054-b4ca-7259c5951670` (100%) matches the version printed by [run 40869555341](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/40869555341), exact checkout `28936126a3f8c4e5f298dac500d006b9ebdec1c8`, 2026-10-29. The main comparison is 19 commits ahead, zero behind. The old CSR client predates #797 lightweight index/scoped-detail reads. No runtime D1 regression magnitude is inferred.
- Provider configuration and bindings were read back in the [post-pause checkpoint](https://github.com/yiwssx/new-www.rcat.ac.th/issues/760#issuecomment-7257555613). Active gateway, certificate and standby do not establish full parity, live outage switching or authenticated field acceptance.
- The actual standby is a public read-only CSR runtime; the gateway deliberately does not replay unsafe/private requests into it after primary failure. Preserve that safety invariant.

## Ordered acceptance gates

| Gate                                                     | Status             | Evidence / next step                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F0 — primary recovery and source identity reconciliation | COMPLETE           | Exact main and historical Worker version/run matched above.                                                                                                                                                                                                                                                           |
| F1 — standby release identity, lightweight read contract | IN REVIEW          | Source-only branch `feature/standby-release-identity-760`: generate separate build witness, check exact reviewed main SHA and matching hashed entry, check lightweight organization index via standby. Local mock/fixture checks 80/80, generator fixture and wrong-SHA rejection passed. Full remote checks pending. |
| F2 — reviewed public read-only standby refresh           | PENDING / APPROVAL | Protected merge triggers the existing standby deploy workflow; approve that release separately. Require exact deployed SHA and entry, live public smoke, version ID, retained previous version for rollback; no DNS/route changes or fabricated outage.                                                               |
| F3 — source-first parity contract and implementation     | PENDING            | Inventory and adapt runtime ownership by feature slice; offline deterministic fixtures and transient test harness only. No new persistent Preview D1/Worker, no browser direct Apps Script and no duplicated authorization authority.                                                                                 |
| F4 — integrated parity/security evidence                 | PENDING            | Existing required CI, security controls, negative and side-effect/duplicate prevention cases, SSR/SEO/browser behavior and current-host authorized field checks. No live write probes without a separate protected approval and cleanup plan.                                                                         |
| F5 — controlled real failover, return and closure        | PENDING / APPROVAL | A separately authorized maintenance window, explicit rollback and real transition evidence. Do not count simulated fallback, provider status or public-only smoke as full parity.                                                                                                                                     |

## F3 contract inventory and boundaries

- Public SSR/sitemap: `api/ssr.ts`, `src/vercelSsr.ts`, `api/sitemap.mjs`, shared route registry; preserve published-data contracts, SSR/canonical semantics and safe noindex on a degraded CSR response. Public reads stay on the canonical Worker/D1.
- CMS authentication: route dispatch in `server/cmsAuth/dispatcher.mjs`, shared cookie, handler, upstream and rate-limiter modules. Keep canonical Worker identity, lifecycle, session TTL/revocation, MFA and CSRF; do not mint alternative identities or create a second role database.
- Admin: `server/adminProxy/handlers.mjs` and canonical Worker capabilities, revision-aware writes and audit. Preserve method/path allowlists, streaming limits and response statuses.
- Media and complaints: `server/appsScriptProxy/handler.mjs` and `server/complaint/handler.mjs`; keep approved server-only upstreams, file/body validation and same-origin controls, and the isolated complaint boundary. Do not replay ambiguous writes. Include CSP report routing and health aggregation in the runtime inventory rather than silently dropping existing behavior.
- Reuse existing security policies, correlation IDs, secret management, and production approval gates. Design shared, tested request/response seams rather than two independent authorization implementations. Inspect Node request/response and runtime dependencies before selecting an adapter. Do not assume Node compatibility alone proves parity.
- Plan safe traffic selection **before** dispatch of writes, with no automatic retry to another runtime after an ambiguous send. Require exact outcome and duplicate-prevention evidence before any write failover. A read-only degraded mode remains preferable to a false successful or duplicated mutation.

## Guardrails and handoff

No source work is production authorization. Do not change institutional DNS/NS, sibling services, Cloudflare routes, Vercel settings, production D1, Apps Script, Drive, paid plans, or credentials. Preserve #713 independently scoped security audit; do not label this work as that audit.

Next checkpoint: re-read the F1 PR's exact head and its normal CI and Cloudflare Emergency Failover Check; correct actual failures without weakening gates. Once green, separately approve the known standby deployment side effect before merge. Continue F3 with a bounded module slice after F1/F2; never assume this tracker proves implementation or full parity.
