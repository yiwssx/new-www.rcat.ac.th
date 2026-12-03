# Vercel Fluid Active CPU optimization

Status: **ACTIVE** — source-only first optimization, exact-head CI pending.

## Scope and boundaries

- Reduce needless Vercel middleware execution and Public SSR CPU without changing site freshness, authorization, SEO, canonical routing, or production failover ownership.
- Base: main `b810423ea91009873ee23fcfcb75c47547449ebd` ([CI 47018191120](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47018191120) PASS).
- Task branch: `perf/fluid-cpu-ssr-fast-path`; the associated PR and its exact head are authoritative for CI.
- Source-only work. No merge, production deployment/configuration/DNS, protected operations, real traffic probing, or changes to Worker/D1 ownership. Production release requires separate reviewed owner approval.

## Checkpoints

| Step                       | State        | Evidence / next action                                                                                                                                                                                                                                                                                |
| -------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Usage attribution          | COMPLETE     | Middleware contributes significant CPU; /api/ssr is a leading function. Recheck Vercel's environment-filtered, same-window function and response-status attribution before further tuning.                                                                                                            |
| SSR fast-path              | SOURCE READY | Lazily initialize shared React SSR only for renderable requests; reject invalid organization details using the existing shared slug contract. Preserve content redirects, valid internationalized slugs, detail no-store, noindex for invalid details, and HEAD semantics.                            |
| CI / runtime compatibility | PENDING      | Require exact-head CI and existing offline Cloudflare failover/Workerd gate. The latter now includes changes to the shared SSR entry in its PR-only path filter.                                                                                                                                      |
| Middleware match narrowing | PENDING      | Vercel's non-Next JS middleware matcher documentation describes path strings. Do not assume host-condition matcher object support. Require generated routing-table evidence and canonical host, deployment alias, gateway marker, API/WAF and static asset equivalence; do not simply exclude assets. |
| Cache and SSR workload     | PENDING      | Classify traffic and status by route; investigate repeated shell/detail render cost, query-key fragmentation and bot requests. Preserve no-store for content and organization detail unless revision-aware invalidation is proven.                                                                    |
| Sustained CPU budget       | PENDING      | Agree quota headroom, measure comparable CPU/request and cumulative burn over a representative window after separately authorized release, and retain manual rollback / incident controls.                                                                                                            |

## Local verification (2026-12-03)

- Pinned pnpm 10.34.9 frozen strict-peer install, pinned Prettier and scoped ESLint passed.
- Targeted Vitest: 31/31 tests across runtime optimization, legacy guard, lazy renderer regression, canonical redirect and real SSR cutover.
- Typecheck, client build, Vite SSR build and SSR cutover preparation passed; emitted SSR entry uses a dynamic import for the renderer.
- Offline matched A/B: same dependencies, eight fresh Node processes per variant, import generated SSR entry and handle the fixed rejected legacy route `/null`. Median process user + system CPU 552.81 ms (base) / 8.53 ms (candidate); both return 404. This measures only that cold path locally, not deployed Fluid CPU or site-wide savings.
- Next: check PR/current exact head and both CI workflows before seeking approval for any production change. Do not infer deployed savings from this benchmark.
