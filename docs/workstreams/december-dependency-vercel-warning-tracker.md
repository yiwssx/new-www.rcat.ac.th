# December dependency and Vercel warning maintenance

Status: **ACTIVE**

## Scope and checkpoint (2026-12-08 ICT)

- Owner requested Loop Engineering after the PR/Vercel audit. Work is limited to dependency maintenance and warning reconciliation; preserve Cloudflare automatic public failover, DNS, protected routes, production approvals, CI/security policy and Fluid CPU controls.
- Base `d6d8150b7d5bbf16fb0f0c75a9a212e42bc66d22`; candidate branch `chore/consolidate-dependencies-855-857`; lockfile commit `7d40f2984711e37fe456a525eb97588e3a3edc6e`. Reconstructed each exact-head lockfile from its source patch and compared the complete text against the corresponding head; combined 33 non-overlapping edit groups without unrelated changes.
- Source PRs #855 (`035bc2645cd9913181513f24d4de1fb031e87552`, CI [47940619589](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47940619589)), #856 (`423176ee94291d8b9a84e13b8145551adecec529`, CI [47940650619](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47940650619)), #857 (`8fdc3f9eb5fb5bd61d98ab65c50654736ce86eb8`, CI [47940684830](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47940684830)): 11/11 jobs successful each, stability check successful. Source CI is not combined-head acceptance.
- Latest production build at `dpl_A8coLwwP726M7443oh5YT67VjLHz` READY for #854, Node 26.x manifest overrides project 24.x. Available connector project-setting schema does not accept 26.x; do not downgrade or suppress warning. Verify provider support through supported settings before any separately authorized provider change.
- No automatic preview for Renovate branches is consistent with checked-in `vercel.json` allowlist. Preserve allowlist; evaluate one exact-head preview after CI, without automatic preview expansion or production deployment.
- pnpm reports TanStack Router/Table skills awaiting approval. Supply-chain checks passed; repository already vendors pinned TanStack support skills. Preserve `strictDepBuilds`, release age and allowBuilds; review provenance and whether optional approval is actually needed, never approve blindly.
- **Owner restriction (2026-12-08):** Domain configuration for `rcat.ac.th` and `www.rcat.ac.th` in Vercel and Cloudflare is strictly out of scope. Do not inspect, change, remove, reassign, troubleshoot or automatically remediate domains, DNS, aliases, proxy settings or failover. Only a direct, separate owner instruction can reopen this scope.
- Production warning/error/fatal log query for recent 30m returned no matches; longer query rejected by retention. No live traffic generated or production setting/deployment changed.

## Round 2 checkpoint

- Draft [#858](https://github.com/yiwssx/new-www.rcat.ac.th/pull/858), original combined head `f2028b90c50ac1d3b45f51192889a7c828d7a936`: CI [47965377133](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47965377133) has eight successful jobs; Unit Tests and Functional E2E still running at observation; final quality gate not established. No review threads. All three source PRs remain open on the recorded SHAs.
- Build, Dependency Preflight, Dependencies and Governance logs confirm supply-chain policy PASS and zero known vulnerabilities from audit; the optional TanStack skill notices remain. Upstream pnpm documentation supports a narrowly scoped `permissions.<package>.skills: false` denial, not a blanket approval. Because RCAT vendors its own pinned skills, propose explicit denial for the two named packages while preserving `allowBuilds`, strict dependency build checks and release-age policy. Validate on the new exact head; do not assume notice removal before CI logs confirm it.
- Vercel's public Node 26 GA announcement confirms platform availability; project connector still only accepts up to 24.x. No provider mutation attempted. Resolve only through an authorized supported settings interface.

## Next gates

1. Open one draft PR and capture its exact head. Require current CI/governance, security and dependency snapshot checks. If snapshot stale, use existing snapshot workflow, not handwritten hashes.
2. Inspect combined diff and CI jobs; correct root cause only if needed. Compare main before any integration, since Renovate can change heads independently.
3. Require scoped exact-head Preview evidence according to current repository policy; do not override preview allowlist or change protection. If blocked, record reason.
4. After acceptance and separate owner approval for production-impacting merge, squash once; retain source PRs until combined content is accepted, then reconcile superseded PRs without duplicates.
5. Verify exact production deployment and existing automatic production verification; avoid extra live probes and all domain or routing operations. Track Node and optional skill warning disposition independently.

No production mutation, merge, source-PR closure, policy weakening, or extra live test traffic authorized by this checkpoint.
