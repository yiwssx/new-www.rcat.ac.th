# Facebook batch thumbnail preparation

Status: **ACTIVE**

Updated: 2026-12-02

## Scope and constraints

- Prepare media for a confirmed historical Facebook Embed import before any content import.
- Use the existing authenticated CMS media API, Apps Script bridge and D1 metadata persistence.
- Do not create, modify or publish content as part of the thumbnail preparation tool.
- Keep original Facebook permalink, chronological publish time, confirmed category and Admin owner for the separate content import.
- Write original, factual Thai website headlines, summaries, SEO titles, SEO descriptions and relevant topic tags per post. Do not copy Facebook caption or hashtag lists. Keep the Facebook Embed body and established CMS template; do not invent missing facts or change approved classifications.
- Skip newsletter posts and existing content. Never import a row without a verified persisted cover.
- Preserve production authorization, backup, duplicate preflight and release gates; no new secrets or direct Drive mutation.

## Checkpoints

- [x] Identify existing thumbnail API and legacy backfill limitations.
- [x] Implement a bounded, media-only batch tool with manifest validation, partial results and retry of unresolved rows.
- [x] Required repository CI and review; PR #830 merged after green CI.
- [x] Authorized deployment: exact merged commit is READY and aliased to the public domain.
- [ ] Live authenticated media-only pilot using a verified public post; verify that cover matches its original post.
- [ ] Prepare all approved covers and retain the complete verified mapping before any content write.
- [ ] Reconcile the full approved source queue and author distinct, content-specific Thai metadata and tags; validate completeness and duplicates before SQL preflight.
- [ ] Recheck D1 duplicates, back up production, import approved content in one governed operation and verify the published result.

## Current checkpoint

Implementation PR: [#830](https://github.com/yiwssx/new-www.rcat.ac.th/pull/830), merged as `138b923eb435b16045229c878bc50e8e7d3862e4`.

- CI [#5173](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46852173296) passed Static Quality, Build, Unit Tests, Integration Tests, Functional E2E, and final quality gate. Initial formatting/overlap failures were corrected with the lockfile-resolved Prettier 3.10.1 and an accessible conditional disclosure.
- Vercel production deployment for the merged commit is READY and aliased to `www.rcat.ac.th`. No production content or media writes have occurred. Live CMS pilot is blocked by an unauthenticated operator session; obtain normal authorized sign-in, never bypass authentication.
- Retrieved the complete 143-source inventory through Meta Business Suite, without an access token: 11 November 06:13 through 2 December 15:33 (Asia/Bangkok, displayed minute precision). All 143 have a source post ID and observed thumbnail URL. The URLs are expiring previews, not persisted covers.
- Read-only D1 query matched all eight existing Facebook content records by exact post ID and confirmed the established `facebook-embed` template, canonical URL pattern, Admin owner and persisted cover metadata. Remaining candidate count: 135 before excluding six image newsletters; target 129. Do not infer previous confirmation numbers from chronological index.
- Source metadata checkpoint is retained separately as `rcat-facebook-mbs-source-complete-2026-12-02.json`. Seven source previews have been verified with real permalink and shared-post context. The remaining shared/image-only or mislabeled preview rows require recovery and newsletter/category reconciliation before import. Current Meta table caption counts: 46 available, 81 no own caption, 16 require recovering caption from preview. Meta post insights feed preview exposes real parent permalink and shared captions.

- Editorial draft for 43 non-duplicate posts with verified captions is retained separately as `rcat-facebook-seo-draft-43-2026-12-02.json`: original Thai headlines, summaries, SEO titles/descriptions, and three to six relevant tags per post. Categories and canonical URLs remain proposed until reconciliation; this is not an import-ready manifest.

Next: recover the remaining preview content and reconcile newsletter exclusion/category mapping, author original Thai editorial/SEO metadata, run an authorized media-only pilot, complete and verify all 129 persisted covers, then recheck D1 duplicates, back up the target and batch-import with production safeguards. Do not import partial results.
