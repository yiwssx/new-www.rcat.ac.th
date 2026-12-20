# Dependency-aware CI V2 — Master Tracker #873

Status: **ACTIVE**

This is the repository-side checkpoint for [the single GitHub Master Tracker #873](https://github.com/yiwssx/new-www.rcat.ac.th/issues/873), not a separate workstream.

## Scope and authority

- Baseline: #739, #757, #782, #869; main `4d492e077498f3b76074eaceb0dfb052ea63c1d2`.
- Implementation and task PRs authorized; merge and production deployment require explicit owner approval.
- Preserve the required `quality` check, preflight, security and governance lanes, production workflows, and fail-closed rules. No new CI framework.

## Ordered acceptance

- P0 — implementation in `ci/dependency-aware-v2-p0`, PR #874; full CI 11/11 succeeded on `a3cb98e2e95ccd80fcc6b3c41f4fe8e367ac8c12` ([run 50566587774](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50566587774)); merge and actual scoped main acceptance pending. Permit direct root-level unit `.test.*` and functional `.spec.*` paths only when accompanied by an already allowlisted source. Test-only, helper, integration, production, Worker, unclassified, destructive, and nonregular changes retain existing fallback. Reuse logic and PR full-source E2E execution unchanged.
- P1 — implemented shadow-only extension of existing import audit/ownership for frontend, backend, tests, literal mock imports, reverse transitive reachability, changed-test union and reviewed #869 route/API anchors. Single observer per CI run; no changes to executable selection. Actual source-PR shadow evidence and canary false-negative validation pending.
- P2 — implemented integration candidate inventory and timing telemetry for Unit, Integration, E2E, shadow overhead and critical coverage; skipped jobs do not enter timing totals. All existing auth/router, MFA D1 and lifecycle D1 integration tests remain required whenever their lane runs. No unproven selection or threshold change; actual comparable timings and acceptance pending.
- Close only after required Actions and post-merge actual source-plus-regression evidence; do not close on replay alone.

## Evidence checkpoint

- [PR #869 Actions](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50429698964): affected 5/8 lanes, full unit 3,054 passed (159.61s), full functional 192 passed (~5m).
- [Main #869 Actions](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50431268439): full 8/8, reason `non-allowlisted-main-push-file`.
- Live GitHub API snapshots replayed locally with the unchanged reuse verifier: PR head `2ab2059562341f6f3dfa6f70bd3860727e95ef03`, synthetic merge `077223fb8bf4a52de62cae13e4db74a1897d3a39` and squash main share tree `afd4d09dad5b81918148788680cc94c13e2e4d1e`. Prior E2E job 155600097620 and quality job 155602226250 succeeded before merge. Replay: old 8/8 → scoped 5/8 → 4/8 with reuse; independent gate shape passes; API failure retains full Functional E2E. Not a new main execution.
- Focused isolated Vitest 5.0.3 / Node 26.15.1: 6 files, 133 tests passed. Repository Prettier 3.9.8 used. P0 full PR CI subsequently passed 11/11.

- P1/P2 real checkout historical path replay: 1,027 scanned modules, 89 opaque/unresolved, 27 reachable; candidate files 15/384 unit, 1/3 integration, 1/19 E2E, static test-like inventory only. Graph runtime locally ~0.9 s. No executable selection. Isolated Vitest regression tests: 14 files, 222 tests passed; pinned Prettier passed; full new PR CI pending.

Next: verify new PR #874 head and required jobs; capture run ID in #873. Request merge approval only for exact passing head. After owner-approved merge, verify real source-plus-regression main push and exact-tree reuse; observe comparable source PR shadow coverage before any production selector expansion. No deployment authorized.

## Post-merge acceptance checkpoint

- PR #874 exact approved head `b96e65b36995c69800c32701135223cb7095a40e` merged to main `da2f47c424cf5088931972a58d17328758bfc9d0`; identical tree. [Main run 50568589993](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50568589993) completed 11/11 successful; full CI expected for controller changes.
- Canary branch `ci/dependency-aware-v2-canary`: comment-only Worker source and direct functional regression test for missing D1 binding; no runtime behavior change. Verify PR affected lanes, full E2E, shadow telemetry, then request exact-head merge approval. Expected scoped main 7/8 lanes before reuse, 6/8 after verified exact-tree E2E reuse; fail closed otherwise. Actual evidence pending; no production deployment authorized.

## P0 operational acceptance and P1 validation

- P0 accepted: PR #875 merged as `a9f637c533fc3f62fac1a9384c0f14ae983329b1`, [actual main 50570556218](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50570556218) 9 successful + 2 verified skips, independent quality passed. Real main 6/8 lanes, identical-tree full PR E2E reused; 218 wall-seconds, not a controlled benchmark against #869. Vercel ignored all three non-runtime paths; no production deployment.
- P1 branch `ci/dependency-aware-v2-p1`: import graph now follows shared, helper and Worker script roots, raw source imports, and typed mocks; tracks filesystem readers as uncertain rather than claiming import completeness. Real checkout #869 replay: 1,079 scanned, 152 uncertain (96 filesystem consumers, 60 unresolved relative, 2 dynamic expression; overlapping categories), 18 unit candidates rather than 15. Counts use expanded roots/uncertainty criteria and are not a regression metric. #875 replay: 22 unit candidates rather than 20. A one-branch controller PR executes the #869 historical candidate unit cohort before the independent full suite, logging real cost and outcome; normal PR/main remain unchanged. Full same-checkout success does not prove zero false negatives. Existing critical coverage and all integration/source E2E gates unchanged. No executable selection expansion until evidence supports a reviewed contract.
- Next: check the actual P1 controller PR candidate log/full CI on exact head; compare same-checkout outcomes and times, identify unresolved filesystem/asset dependencies and decide reviewed selection eligibility. P2 integration selection still held for security coverage; keep #873 active. No deployment authorized.

## P1 reviewed Unit admission

- #876 merged at `8dbb8a0141f3972d1d1840482adad47f7f4348a5`; [PR run 50571426472](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50571426472) and [main run 50572501318](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50572501318) each passed 11/11. Actual prior diagnostic 18 files/103 tests 8.31s vs independent full 389 files/3069 tests 101.79s; not evidence of equivalence. Vercel ignored 6 non-runtime paths.
- Branch `ci/dependency-aware-v2-unit-admission` introduces an explicit #869 content-detail source PR admission only: known source + optional named unit/E2E regression and safe docs, verified integrated tree and unchanged non-opaque source import signature. Actual Vitest file inventory with same integration exclusions, reverse affected/opaque consumer union, all graph-unmapped and non-frontend/admin/security-sensitive tests retained, explicit direct regression and critical public-read request test required. Invalid, mixed/unknown/destructive, unstable imports, missing/wrong runner inventory, or under 10% file reduction => full. Main, all source E2E, integration and independent critical security coverage remain unchanged. Uncertainty now also includes execution/resolution and relative URL consumers. Prior main inventory replay: 322/389 retained, 67 omitted (not a timing measurement), 185 uncertain modules under expanded audit. No claim of global selection completeness.
- One bounded controller-PR canary compares this admission policy on unchanged source checkout using real Vitest inventory with the independent full suite; ordinary events do not duplicate work. Require actual successful candidate and full jobs before requesting merge. After merge verify actual Main; first eligible natural source PR is the live selection acceptance boundary. P2 integration selection remains held because all three integration files are required security/router contracts. No production deployment authorized.

- #877 initial [run 50573327102](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/50573327102) passed 11/11 (full 389 files / 3,078 tests, critical coverage 47, integration 20, E2E 193). Admission canary fell back: Unit job's depth-one checkout lacked `baseSha:path` (actual stderr); no selective execution or timing acceptance. Fix on same PR: Unit fetch depth 2, require checked-out SHA and exact first parent, compare worktree source with committed source, fail closed if history absent or imports changed. Real local shallow-checkout regression covers depth 1, depth 2, stale base/head, dirty source, changed imports. Rerun full PR and inspect actual admission canary before merge approval.
