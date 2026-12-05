# Environment Variables

Updated: 2026-10-04.

This Vite app only exposes browser-readable variables whose names start with `VITE_`.

Treat every `VITE_` value as public because it can be bundled into client JavaScript.

Do not commit real environment values, deployment URLs for private environments, tokens, passwords, cookies, service account data, Access AUD values, D1 IDs, or any other secret material.

## Verified Production Environment State

On 2026-09-11 the operator directly inspected the live Vercel and Cloudflare environment configuration and confirmed:

- Vercel Production uses the server-only `COMPLAINT_API_URI` for the dedicated complaint endpoint;
- the retired compatibility variable `VITE_COMPLAINT_API_URI` is absent from the live Vercel environment;
- the CMS-auth observation follow-up is complete;
- legacy-only CMS-authentication environment values governed by `docs/cms-auth-final-cutover.md` are retired from the applicable Vercel and Cloudflare live environments.

This is operator-attested production evidence, recorded in `docs/operations/environment-retirement-verification-2026-09-11.md`. The application may retain compatibility parsing in server source, but retired variables are not current Production configuration and must not be restored merely because compatibility code still recognizes them.

## Vercel Build Toolchain

The repository contract is Node `26.x` and pnpm `12.x`. `package.json#packageManager` is the single exact pnpm version used by Corepack and every `pnpm/action-setup` step. Renovate may propose pnpm 12 patch/minor updates for manual review after CI and Preview evidence; it must never resolve pnpm 13 or put a range in `packageManager`. The `.node-version` file tracks Node major `26` without hard-coding a patch. The shared GitHub Actions setup uses `check-latest: true` to resolve the newest available Node 26 release. Vercel uses `engines.node` for Node selection. To make Vercel honor the exact `packageManager` pin through Corepack, configure the non-secret build variable `ENABLE_EXPERIMENTAL_COREPACK=1`; do not replace the frozen-lockfile install with a permissive install command.

## Public Frontend Variables

| Variable                         | Purpose                                                                                                                                                                     | Required                                  | Notes                                                                                                                  |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `VITE_CMS_SITE_NAME`             | Public CMS/site display name override.                                                                                                                                      | Optional                                  | Use only when a deployment needs a name different from `src/config/project-settings.json`.                             |
| `VITE_PUBLIC_SITE_URL`           | Canonical public site URL used by browser links and metadata; also accepted as a server sitemap fallback.                                                                   | Optional                                  | Prefer server-only `PUBLIC_SITE_URL` for the runtime sitemap function.                                                 |
| `VITE_CLOUDFLARE_PUBLIC_API_URL` | Browser-safe Cloudflare Worker public API origin used by Public reads, analytics, and live visitor statistics.                                                              | Required for browser Public API operation | The Worker origin itself is public; do not include secrets in the URL.                                                 |
| `VITE_PUBLIC_ANALYTICS_STRATEGY` | Selects the single Google page-view transport for Public routes. Supported values are `gtm` or `gtag`; the deprecated `both` value remains a compatibility alias for `gtm`. | Optional                                  | Omit or use an unknown value to select the built-in `gtm` default. Auth and Admin routes do not load Public telemetry. |

Public structured data is Cloudflare-only. There is no `VITE_PUBLIC_API_PROVIDER` runtime selector.

Admin structured reads and writes always use the fixed same-origin `/api/admin-proxy` path. No browser variable selects an Admin provider, migration mode, proxy path, or direct Worker Admin origin.

Public image delivery uses the non-secret `VITE_PUBLIC_IMAGE_DELIVERY_BASE_URL` and comma-separated `VITE_PUBLIC_IMAGE_DELIVERY_INTENTS` configuration in `.env.production`. See [Runtime Deployment Guide](../deployment/runtime-deployment-guide.md) for the checked-in production scope. Optional public telemetry requires valid affirmative consent and remains excluded from authentication routes.

## Vercel Public SSR Variables

Configure the Cloudflare Public API origin server-side for SSR:

