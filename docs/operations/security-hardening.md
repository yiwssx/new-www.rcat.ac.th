# Security Hardening Notes

M21 and P1 introduced the historical header/report-only CSP baseline. Current enforced CSP and security ownership are governed by [P6B Security Enforcement](p6b-security-enforcement.md), the checked-in source, and [Current Runtime Ownership](../architecture/current-runtime-ownership.md). The Cloudflare public failover boundary must be evaluated separately.

## Vercel Frontend Headers

Configured in `vercel.json` for all routes:

- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `X-Frame-Options: DENY`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `Content-Security-Policy` with the current application/media boundary

HSTS preload is intentionally not enabled.

## CSP enforcement

The report-only rollout is historical. Vercel's checked-in static header enforces the policy in `vercel.json`; Public SSR sets its per-request nonce policy through `src/entry-server.tsx` and `src/security/cspPolicy.ts`. Static CSR compatibility permits inline scripts; nonce-based SSR does not require `unsafe-inline` for scripts. Neither policy uses `unsafe-eval`. The source owns the exact approved script, connect and frame origins (including consent-controlled analytics and supported media providers). Do not copy a stale literal origin list into this runbook.

Sarabun is self-hosted under `public/fonts`. Preserve the sanitized `/api/csp-report` collector: maximum 32 KiB, finite allowlisted fields, query/fragment stripping and no-store responses. Never log raw reports, headers, cookies or credentials. Changes to CSP require representative regression evidence and the rollback readiness gate; see `config/csp-enforcement-readiness.json`.

## Worker Headers

Applied centrally to Worker responses after the CORS wrapper:

- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `X-Frame-Options: DENY`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- `Cross-Origin-Resource-Policy: same-site`

## Worker CORS And Public Analytics Origins

Public structured reads and public analytics writes now have separate cross-origin policies:

- Public GET/read routes retain the existing open fallback (`Access-Control-Allow-Origin: *`) when `PUBLIC_API_ALLOWED_ORIGINS` is not configured. This preserves intentional public-read interoperability.
- Public-read preflight retains the existing compatibility advertisement `GET, POST, OPTIONS`; the router still rejects unsupported actual POST routes with `405 Method Not Allowed`.
- `/api/public/site-view`, `/api/public/presence`, `/api/public/content-view`, and `/api/public/runtime-incident` use `PUBLIC_ANALYTICS_ALLOWED_ORIGINS` and advertise only `POST, OPTIONS`.
- Browser-origin analytics requests fail closed when the analytics allowlist is missing or does not contain the normalized request origin.
- The Worker also rejects an actual analytics POST carrying an untrusted `Origin` before the write reaches D1.
- Requests without an `Origin` remain available to non-browser/server-to-server tooling and continue to be governed by the existing Cloudflare edge rate-limit bindings.
- Production tracks `https://www.rcat.ac.th` as the approved analytics browser origin. Local development must declare their own explicit analytics origin when browser telemetry is intentionally exercised.
- Admin CORS remains credentialed and fail-closed through `ADMIN_WRITE_ALLOWED_ORIGINS`.

`PUBLIC_ANALYTICS_ALLOWED_ORIGINS` is not a secret. It is a deployment policy value and should contain only trusted browser origins, comma-separated when more than one is required.

## Current Dependency And Auth Boundary

- Current full-tree and production audit results are recorded in
  `docs/maintenance/dependency-current-status.md`.
- Deprecated transitives remain documented in `docs/development/current-warning-inventory.md`; neither is application runtime code.
- The completed `bcryptjs` migration retains server-side authentication
  ownership and browser-bundle isolation. Hash/compare, legacy verification,
  lockout, disabled-user, session, MFA, recovery, and fail-closed algorithm
  behavior remain guarded by authentication tests.
- Real D1 IDs, Access AUD values, credentials, and private deployment values must remain outside tracked files. Repository guard tests intentionally fail when such values appear in tracked Wrangler configuration.

## Cloudflare Recommendations

- Keep the CMS Session boundary enforced for every admin entry point.
- Keep public analytics rate limits in addition to the browser-origin guard; CORS/origin checks are not a substitute for abuse controls.
- Preserve the existing Vercel edge WAF and Worker Admin/Auth rate-limit boundaries documented in P6B.
- Evaluate any proposed additional zone-level WAF rules as a separately approved security change.
- Alert on repeated 401/403 responses for admin backup and write endpoints.
- Keep D1 backup files outside public storage and source control.
