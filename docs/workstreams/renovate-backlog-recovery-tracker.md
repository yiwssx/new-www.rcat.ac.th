# Renovate backlog recovery

Status: **ACTIVE**

Updated: 2026-12-01

Repository: `yiwssx/new-www.rcat.ac.th`. Task branch: `maintenance/renovate-backlog-recovery`.

## Scope and guardrails

Drain the post-pause dependency backlog through the existing Renovate policy and protected `main`.
Review exact-head diffs, required quality and CodeQL evidence, and current-main ancestry before each merge.
Preserve the concurrency/rate limits (3 open branches/PRs, 2 PRs per hour), major and zero-major manual review,
pnpm 10 policy, and production release safeguards. No direct deployment, DNS, D1 mutation, workflow dispatch,
retention deletion or gate weakening is authorized. Ordinary approved dependency merges may trigger the
existing Vercel build automatically; deployment READY is not equivalent to production field acceptance.

## Checkpoint 2026-12-01

- Initial main: `ce4fbd2f992931866a4f86f0cfd5319c775b46dd`. Four open PRs: #804, #805, #738 and draft #731.
- **MERGED:** #804 (@types/react 19.3.3), exact PR head `4109c5f17a87817b3b77f39e1654e24d8a1989af`;
  [CI 46478716855](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46478716855) 11/11,
  CodeQL and stability checks successful, no unresolved review threads. Squash merge:
  `03b690bd34c5463965395e457189cef037867875`.
- **POST-MERGE PENDING:** [main CI 46546420313](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46546420313)
  and [Push on main 46546417931](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46546417931)
  in progress. Automatic Vercel production deployment `dpl_9nLkhMjmPeefUdU7dwP5j7pnjGyo` reported READY
  on exact merge SHA; alias mapping and production field verification were not independently confirmed.
- **WAITING FOR REBASE:** #805 (eslint-plugin-react-refresh 0.5.8), head
  `db67a3e212ebe8ac9a219bb17952ea95d99a2ed6`, [CI 46478759236](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46478759236)
  11/11 and CodeQL passed against the initial main. Single lockfile patch reviewed. Now stale after #804 merge;
  Renovate rebase requested through Dashboard #12. Require new head/current-base CI, CodeQL and no unresolved reviews.
- **BLOCKED:** #738 (pnpm 10.34.9), head `b82561ea048cbac8cd7c1d8da3bc2d435f1c3e46`,
  [CI 46478795043](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46478795043):
  3,007/3,008 unit tests passed, one failed in `src/test/pnpmToolchainPolicy.test.mjs:56`.
  Two protected workflows intentionally use three explicit 10.34.5 pins; manifest drift is real.
  Root cause recorded in #738. Do not bypass or change the policy tests to conceal it. Requires a separately
  authorized resolution of #731 or an approved production-safe redesign and Preview evidence.
- **OUT OF SCOPE / HOLD:** #731 is draft and conflicting. Merge would automatically deploy the Image Worker
  and execute non-dry-run history cleanup. Requires separate explicit owner approval for both effects.
- **RENOVATE REQUESTED:** [Dashboard #12](https://github.com/yiwssx/new-www.rcat.ac.th/issues/12) initial backlog:
  17 rate-limited groups and one pending status check (commitlint). Requested one PostCSS 8.5.34 PR,
  #805 rebase and manual Renovate run; checkboxes recorded, but creation/rebase not yet observed.
  No forcing all remaining PRs or pending status checks; config migration is pending and separate.

## Exact next action

1. Re-read current main, open PR list, Dashboard #12 and new exact-head CI/CodeQL for #805. Check
   current main CI and deployment verification; do not duplicate any active jobs.
2. If #805 is current and green, merge through the protected gate. Let Renovate fill freed slots and
   process stable patches/minors in bounded batches. Keep major migrations and zero-major updates reviewed separately.
3. Review PostCSS and subsequent generated PRs; process commitlint only after its pending status checks resolve.
4. Keep #738 and #731 separate from routine merges until the explicit production decision.
5. Refresh this tracker at each checkpoint. Close only when the backlog has been resolved or explicitly deferred
   with reasons and all in-scope accepted merges have verification evidence.
