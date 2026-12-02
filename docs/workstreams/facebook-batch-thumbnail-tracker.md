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
- [ ] Required repository CI and review.
- [ ] Approved deployment and live media-only test using a verified public post; verify that cover matches its original post.
- [ ] Prepare all approved covers and retain the complete verified mapping before any content write.
- [ ] Reconcile the full approved source queue and author distinct, content-specific Thai metadata and tags; validate completeness and duplicates before SQL preflight.
- [ ] Recheck D1 duplicates, back up production, import approved content in one governed operation and verify the published result.

## Current checkpoint

Branch: `feat/facebook-thumbnail-batch`.

PR: [#830](https://github.com/yiwssx/new-www.rcat.ac.th/pull/830) (open; corrected initial CI failures, awaiting new CI).

Initial CI #5172: Build, Unit Tests and Integration Tests succeeded. Static Quality failed because the lockfile resolves Prettier 3.10.1 (not the declared lower bound 3.9.8); Functional E2E failed on overlapping controls under collapsed native details at all four viewport sizes. The fix uses explicit React conditional mounting with an accessible disclosure button and adds a mobile regression test. All touched supported files were formatted and checked with lockfile-resolved Prettier 3.10.1. An isolated Node smoke using the shared permalink validator and mocked media API passed 129-row validation, concurrency, authentication stop and retry. Full repository Vitest, lint, build and governance checks require PR CI. No production content or media changes were performed by this implementation. The historical queue and import payload must be retained separately from this repository; source recovery is partial and must be reconciled with the previously approved numbered queue before any import. The batch tool does not establish that Facebook will return a usable preview for every URL.

Next: verify the corrected PR head and required CI, then follow protected deployment gates and run a small authenticated production media-only pilot before the full set. Reconcile source records and editorial metadata while waiting. Do not proceed on partial images or unverified source metadata.
