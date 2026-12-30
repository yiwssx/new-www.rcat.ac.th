# www.rcat.ac.th

Official web platform of **Roi Et College of Agriculture and Technology** (วิทยาลัยเกษตรและเทคโนโลยีร้อยเอ็ด).

**Current version:** `3.3.2`  
**Production site:** `https://www.rcat.ac.th/`  
**Package identity:** `www.rcat.ac.th`

> **Proprietary software — All Rights Reserved.**  
> This repository is publicly visible, but the software is **not open source**. Public repository visibility does not grant permission to copy, modify, redistribute, sublicense, publish, commercially exploit, or create derivative works from the college-owned software. See [`LICENSE`](LICENSE).

## Product

`www.rcat.ac.th` is the production website platform and content-management system for Roi Et College of Agriculture and Technology.

It is no longer a template, starter, or standalone CMS project. The current system includes the public website, SSR/SEO runtime, CMS/admin application, API/backend services, structured data, authentication/session services, analytics, media integration, deployment controls, and operational governance required by the production site.

## Current Architecture

Runtime ownership is intentionally split by responsibility:

- **Public website:** React + TypeScript with server-side rendering and hydration on Vercel.
- **Public routing and SEO:** SSR-aware TanStack Router routes, runtime metadata, and runtime sitemap handling.
- **Structured public data and Search:** Cloudflare Worker + D1; Search filtering, ordering, counting, and pagination are backend-owned.
- **Public analytics and visitor statistics:** consent-gated optional browser collection, Cloudflare edge rate limits, Worker + D1 aggregates.
- **Runtime Incident Feed (B2):** privacy-safe browser incident ingest and authenticated operator aggregates through Cloudflare Worker + D1.
- **CMS/admin structured reads and writes:** Cloudflare Worker + D1.
- **CMS identity, sessions, RBAC, MFA, CSRF, step-up assurance, revocation, and user lifecycle:** Cloudflare Worker + D1 through same-origin Vercel proxy routes.
- **System Health / Health Aggregation (B1/B3):** protected `/admin/system-health` plus Vercel server-owned `/api/health-aggregation`; explicit refresh only, no browser infrastructure credentials. GitHub workflow/deployment metadata is resolved from current `main`.
- **Media/file bridge:** Google Apps Script behind authenticated server-side proxy boundaries.
- **Complaint submission:** same-origin Vercel `/api/complaint` to a dedicated Complaint Apps Script; live Production uses server-only `COMPLAINT_API_URI`.
- **File storage:** Google Drive.
- **Frontend/server deployment:** Vercel.
- **API/data runtime:** Cloudflare Worker + D1.

Cloudflare remote structured-data runtime is production-only. The canonical production Worker and D1 retain the historical physical name `rcat-public-api-preview` and are promoted in place under `env.production`; the old empty `rcat-public-api-production` resources were deleted and are not current targets.

