# Repository Agent Skills

This directory vendors repository-scoped Agent Skills used by `new-www.rcat.ac.th`.
Repository policy in the root `AGENTS.md` remains authoritative when generic
upstream guidance conflicts with project-specific architecture, security,
release, or production constraints.

## Wave A primary skills

| Skill                                   | Upstream                          | Pinned source                              |
| --------------------------------------- | --------------------------------- | ------------------------------------------ |
| `workers-best-practices`                | `cloudflare/skills`               | `47dfc2ce969bf62acf8bc231198ade4bb02712e0` |
| `router-query`                          | `TanStack/router`                 | `430068e494b44e5289d40523455f29e2fbd9bd6f` |
| `codebase-design`                       | `mattpocock/skills`               | `4536c43243015826ff5a107fa6379f3f2419ae6c` |
| `improve-codebase-architecture`         | `mattpocock/skills`               | `4536c43243015826ff5a107fa6379f3f2419ae6c` |
| `vite`                                  | `antfu/skills`                    | `891e3274dce6202665d6ad8bf5c5e629c102f31f` |
| `vitest`                                | `antfu/skills`                    | `891e3274dce6202665d6ad8bf5c5e629c102f31f` |
| `security-guidance`                     | `OWASP/secure-agent-playbook`     | `65d4efd2cd0b081d52101e9708792b944e4ddebb` |
| `security-audit`                        | `cloudflare/security-audit-skill` | `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8` |
| `frontend-accessibility-best-practices` | `sergiodxa/agent-skills`          | `40e21b46189d5c7de6610b68a25280af863f8775` |

## Pre-Wave-A retained skills

- `material-ui-tailwind`: official `mui/material-ui` skill at `eb5ec306519d879f57f56d2ee104a8ec395fc1b5`; see [UPSTREAM.md](./material-ui-tailwind/UPSTREAM.md) for the pinned source and local formatting boundary. RCAT design-system and cascade policy takes precedence.
- `vercel-react-best-practices`: exact upstream `vercel-labs/agent-skills@5a37a6329fbad3666c3207392a6a7c0110e92efb` from `skills/react-best-practices`. This refresh re-establishes exact upstream provenance. Apply selectively to React/Vite; Next.js-specific instructions are not RCAT runtime policy.

## Cloudflare security audit operation

The `security-audit` skill is vendored byte-for-byte from the pinned upstream `skills/security-audit/` directory, including companion guidance, the JSON report schema, coverage/findings validators, and their self-tests. The upstream MIT `LICENSE` is copied into the skill directory.

**Mode selection:** `security-guidance` applies OWASP ASVS during security-sensitive implementation. `security-audit` performs source-first, evidence-based review when requested. Ordinary code changes and PRs do **not** trigger a full six-phase audit. Use a bounded `quick` scoped pilot first for Admin auth/session/MFA, Worker RBAC/D1, and the Vercel↔Worker trust boundary. Record source commit and excluded paths; do not present scoped coverage as repository-wide assurance.

**Isolation:** Run the full audit only with independent sub-agents and an OS-enforced, no-external-network, resource-limited sandbox for executing target code. Without these controls, do not execute the target: retain the unresolved step as `needs_validation`. Do not scan the live website or Cloudflare/Vercel control planes. Keep unremediated vulnerability details out of public issues, PR descriptions, reports, workflow logs, and committed trackers; use `SECURITY.md` for private reporting.

**Workflow separation:** This skill is not installed as a GitHub Action and does not replace CodeQL, dependency scanning, OWASP guidance, CI quality checks, or existing production security verification. Remediation belongs in separate minimal PRs with regression tests and existing CI gates. Do not modify production systems or launch protected operations from this skill alone.

**Validator self-tests** (safe to run locally against the vendored code, without executing the application): `node --test .agents/skills/security-audit/validate-coverage-ledger.test.cjs .agents/skills/security-audit/validate-findings.test.cjs`.

## Wave B RCAT-owned skills

These skills are maintained in this repository rather than vendored from an
upstream project. They encode RCAT-specific execution and architecture
constraints while pointing to canonical repository files for mutable details.

| Skill                        | Ownership | Purpose                                                                                                     |
| ---------------------------- | --------- | ----------------------------------------------------------------------------------------------------------- |
| `rcat-workstream-governance` | RCAT      | Durable GitHub Issue/branch/PR/CI/merge and cross-session execution rules                                   |
| `rcat-cloudflare-d1`         | RCAT      | Worker/D1 ownership, migrations, protected production identity, release, rollback, and recovery             |
| `rcat-admin-ui`              | RCAT      | Admin MUI/Tailwind boundary, responsive UX, feedback, accessibility, states, and bundle governance          |
| `rcat-public-routing-ssr`    | RCAT      | Shared Public route registry, TanStack Router/Query, SSR/hydration, Vercel routing, SEO, sitemap, and slugs |

RCAT-owned skills should avoid copying fast-changing PR, deployment, or release
status. They should reference root `AGENTS.md`, current project-state documents,
current workflows, and implementation files instead.

## TanStack support skills

`router-query` declares Router prerequisites. The upstream `router-core` and
`react-router` skill trees are vendored alongside it at the same pinned
TanStack commit. Relative cross-skill links were adjusted only to match the
flat repository skill layout.

## OWASP reference data

The OWASP `security-guidance` skill references ASVS material outside its
upstream skill directory. The referenced `data/asvs` files are vendored under
`security-guidance/data/asvs` so the skill is self-contained in this
repository.

## Maintenance

- Update a vendored skill deliberately and record the new upstream commit here.
- Review RCAT-owned skills when their canonical architecture or governance contract changes.
- Do not float skill content automatically from an upstream default branch.
- Skill updates are repository-maintenance changes and must pass the normal PR
  and CI/governance process.
- Adding a skill does not authorize dependency, architecture, deployment, or
  production changes by itself.

## Compatibility and refresh checkpoint

Refreshed 2026-12-05 against exact upstream commits. The checked-in application uses Node 26 and pnpm 12; inspect installed dependency versions before adopting examples. The refreshed Vitest guidance is generated from a 5.1 beta, while RCAT uses the stable version in its lockfile. Generic guidance never authorizes framework migration, production operations, new infrastructure, or dependency changes. Cloudflare feedback requires separate explicit approval before sending any public issue. MUI and OWASP scoped content is unchanged at the newly verified revisions; security-audit and accessibility revisions remain current. Preserve RCAT-specific constraints and documented TanStack relative links.