| Variable                         | Purpose                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_PUBLIC_API_URL`      | Preferred server-side Cloudflare Worker public API origin used by SSR and server Public reads.                            |
| `VITE_CLOUDFLARE_PUBLIC_API_URL` | Browser-safe compatibility fallback when the server-only variable is absent; browser bundles also use this public origin. |

Server-side code gives `CLOUDFLARE_PUBLIC_API_URL` precedence over the `VITE_` alias.

The configured URL must be the canonical production Worker endpoint. The repository no longer defines a persistent Cloudflare Preview runtime. Vercel production values are maintained separately from the Worker/D1 repository release configuration.

## Vercel Admin Proxy Variables

Configure these in Vercel environment settings.

| Variable                   | Purpose                                                              |
| -------------------------- | -------------------------------------------------------------------- |
| `CLOUDFLARE_ADMIN_API_URL` | Cloudflare Worker admin API origin.                                  |
| `CMS_AUTH_PROXY_SECRET`    | Server-only secret shared by the Vercel CMS proxies and Worker.      |
| `GOOGLE_APPS_SCRIPT_URL`   | Apps Script Web App URL used by the server-side media/file bridge.   |
| `APPS_SCRIPT_WEB_APP_URL`  | Alternate Apps Script Web App URL accepted by the media/file bridge. |
| `APPS_SCRIPT_BRIDGE_TOKEN` | Server-only bridge token shared with Apps Script where required.     |

The legacy-only CMS-auth values listed in `docs/cms-auth-final-cutover.md` Stage D are retired from the live environments. Keep the current CMS Session/MFA/proxy boundary; do not restore shared-password, legacy-session, smoke-token, old Access-identity, or obsolete auth-flag configuration.

## Vercel Runtime Sitemap Variables

Configure these as server-side Vercel variables for `api/sitemap.mjs`.

| Variable                    | Purpose                                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_SITE_URL`           | Canonical public origin written into sitemap URLs. Falls back to `VITE_PUBLIC_SITE_URL` and then the request host.  |
| `CLOUDFLARE_PUBLIC_API_URL` | Cloudflare Worker public API origin used to read published content. Falls back to `VITE_CLOUDFLARE_PUBLIC_API_URL`. |

The runtime sitemap reads published News and Blog content and the Announcements contract, including paginated published Public page items. It combines those canonical content records with the known indexable static route set. It does not depend on `/api/public/home` or the Public menu to construct sitemap routes. These URLs are server configuration, not secrets, but obsolete or non-production origins should not be committed.

## Complaint Proxy Variable

Canonical and verified live Vercel Production configuration:

| Variable            | Purpose                                                                  |
| ------------------- | ------------------------------------------------------------------------ |
| `COMPLAINT_API_URI` | Dedicated complaint Apps Script `/exec` endpoint used only by the proxy. |

The browser submits to same-origin `/api/complaint`; do not expose the complaint Apps Script endpoint to browser code. `VITE_COMPLAINT_API_URI` is not current Production configuration and is verified absent from the live Vercel environment. Server-side compatibility parsing may remain for an old deployment, but that does not authorize reintroducing the variable.

## Cloudflare Worker Variables

Configure these in Cloudflare Worker environment settings.

`CMS_MFA_ENCRYPTION_KEY` and `CMS_MFA_ENCRYPTION_KEY_VERSION` are Worker-only. Do not configure them in Vercel.

| Variable                         | Purpose                                                                    |
| -------------------------------- | -------------------------------------------------------------------------- |
| `ADMIN_WRITE_ALLOWED_ORIGINS`    | Allowed frontend/admin origins.                                            |
| `CMS_AUTH_PROXY_SECRET`          | Server-only secret shared with the Vercel CMS proxies.                     |
| `CMS_MFA_ENCRYPTION_KEY`         | Server-only encryption key for CMS MFA secrets.                            |
| `CMS_MFA_ENCRYPTION_KEY_VERSION` | Version label for the active CMS MFA encryption key.                       |
| `DB`                             | D1 database binding containing CMS data, users, credentials, and Sessions. |