Vercel remains the primary frontend/SSR origin. The Cloudflare SaaS gateway has guarded automatic public failover enabled (activation verified on 2026-12-04); the fallback is restricted to eligible public reads. Protected requests and ambiguous writes are not replayed. Natural outage failover was observed on 2026-12-24. Recovery and full protected parity require separate evidence. See [Master Issue #905](https://github.com/yiwssx/new-www.rcat.ac.th/issues/905) for current acceptance and operational work.

The authoritative runtime ownership document is [`docs/architecture/current-runtime-ownership.md`](docs/architecture/current-runtime-ownership.md).

Reliability Roadmap v2 is complete: Phase 0, Phase A, Phase B (B1/B2/B3), and Phase C are complete. There is no active Reliability Roadmap v2 implementation phase; future reliability development requires a new explicit scope. The architecture/release baseline is described in [`docs/architecture/current-project-state.md`](docs/architecture/current-project-state.md); live work status and acceptance are tracked exclusively in [GitHub Issues](https://github.com/yiwssx/new-www.rcat.ac.th/issues).

Production environment retirement follow-ups are also complete and operator-verified as of 2026-09-11: live Vercel Production uses `COMPLAINT_API_URI`, retired `VITE_COMPLAINT_API_URI` is absent from the live Vercel environment, and legacy-only CMS-auth environment values are retired from the applicable Vercel/Cloudflare environments. See [`docs/operations/environment-retirement-verification-2026-09-11.md`](docs/operations/environment-retirement-verification-2026-09-11.md).

## Product Generations

The project predates formal semantic versioning. Its history has been reconstructed from explicit architecture and release evidence without rewriting the Git commit graph.

| Version  | Generation                   | Product boundary                                                                    |
| -------- | ---------------------------- | ----------------------------------------------------------------------------------- |
| `v1.0.0` | Apps Script generation       | Stabilized React/Vite + Apps Script production architecture before D1 migration     |
| `v2.0.0` | Cloudflare + D1 generation   | D1-backed application field-cutover generation                                      |
| `v3.0.0` | SSR generation               | SSR/SEO implementation promoted to production                                       |
| `v3.1.0` | Post-SSR stabilization       | SSR and project-audit remediation baseline                                          |
| `v3.2.0` | Production hardening         | Canonical D1 convergence, recovery, release, and audit hardening                    |
| `v3.3.0` | Governed production baseline | Explicit product identity, licensing, versioning, and current production governance |

The current `v3.3.2` Content Editor Performance patch remains inside the governed `v3.3.x` generation. It reduces the Admin content-editor first-open JavaScript cost, isolates Tiptap/ProseMirror from public and initial Admin-list graphs, and adds editor-specific bundle governance without changing content formats, Worker/API contracts, D1 schema, or editor save behavior. The preceding `v3.3.1` Content Operations release remains the production baseline for content integrity, revision history, guarded restore, and shared content/link validation capabilities.

See [`docs/PROJECT_HISTORY.md`](docs/PROJECT_HISTORY.md) for exact historical anchor commits and rationale. See [`CHANGELOG.md`](CHANGELOG.md) for the release log from the explicit versioning baseline onward.

## Versioning Policy

From `v3.3.0` forward, the project follows semantic versioning with architecture-aware major versions:

- **MAJOR** — new production architecture generation or deliberately breaking platform boundary.
- **MINOR** — significant backward-compatible product capability, stabilization baseline, or production hardening/convergence milestone.
- **PATCH** — backward-compatible fixes, dependency maintenance, documentation corrections, and narrowly scoped operational changes.

`package.json`, release tags, and release notes should move together for future releases.

CI enforces this contract with `node scripts/check-release-version-consistency.mjs`. The newest dated `CHANGELOG.md` release must match `package.json`. Semantic Git tags use the canonical `vX.Y.Z` form. A prepared next version may be merged before its tag exists, but any tagged release must exactly match the package and changelog metadata.

## Source and Licensing

Copyright © 2026 **Roi Et College of Agriculture and Technology**. All Rights Reserved.

This repository is source-visible for project operation, deployment, review, and engineering collaboration. It is not distributed under an open-source license.

The root package declares:

```json
{
  "name": "www.rcat.ac.th",
  "private": true,
  "version": "3.3.2",
  "license": "UNLICENSED"
}
```

`UNLICENSED` is the package-manager signal that no public software license is granted. The human-readable proprietary terms are in [`LICENSE`](LICENSE).

Third-party packages, fonts, libraries, and assets remain subject to their own license terms. For example, bundled font license files continue to apply independently of the college-owned source-code license.

## Stack

- React 19
- TypeScript strict mode
- Vite
- TanStack Router
- TanStack Query and Table
- MUI
- Tailwind CSS v4
- Vercel SSR and server routes
- Cloudflare Workers
- Cloudflare D1
- Google Apps Script media/file bridge
- Google Drive storage
- Vitest
- Playwright

## Toolchain

The checked-in runtime/toolchain contract is:

- Node `26.x`
- pnpm `12.26.0`

Install dependencies with:

```bash
pnpm install --frozen-lockfile --strict-peer-dependencies
```

Start local frontend development with:

```bash
pnpm dev
```

## Quality and Release Gates

Focused development should start with the tests relevant to the change, followed by broader gates when appropriate.

Core repository gates include:

```bash
pnpm format:check
pnpm lint:strict
pnpm test:unit
pnpm test:integration
pnpm build
pnpm worker:typecheck
pnpm worker:deploy:dry
pnpm test:functional
```

Governance and release checks include:

```bash
pnpm perf:check
pnpm media:check
pnpm layout:check
pnpm design:check
pnpm quality
pnpm quality:full
pnpm quality:release
```

Dependency governance includes:

```bash
pnpm deps:status:check
pnpm deps:check
pnpm deps:latest:check
pnpm deps:docs:audit
```

The GitHub `quality` status is a protected merge gate for the production branch. Renovate is the sole automated creator of dependency-update PRs, subject to a three-PR queue, a two-PR-per-hour creation limit, and a four-commit-per-hour rate limit. Its automated squash merges run only during the Bangkok 00:00–06:59 maintenance window after all required checks pass. Major and unstable zero-major updates require manual review. Formatting is checked in CI without a separate branch-mutating autofix workflow.

The committed [dependency status snapshot](docs/maintenance/dependency-current-status.md) is **historical**, not a live registry report: inspect its `Generated at` timestamp before using it. The scheduled **Dependency Monitor** reports live registry and audit changes without modifying branches. The optional manual Snapshot Repair operation only prepares a validated documentation branch; a maintainer must open the PR and merge it through `quality`. `pnpm deps:update:minor` and `pnpm deps:update:latest` are explicitly manual escape hatches, not parallel scheduled updaters. See [Dependency Governance](docs/maintenance/dependencies.md).

## Deployment Model

General deployment ownership:

- React/Vite, SSR, or Vercel server-route change → Vercel deployment.
- Cloudflare Worker runtime/config change → Cloudflare Worker deployment.
- New D1 migration → migration plus compatible Worker release under the repository's production gates.
- Apps Script media/file bridge change → Apps Script deployment.
- Documentation/tests-only change → no runtime deployment is required by scope; the existing ignored-build classifier may conservatively build unclassified paths such as root Markdown files. Verify actual deployment impact before merging.

Operational verification is intentionally consolidated:

- `.github/workflows/production-verification.yml` owns automatic post-CI browser verification plus scheduled P6B security and P6C reliability checks; protected P6A observability and auth-anomaly diagnostics are deliberate manual operations in the same workflow.
- `.github/workflows/production-data-operations.yml` owns the deliberate protected C3 `authenticated-cms-field` operation.
- `.github/workflows/maintenance-recovery.yml` owns the read-only D1 recovery-drill path.

See [`docs/deployment/runtime-deployment-guide.md`](docs/deployment/runtime-deployment-guide.md).

## Security Boundary

Repository visibility must never be treated as a security boundary.

Do not commit:

- secrets or API tokens;
- production credentials;
- Cloudflare account/database secrets;
- private deployment URLs or access credentials;
- session tokens, MFA secrets, or recovery codes;
- encryption/signing keys;
- private operational evidence containing sensitive identifiers.

Checked-in non-secret project settings live in `src/config/project-settings.json`.

Current security and governance controls include CI quality gates, dependency audit/freshness policy, D1 migration sequencing, Worker dry-deploy validation, production data-integrity checks, Apps Script release governance, SSR/CSP readiness checks, recovery documentation, consolidated Production Verification browser/security/reliability guards, B1/B2/B3 operator visibility, manual/protected C3 deep-production regression, the operator-verified environment-retirement baseline, and v3.3.2 Admin editor bundle/dependency-isolation governance.

Do not restore retired `VITE_COMPLAINT_API_URI`, legacy-only CMS-auth environment values, the deleted `rcat-public-api-production` resources as current production targets, retired phase-specific/duplicate workflows, the retired branch-mutating Format Guard, or a persistent Cloudflare Preview workflow without a new explicitly approved architecture scope.

## Current Documentation

GitHub Issues own work status and acceptance; Markdown owns technical guidance, product history and evidence. Use [Master Issue #905](https://github.com/yiwssx/new-www.rcat.ac.th/issues/905) for the website runtime work, [Issue #933](https://github.com/yiwssx/new-www.rcat.ac.th/issues/933) for personnel data semantics, and [Issue #713](https://github.com/yiwssx/new-www.rcat.ac.th/issues/713) for the independent security audit. These links are navigation, not a duplicate status report.

### Product and architecture

- Architecture and release baseline: [Project state](docs/architecture/current-project-state.md).
- Ownership and boundaries: [Runtime ownership](docs/architecture/current-runtime-ownership.md), [production environment convergence](docs/architecture/production-environment-convergence-2026-08-16.md), [public route registry](docs/architecture/public-route-registry-v1-2026-09-27.md).
- Release governance: [Reliability Roadmap v2](docs/architecture/reliability-roadmap-v2.md), [runtime deployment guide](docs/deployment/runtime-deployment-guide.md), [gateway release selection](docs/architecture/gateway-release-selection.md). The gateway decision is not release authority.
- Product history: [Product History](docs/PROJECT_HISTORY.md), [Changelog](CHANGELOG.md), [v3.3.2 release baseline](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/releases/v3.3.2-release-baseline.md), [historical v3.3.2 workstream evidence](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/v3.3.2-content-editor-performance-tracker.md).

### Design, content and public features

- Design system, semantic tokens and ownership: [MUI and Tailwind boundary](docs/design/mui-tailwind-boundary.md), [application icons](docs/design/icon-system.md), [social brand icons](docs/design/social-brand-icons.md), [E-Service design and reachability contract](docs/design/eservice-theme-alignment.md).
- Administration: [menu management](docs/admin/admin-menu-management.md), [server pagination](docs/operations/admin-server-pagination.md), [public pagination](docs/operations/public-pagination.md).
- Content: [Public documents](docs/features/public-documents.md), [privacy and consent](docs/features/public-cookie-consent.md), [legal notices editorial policy](docs/features/public-legal-notices-editorial.md), [site view tracking](docs/features/site-view-tracking.md).
- News import: [protected operational configuration and discovery](docs/operations/facebook-import-automation.md), [Worker publication contract](docs/operations/facebook-news-automation.md), [separate local historical batch import tooling](docs/operations/facebook-page-import.md). Approval of one path does not authorize another.
- Performance: [performance governance and analytics](docs/performance/performance-governance-and-analytics.md), [RUM SLO](docs/performance/rum-slo.md), [public media performance](docs/performance/public-media-performance.md), [bounded image delivery rollout](docs/performance/image-delivery-rollout-2026-09-27.md), [public shell and Footer CLS](docs/performance/public-shell-footer-cls-stability.md).

### Operations, security and release verification

- [Environment variables](docs/development/environment-variables.md), [environment retirement evidence](docs/operations/environment-retirement-verification-2026-09-11.md), [Apps Script deployment checklist](docs/deployment/apps-script-deployment-checklist.md).
- [Public SSR verification](docs/operations/public-ssr-cutover.md), [emergency public failover runbook](docs/operations/cloudflare-web-failover-emergency.md), [production readiness checklist](docs/production-readiness-checklist.md), [production smoke checklist](docs/production-smoke-checklist.md), [smoke report template](docs/production-smoke-test-report-template.md).
- [Deployment-driven field QA](docs/operations/phase-a-field-qa-foundation.md), [operational visibility](docs/operations/phase-b-operational-visibility.md), [deep field verification](docs/operations/phase-c-deep-field-verification.md). Legacy phase filenames preserve existing automation and evidence references.
- [Production observability](docs/operations/p6a-production-observability.md), [security enforcement](docs/operations/p6b-security-enforcement.md), [recovery and reliability](docs/operations/p6c-recovery-reliability.md), [D1 recovery drill](docs/operations/d1-recovery-drill.md), [admin backup](docs/operations/admin-backup.md).
- [CMS session lifecycle](docs/cms-auth-session-lifecycle.md), [security hardening](docs/operations/security-hardening.md), [request correlation](docs/operations/request-correlation.md), [security audit sandbox](docs/security/audit-sandbox.md), [automated audit preflight](docs/security/automated-audit-preflight.md).

### Development and maintenance

- [Commit convention](docs/development/commit-convention.md), [Git hooks](docs/development/git-hooks.md), [UI testing policy](docs/development/ui-testing-policy.md), [Vite Checker](docs/development/vite-checker.md).
- [Dependency governance](docs/maintenance/dependencies.md), [warning cleanup workflow](docs/development/dependency-update-and-warning-cleanup.md), [warning inventory](docs/development/current-warning-inventory.md). [Dependency status](docs/maintenance/dependency-current-status.md) is generated evidence, not a manually maintained tracker or live registry report.
- Provider and component-local instructions stay with their owners: [Apps Script](apps-script/README.md), [Worker](cloudflare/public-api/README.md), [local seed](cloudflare/public-api/seed/README.md), [image Worker](cloudflare/image-production/README.md). Agent guidance remains in [AGENTS.md](AGENTS.md) and [.github/copilot-instructions.md](.github/copilot-instructions.md).

## Historical Documentation

Historical narratives are indexed by subject rather than implementation phase:

- [Migration and architecture](docs/archive/migration-and-architecture-history.md): original M-series evidence and closed architecture decisions.
- [Development and release](docs/archive/development-and-release-history.md): toolchain and release checkpoints.
- [Reliability and QA](docs/archive/reliability-and-qa-history.md): closed operational and failover evidence.
- [Product and UX](docs/archive/closed-product-workstreams.md): completed design, editorial and product work with residual acceptance limitations.
- [Agent skills and security](docs/archive/agent-and-security-history.md): agent and security checkpoints.

The archive indexes preserve immutable commit links. M-series, P-series, migration, preview, replacement, cutover, stabilization, dated audit and pre-activation implementation records may also remain at their original paths where a checked-in test, gate, runbook, or tool still references them. Examples include the M19/M20 readiness records and runbook, post-P5H snapshot, and [dated reconciliation audit manifest](docs/workstreams/documentation-reconciliation-audit-manifest.md). These are compatibility evidence or enduring contracts, not competing trackers. Do not relocate them without a separately reviewed consumer migration.

When historical text conflicts with present runtime ownership, project/reliability status, product identity, toolchain, security policy, environment state or release governance, the authoritative technical documents and GitHub Issues above take precedence. Dated measurements and acceptance evidence do not certify a new runtime or release. The full Git history is intentionally preserved.

---

Copyright © 2026 Roi Et College of Agriculture and Technology. All Rights Reserved.
