# Documentation current-state reconciliation

Status: **ACTIVE** — PR #853 consolidated documentation and Agent Skills refresh; remaining semantic review and exact-head CI pending.

## Scope

- Inventory at main `40a48e1f92d3b975b55d594f6b77c92fcd77e60d`: 423 Markdown files, including 171 under `docs/`, 11 other project-owned Markdown files, and 241 agent-skill Markdown files (including vendored references). Preserve historical evidence and upstream skill material; inspect repository-specific guidance for contradictions.
- Source of truth: actual manifests, workflow definitions, implementation, exact-head GitHub evidence and current canonical runtime documents. No runtime, dependency, migration, production or DNS changes.

## Checkpoints

- Inventory complete; targeted old-toolchain and superseded project-state references searched. Core documentation, active failover/CPU trackers, historical warning headers, and current checklist/feature links reconciled in PR #853. Node 24 audit sandbox remains intentionally separate from the application runtime.
- Corrected canonical runtime-ownership links in 39 dated historical documents; preserved their original checkpoint evidence. Reconciled M20 closure and historical Admin UX headings without reopening closed work.
- Reconciled additional closed source/incident trackers using exact PR and CI evidence: #826–828 dependency recovery, #549/550 agent alignment, #786 AnyFlip owner acceptance, and #832 Facebook source merge. The authenticated Facebook media-only pilot remains unverified. Four RCAT-specific agent skills reviewed for stale toolchain/status wording; no conflicting references identified. Added historical handoff notes to the older O2O runbooks.
- Reconciled #739 CI optimization closure, #574/#576/#580 Organization V2–V2.2 closures, #550 final source acceptance and additional historical M20/M21/post-P5H links. Retained unresolved field checks and later-scope ownership rather than treating all UAT as passed.
- Reviewed the remaining tracker group for stale closure claims (including CodeQL S10, Admin content/settings UX, homepage social links/leadership, organization content/order/409, security skill integration, microcopy and v3.3.1/v3.3.2). Reconciled #796 production acceptance and #691 final merged/read-only browser evidence; subjective post-scroll visual acceptance is not inferred. Prior exact head `d0b24b7c3b0b60c2205e79f9fdc6d69cf76928c2` passed CI 47494260689, CodeQL 47494257488 and offline failover 47494260741; new head requires its own checks.
- Generated dependency snapshot: PR #852 changed package and lockfile after the snapshot generated in #851. Regenerate using the governed snapshot repair procedure if freshness checks confirm mismatch; do not hand-edit matrix or hashes.
- Remaining: exhaustive content review of project-owned documents and repository-specific skills, then exact-head format, consistency, dependency-doc audit, CI and any required review. The connector has a per-call request limit and this session cannot clone the repository or run repository-pinned Prettier locally. No merge until the required gates are green.
- Production boundary: documentation-only scope; root Markdown may trigger the conservative Vercel build classifier after merge. Do not force deployment or replay failover activation.

## Consolidated audit checkpoint

- Owner requires one complete documentation reconciliation and one final merge; PR #853 is draft until every audit item is resolved. Do not enable auto-merge during the review.
- [File-level audit manifest](./documentation-reconciliation-audit-manifest.md) inventories the exact prior head and records preliminary dispositions, not a claim of final review. Resolve every OPEN or BLOCKED row before release.
- Previous exact head `c7d38633413316bf2b495486cc082ee1111063b5`: CI 47495075219, CodeQL 47495072597 and offline failover 47495075182 passed. New documentation changes require fresh final-head checks.
- Reconciled the historical post-P5H status, M20 canonical link, P5E merged source evidence and September contract reconciliation. The current home freshness class is 60 seconds in `src/config/publicCachePolicy.ts`; historical numeric values are retained in their dated context.

- Verified 158 vendored Markdown blobs against registered upstream pins and the MUI pin; two TanStack entry files differ only by documented cross-skill links. The MUI provenance record matches current manifest MUI ^9.4.0 / Tailwind ^4.3.3. The 75 pre-Wave-A Vercel skill files are not yet closed: 74 match local import `a172b6cda46110acc20de7adf3850f7c85881d52`, the aggregate AGENTS file was later updated in `188b42629560d87c8098a8a9d894903f0b599e35`, and exact upstream pin remains unverified. Keep the existing selective RCAT usage policy and do not invent a pin.

## Additional source reconciliation

- Fixed Social Brand Icons, Vite checker activation, CMS request-correlation maintainability wording, P5H historical closure, and cookie-consent storage/withdrawal documentation in five commits ending at `06c2b50a9561929f56b95d80568ee9bc32683346`. Recorded file-level dispositions and remaining partial checks in the audit manifest. Commit convention and Git hooks were checked against their actual hook files and manifest scripts.
- Confirmed the generated snapshot is stale: the manifest column for `@hookform/resolvers` and `vite-plugin-checker` disagrees with current package.json. Use the governed generator; no manual report or hash edits.
- Previous exact-head CI 47496077394 and offline failover 47496077385 passed; the new head requires fresh checks. The remote Markdown edits preserve the existing formatting style, but pinned Prettier was not executable locally; exact-head format validation remains pending.

- Reconciled Vercel SSR cache contracts in current runtime ownership, deployment guide, and SSR cutover runbook against `src/vercelSsr.ts`: home 60 seconds, other stable index/list 600 seconds plus 3600-second stale-while-revalidate, dynamic content/organization detail including 404 no-store, other SSR 404 bounded negative caching. P6B text now distinguishes the healthy Vercel primary and automatic public-read fallback from the original WAF scope. Four source-reconciliation commits end at `809b0247ce05497489174b4c0e4f2fbd35162b5d`.
- Classified the superseded migration ledger and dated operator environment-retirement verification as historical. Checked P6A/D1 readiness workflow contracts; remaining source checks stay open. No live provider or runtime changes. Pinned formatter and final-head CI remain unverified.

## Next action

Continue review in bounded batches from the inventory, correct verified drift without rewriting dated evidence, and inspect the current head and required checks of PR #853. Use the existing generated snapshot workflow rather than changing report hashes by hand.

## Consolidated refresh checkpoint — 2026-12-05

- Consolidated 68 superseded/closed records into five topic archives, with immutable originals and 30 retained historical or live-contract candidates. Full repository text-reference inventory found zero non-Markdown consumers of retired paths and no new broken relative Markdown links. Preserved code, tests, config, deployment workflows and package/lockfile inputs.
- Verified all existing upstream skill groups at exact current candidate commits; refreshed the vendored files and registry, preserved two TanStack relative-link adaptations, and kept Vercel vendored formatting outside project Prettier transformations. Updated four RCAT-owned skills. Security-audit and frontend-accessibility pins remain current; MUI and OWASP scoped bytes unchanged. Generic guidance does not authorize runtime changes.
- Regenerated dependency snapshot using the canonical generator on Node 26/pnpm 12. Input hashes and dependency-doc audit PASS. This resolves the prior dispatch blocker without editing hashes manually.
- Current tree inventory is 363 Markdown files, including 121 project-owned files outside the skill tree. This is a structural reduction, not a claim of exhaustive semantic closure. See the updated manifest for residual current-doc checks. One consolidated change set; no further progress-only commits or provider mutations.
