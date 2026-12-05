# Deployment History Taxonomy

Updated: 2026-09-28.

GitHub deployment history is reserved for real production runtime mutations. The protected GitHub Environment named `production` remains the credential and approval boundary, but verification-only jobs declare `deployment: false` so they do not create generic pseudo-deployment records.

External deployments use service-specific history names:

- Vercel frontend: `production` records emitted by the Vercel Git integration from `main`.
- Google Apps Script media bridge: `apps-script-production`, emitted only when the release or rollback workflow mutates the existing Web App deployment.
- Cloudflare Worker runtime: `cloudflare-production`, emitted only when the release or rollback workflow mutates the production Worker.

Preflight, observability, security diagnostics, D1 recovery readiness, data-integrity checks, authenticated field verification, link audits, and metadata maintenance may use protected production secrets but must not publish deployment records.

`Maintenance & Recovery` operation `history-cleanup` deletes failure/error records only after 30 days (measured from record creation) and legacy generic `production` GitHub Actions pseudo-deployments created before 2026-09-13T06:52:00Z. Recent failed/error records are retained except where independently classified as legacy pseudo-deployments. Queued/pending/in-progress records aged at least six hours are reconciled to inactive; they are not deleted merely for being stale. Successful Vercel and service-specific deployment history is preserved. Manual dispatch supports dry-run. See `.github/scripts/cleanup-deployment-history.mjs` for the exact classification. It operates only on GitHub Deployment records and does not delete GitHub Actions workflow-run history.
