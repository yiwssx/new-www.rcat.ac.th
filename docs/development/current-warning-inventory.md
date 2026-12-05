# Current Warning Inventory

Last repository evidence reconciliation: 2026-12-05 (Asia/Bangkok); operator-attested environment evidence retains its original date.

Current baseline: `main` at `40a48e1f92d3b975b55d594f6b77c92fcd77e60d`; exact main CI 47483961160 passed all 11 jobs. See `docs/architecture/current-project-state.md` for later operational maintenance.

This file is the current warning/status inventory. The dated 2026-07-19 warning-cleanup files remain historical evidence and must not be used as the current Node, Wrangler, dependency, or CI contract.

## Current Contract

| Category               | Current status                                                                                                                      | Source of truth / action                                                                                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Toolchain              | Node `26.x`; `.node-version` tracks Node major `26`; pnpm `12.x`                                                                    | Keep `package.json`, `.node-version`, CI, and current development docs aligned.                                                            |
| Repository CI          | Latest reconciled `main` CI is green; there is no known current warning blocker represented by this inventory                       | Treat failing future CI as a new incident rather than reviving the 2026-07-19 local-warning state.                                         |
| Dependencies           | Governed by the generated dependency-status snapshot, Renovate policy, freshness checks, and security audits                        | Use `docs/maintenance/dependency-current-status.md` and `docs/maintenance/dependencies.md`; do not duplicate version status manually here. |
| Worker config          | Tracked `cloudflare/public-api/wrangler.toml` uses safe placeholders and the canonical production-in-place resource contract        | Keep the real production D1 UUID out of Git; production identity is verified by protected release tooling.                                 |
| Production environment | Local development plus one canonical remote production role; no persistent Cloudflare Preview tier                                  | Physical Public API Worker/D1 name `rcat-public-api-preview` is historical naming only and remains the current production resource.        |
| Image delivery         | Production image delivery uses `rcat-image-production.rcat-digital.workers.dev` for the enabled public image intents                | Keep `.env.production`, image-delivery tests, and the image Worker health contract aligned.                                                |
| CMS authentication     | CMS Session/RBAC/MFA/CSRF/step-up boundary active; legacy-only auth environment values retired                                      | Operator-verified on 2026-09-11; see `docs/operations/environment-retirement-verification-2026-09-11.md`.                                  |
| Complaint proxy        | Production Vercel uses server-only `COMPLAINT_API_URI`; retired `VITE_COMPLAINT_API_URI` is absent from the live Vercel environment | Server source may retain compatibility parsing, but the retired variable is not current Production configuration.                          |
| Reliability roadmap    | Phase 0, Phase A, Phase B/B1-B3, and Phase C complete; no active Reliability Roadmap v2 phase                                       | Use `docs/architecture/current-project-state.md` and `docs/architecture/reliability-roadmap-v2.md`.                                        |

## Historical Warning Records

The following documents preserve earlier warning/toolchain checkpoints and are intentionally not rewritten as current state:

- [https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/development/warning-cleanup-baseline.md](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/development/warning-cleanup-baseline.md)
- [https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/development/warning-cleanup-final-report.md](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/development/warning-cleanup-final-report.md)

Statements there about Node 22, a user-owned Wrangler edit, or warning counts describe their dated checkpoints only.

## Maintenance Rule

Do not add a warning to this inventory merely because a dependency has a newer version. Dependency age and upgrade eligibility are governed by the repository dependency policy. Add an item here only when it is an actionable current repository/toolchain/runtime warning or an explicitly accepted current limitation.
