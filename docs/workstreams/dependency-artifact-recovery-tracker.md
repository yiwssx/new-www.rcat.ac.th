# December 2026 dependency artifact recovery

**Status:** ACTIVE — shared security remediation and PR quality verification pending

## Scope and constraints

- Recover the existing Renovate PRs #826 (commitlint), #827 (jest-dom), and #828 (jsdom), preserving
  isolated major-upgrade validation and all current required checks.
- Do not bypass release-age, audit, strict-peer, format, test, or production approval gates; no
  manual production operation is in scope.
- Keep the shared security remediation narrow and merge only after required current-head CI and review.

## Checkpoints

- COMPLETE: Renovate artifact regeneration succeeded after the common transitive release completed
  the required 72-hour age window. All three PRs passed Dependency Preflight.
- BLOCKED: the Dependencies lane identified an inherited high-severity advisory
  GHSA-37g9-w4hg-h9qr in the locked WebSocket dependency. The fixed stable version is age-eligible.
  The affected runtime and tooling paths share the same existing locked version.
- COMPLETE (local): branch `fix/deps-ws-security` from main `0f4be9f756ff103d2ce4b41c3742234bf9614d23`
  regenerates the lockfile with pnpm 10.34.9 and a vulnerable-range-only override to 8.23.1.
  Frozen strict-peer lockfile validation, full high-severity audit, and production
  moderate-severity audit all returned exit 0; both audits reported no known vulnerabilities.
- WAITING: full required CI and review for the security remediation branch.
- WAITING: after the security remediation's CI and review pass, merge it to main if authorized and
  rebase the three existing PRs against the remediated base. Verify complete required checks on their
  new heads; retain the jsdom-specific regression coverage.

## Evidence

- #826: `9ba14b093049cf31a01c17b6c3d5221076750da8`, Actions run 46825873590.
- #827: `ae35aa438aafbcb2a5dbcfe192b1a6de47772406`, Actions run 46825908204.
- #828: `6d86ddd4ae53ed85d5a51140b13a623d8961c118`, Actions run 46825936143.

## Next action

Check the security remediation PR's exact head and complete required CI; merge and rebase the
three original PRs only after the applicable approval gates. Do not rerun the old failing heads.