`PUBLIC_API_ALLOWED_ORIGINS` controls public-read CORS (wildcard fallback); `PUBLIC_ANALYTICS_ALLOWED_ORIGINS` is the separate explicit browser analytics/incident allowlist. Preserve the checked-in Worker rate-limit bindings; origin policy does not replace abuse protection.

The production Worker `DB` binding targets the existing data-bearing D1 whose legacy physical Cloudflare name is `rcat-public-api-preview`. That physical label does not define an environment anymore; the canonical role is production.

## GitHub Production Release Secrets

Cloudflare release workflows run only through the protected GitHub `production` environment and require:

| Secret                           | Purpose                                                                                                                 |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`          | Cloudflare account used by Wrangler.                                                                                    |
| `CLOUDFLARE_API_TOKEN`           | Protected Wrangler credential for the explicitly approved release workflow.                                             |
| `RCAT_PRODUCTION_D1_DATABASE_ID` | UUID of the promoted data-bearing D1, physically still named `rcat-public-api-preview`; authoritative release identity. |

Read-only D1 preflight, recovery drill and auth diagnostic use the separate `CLOUDFLARE_D1_READ_TOKEN`. Manual account analytics observability uses `CLOUDFLARE_ANALYTICS_READ_TOKEN`. Do not substitute a privileged deployment token for either.

The unused empty D1 that was physically named `rcat-public-api-production` was deleted on 2026-08-16 and is not recreated. Set `RCAT_PRODUCTION_D1_DATABASE_ID` only to the UUID of the promoted data-bearing D1 and never commit that UUID to Git.

## Apps Script Media Bridge Variables

Configure these as server-side variables only.

| Variable                   | Purpose                                                            |
| -------------------------- | ------------------------------------------------------------------ |
| `GOOGLE_APPS_SCRIPT_URL`   | Apps Script Web App URL used by the server-side media/file bridge. |
| `APPS_SCRIPT_WEB_APP_URL`  | Alternate Apps Script Web App URL variable accepted by the bridge. |
| `APPS_SCRIPT_BRIDGE_TOKEN` | Server-only bridge token shared with Apps Script where required.   |

Do not expose bridge URLs, bridge tokens, the CMS proxy secret, MFA encryption material, or D1 identifiers through `VITE_` variables.

## Removed From Current Frontend / Production Runtime

The following are not current frontend/Production configuration and must not be restored:

- `VITE_PUBLIC_API_PROVIDER`;
- `VITE_GOOGLE_APPS_SCRIPT_URL`;
- `VITE_COMPLAINT_API_URI` in the live Vercel environment;
- legacy-only CMS-authentication environment values retired by the final cutover;
- browser-selected Admin provider/migration modes for production structured data;
- a persistent Cloudflare Preview environment selector.

The current admin runtime uses the Vercel CMS Admin proxy and the role/capabilities derived from Cloudflare D1. The public frontend and runtime sitemap use the Cloudflare public API. Apps Script remains server-side only for the media/file bridge and the isolated complaint destination through their respective Vercel proxy boundaries.

## Current Status

The project is in the **v3.3.2 production-governance and governed-maintenance baseline** on `main`. The v3.3.2 Content Editor Performance release is complete, production-verified, tagged, and published; the preceding v3.3.1 Content Operations D1/Worker release remains complete. Reliability Roadmap v2 Phase 0, Phase A, Phase B/B1-B3, and Phase C are complete, and no reliability, migration, or release workstream is active. Cloudflare environment convergence remains local development plus one protected production runtime. Operator verification on 2026-09-11 closed the complaint-variable migration and CMS-auth legacy-environment retirement follow-ups.

See `docs/architecture/current-project-state.md`, `docs/architecture/current-runtime-ownership.md`, `docs/architecture/production-environment-convergence-2026-08-16.md`, [docs/releases/v3.3.2-release-baseline.md](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/releases/v3.3.2-release-baseline.md), and `docs/operations/environment-retirement-verification-2026-09-11.md` for the current state. `docs/architecture/post-p5h-current-project-state.md` is a preceding historical snapshot.
