# Cloudflare CLI read-only canary

Status: standalone canary passed on 2026-12-09; integrated CI candidate pending exact-head checks.

Cloudflare released cf 1.0 on 2026-12-08. Use it alongside Wrangler for resource discovery and diagnostics; keep existing Wrangler local development, build, production deploy, D1 backup/import and failover workflows unchanged.

- https://developers.cloudflare.com/cf/wrangler/
- https://developers.cloudflare.com/cf/agents/
- https://developers.cloudflare.com/d1/cli-commands/

## Acceptance

The existing CI Worker lane incorporates the credential-free canary and installs exactly cf 1.0.0 on a disposable GitHub runner, validates command discovery and the D1 list GET schema, and uses no Cloudflare credentials. The separate canary was removed to preserve the existing 15-workflow inventory. A successful run validates installation and command discovery, not live account authentication or deployment parity.

Live read-only API inspection on 2026-12-09 found the canonical production Worker and D1 under their retained physical name `rcat-public-api-preview` in the RCAT account. This was API evidence, not cf execution evidence.

After the canary passes, an operator may authenticate locally with an existing appropriately scoped read-only token and explicit RCAT account selection, then use `cf d1 list`. Verify exact protected production identity against the existing preflight. Do not log credentials, IDs, or database contents. Resource commands are remote by default; do not use D1 query for a local rehearsal.

## Boundaries

No `cf migrate`, `cf init`, `cf dev`, `cf build`, `cf deploy`, remote SQL mutations, new infrastructure, or DNS/domain/route changes. No production workflow or dependency changes. Do not touch the existing Vercel primary / Cloudflare standby arrangement. Migration is a separate decision after parity evidence. Keep Wrangler for bulk D1 import/export because cf lacks dedicated bulk import/export commands.

## Facebook incremental import (separate data operation)

Resume source inventory with an overlapping time window from 2 December 2026 ICT, including the last verified source checkpoint at 15:33 ICT. Use the existing Meta Graph API exporter and authenticated CMS media path, not Facebook HTML scraping. The historical 129-item batch is complete and must not be replayed.

Use the existing [Facebook Page Content Import](facebook-page-import.md) and batch tracker. Reconcile source identities across all statuses, exclude newsletters, validate original cover persistence and Thai metadata, check current D1 usage and recovery readiness, then perform only the reviewed bounded publication and exact readback. Do not use the existing facebook-apply reclassification job for new content. No source token, export or production report belongs in Git. An operator with authorized Meta access must obtain the incremental source inventory before publication can proceed.
