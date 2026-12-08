# December dependency and Vercel warning maintenance

Status: **ACTIVE**

## Scope and checkpoint (2026-12-08 ICT)

- Owner requested Loop Engineering after the PR/Vercel audit. Work is limited to dependency maintenance and warning reconciliation; preserve Cloudflare automatic public failover, DNS, protected routes, production approvals, CI/security policy and Fluid CPU controls.
- Base `d6d8150b7d5bbf16fb0f0c75a9a212e42bc66d22`; candidate branch `chore/consolidate-dependencies-855-857`; lockfile commit `7d40f2984711e37fe456a525eb97588e3a3edc6e`. Reconstructed each exact-head lockfile from its source patch and compared the complete text against the corresponding head; combined 33 non-overlapping edit groups without unrelated changes.
- Source PRs #855 (`035bc2645cd9913181513f24d4de1fb031e87552`, CI [47940619589](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47940619589)), #856 (`423176ee94291d8b9a84e13b8145551adecec529`, CI [47940650619](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47940650619)), #857 (`8fdc3f9eb5fb5bd61d98ab65c50654736ce86eb8`, CI [47940684830](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/47940684830)): 11/11 jobs successful each, stability check successful. Source CI is not combined-head acceptance.
- Latest production build at `dpl_A8coLwwP726M7443oh5YT67VjLHz` READY for #854, Node 26.x manifest overrides project 24.x. Available connector project-setting schema does not accept 26.x; do not downgrade or suppress warning. Verify provider support through supported settings before any separately authorized provider change.
- No automatic preview for Renovate branches is consistent with checked-in `vercel.json` allowlist. Preserve allowlist; evaluate one exact-head preview after CI, without automatic preview expansion or production deployment.
- pnpm reports TanStack Router/Table skills awaiting approval. Supply-chain checks passed; repository already vendors pinned TanStack support skills. Preserve `strictDepBuilds`, release age and allowBuilds; review provenance and whether optional approval is actually needed, never approve blindly.
- Vercel DNS readback: `www.rcat.ac.th` misconfigured from provider perspective, public IPs belong to Cloudflare proxy; apex `rcat.ac.th` not misconfigured. Current failover tracker explicitly retains gateway ownership. Preserve DNS and aliases; do not change them merely to clear dashboard warning. Natural failover/recovery not established by this audit.
- Production warning/error/fatal log query for recent 30m returned no matches; longer query rejected by retention. No live traffic generated or production setting/deployment changed.

## Next gates

1. Open one draft PR and capture its exact head. Require current CI/governance, security and dependency snapshot checks. If snapshot stale, use existing snapshot workflow, not handwritten hashes.
2. Inspect combined diff and CI jobs; correct root cause only if needed. Compare main before any integration, since Renovate can change heads independently.
3. Require scoped exact-head Preview evidence according to current repository policy; do not override preview allowlist or change protection. If blocked, record reason.
4. After acceptance and separate owner approval for production-impacting merge, squash once; retain source PRs until combined content is accepted, then reconcile superseded PRs without duplicates.
5. Verify exact production deployment, alias ownership and existing automatic production verification; preserve failover, avoid extra live probes. Track Node and optional skill warning disposition independently.

No production mutation, merge, source-PR closure, policy weakening, or extra live test traffic authorized by this checkpoint.
