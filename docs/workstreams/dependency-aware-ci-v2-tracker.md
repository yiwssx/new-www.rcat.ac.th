# Dependency-aware CI V2 — Master Tracker #873

Status: **ACTIVE**

This is the repository-side checkpoint for [the single GitHub Master Tracker #873](https://github.com/yiwssx/new-www.rcat.ac.th/issues/873), not a separate workstream.

## Scope and authority

- Baseline: #739, #757, #782, #869; main `4d492e077498f3b76074eaceb0dfb052ea63c1d2`.
- Implementation and task PRs authorized; merge and production deployment require explicit owner approval.
- Preserve the required `quality` check, preflight, security and governance lanes, production workflows, and fail-closed rules. No new CI framework.

## Ordered acceptance

- P0 — implementation in `ci/dependency-aware-v2-p0`; CI/owner review pending. Permit direct root-level unit `.test.*` and functional `.spec.*` paths only when accompanied by an already allowlisted source. Test-only, helper, integration, production, Worker, unclassified, destructive, and nonregular changes retain existing fallback. Reuse logic and PR full-source E2E execution unchanged.
- P1 — pending: extend existing import audit/ownership and Unit/E2E selectors with diagnostic dependency reachability, changed-test union, route/API and opaque dependency safeguards; shadow evidence before any expansion of executable selection.
- P2 — pending: integration selection evidence and retain performance/security regression gates; measure comparable job wall-clock, test count, runner minutes and false negatives.
- Close only after required Actions and post-merge actual source-plus-regression evidence; do not close on replay alone.

## Evidence checkpoint

- [PR #869 Actions](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50429698964): affected 5/8 lanes, full unit 3,054 passed (159.61s), full functional 192 passed (~5m).
- [Main #869 Actions](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50431268439): full 8/8, reason `non-allowlisted-main-push-file`.
- Live GitHub API snapshots replayed locally with the unchanged reuse verifier: PR head `2ab2059562341f6f3dfa6f70bd3860727e95ef03`, synthetic merge `077223fb8bf4a52de62cae13e4db74a1897d3a39` and squash main share tree `afd4d09dad5b81918148788680cc94c13e2e4d1e`. Prior E2E job 155600097620 and quality job 155602226250 succeeded before merge. Replay: old 8/8 → scoped 5/8 → 4/8 with reuse; independent gate shape passes; API failure retains full Functional E2E. Not a new main execution.
- Focused isolated Vitest 5.0.3 / Node 26.15.1: 6 files, 133 tests passed. Repository Prettier 3.9.8 used. Actual full PR CI pending.

Next: verify exact P0 PR head and all required jobs; update #873 with run ID and result. P1/P2 remain open; no merge/deployment.
