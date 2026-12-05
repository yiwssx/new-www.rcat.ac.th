# Site View Tracking

Updated: 2026-09-11.

The public website records lightweight, privacy-friendly site view counters through the Cloudflare Worker and D1 public analytics path.
This replaces manual visitor statistic entry for the `Website Visitors / สถิติผู้เข้าชมเว็บไซต์` card.

Project-state note: site-view tracking is part of the post-P5H production baseline and is owned by Cloudflare Worker and D1. Current project status is defined by `docs/architecture/current-project-state.md`; M20/M21 are historical migration/stabilization records and are not active phases.

## Consent precondition (2026-10-21)

Public site-view and presence writes occur only after the visitor actively
accepts the analytics category in the cookie-consent interface. If consent is
missing, rejected, expired or withdrawn, the tracker does not mount and does
not store a visitor identifier. The aggregate visitor statistics may still be
displayed from existing stored counts without identifying the reader.
Consequently, totals are metrics for consenting browsers rather than a
complete census of all website visitors.

Consent versioning, revocation and external Google/Vercel analytics boundaries
are documented in `docs/features/public-cookie-consent.md`.

## What Is Counted

- `totalViews`: accepted public page views.
- `usersToday`: unique anonymous browser visitor ids active today.
- `usersYesterday`: unique anonymous browser visitor ids active yesterday.
- `usersThisMonth`: sum of daily unique-browser counts in the current month.
- `usersThisYear`: sum of daily unique-browser counts in the current year.
- `totalUsers`: sum of daily unique-browser counts across retained daily aggregates.
- `onlineUsers`: unique anonymous browser visitor ids active in the last 5 minutes.
- `updatedAt`: latest accepted site view timestamp.

Daily unique users are browser-based, not identity-based. A person using two browsers or clearing storage can be counted more than once. Month, year and historical totals are not cross-day deduplicated people or browsers.

## Privacy Model

The frontend creates a random anonymous visitor id and stores it in localStorage under:

```text
rcat.site.visitor.id
```

The tracking request sends only:

- anonymous `visitorId`
- public `path`
- client `timestamp`
- page title, capped to a short public string
- optional referrer origin only, not the full referrer URL

The analytics payload does not include email, name, login state, IP address or raw user agent. The Worker separately uses Cloudflare client-IP metadata to derive a scoped hashed key for edge rate limiting; do not store raw IP or extend the analytics payload.

## Tracking Behavior

Only public routes are tracked. These routes are excluded:

- `/login`
- `/activate-account`
- `/reset-password`
- `/admin`
- `/admin/*`

The tracker runs on route changes and dispatches the Cloudflare POST with `fetch()` and `keepalive: true`. The request is fire-and-forget; page rendering does not wait for it, and failures are ignored silently.

The frontend throttles duplicate tracking for the same path for 30 minutes to avoid React StrictMode double effects and repeated refreshes. The Cloudflare Worker/D1 analytics path also enforces server-side throttling and aggregation rules for site view, content view, visitor presence, and live visitor stats.

## Backend Storage

The Cloudflare Worker accepts public analytics writes for approved public routes and stores aggregate counters in D1. The endpoint updates analytics storage only and does not rebuild CMS snapshots.

Storage uses D1 analytics tables for privacy-safe aggregate counters and presence windows. The system must not store email, name, login state, raw user agent, API tokens, or secrets in these public analytics records.

## Cache And Staleness

`site-view` does not call `invalidatePublicSnapshotCache()`. This is intentional: invalidating public snapshots on every page view would recreate the slow public API behavior the cache is meant to avoid.

The homepage visitor card reads stats from the Cloudflare public home/visitor stats responses, so visible stats can be stale until the public cache expires. This keeps page load fast and avoids blocking public rendering.

## Admin Behavior

Admins can enable or disable the public display of the visitor stats card. Counted values are read-only in Settings because they are generated automatically from public site views.

## Deployment Steps

Deploy the frontend and Worker only when those surfaces changed. Apps Script deployment is not required for site-view tracking unless the separate media/file bridge code changed.

```powershell
pnpm worker:typecheck
pnpm build
```

Public structured data and analytics are Cloudflare-only. There is no `VITE_PUBLIC_API_PROVIDER` runtime selector. Browser code uses the non-secret `VITE_CLOUDFLARE_PUBLIC_API_URL`; server-side Public reads use `CLOUDFLARE_PUBLIC_API_URL` with the browser-safe alias retained only as the documented compatibility fallback. Do not configure site-view tracking through `VITE_GOOGLE_APPS_SCRIPT_URL`.

## Manual Verification

1. Deploy the frontend and/or Worker only when the corresponding source changed.
2. Confirm the approved Cloudflare Worker/D1 production runtime is configured.
3. Open a public page in a normal browser, verify no tracking before consent, then explicitly accept optional analytics for the test.
4. In DevTools Network, filter for the configured Cloudflare Public API origin.
5. Confirm a non-blocking public analytics request.
6. Refresh the same path repeatedly and confirm the 30-minute throttle prevents excessive increments.
7. Visit a different public route and confirm a new accepted view is counted.
8. Visit `/login` and `/admin` and confirm no public analytics request is sent.
9. Confirm the visitor stats card updates after the public-home cache window expires.
