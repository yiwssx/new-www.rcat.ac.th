# Facebook batch thumbnail preparation

Status: **HISTORICAL IMPORT COMPLETE; PREVIEW HARDENING MERGED; AUTHENTICATED MEDIA-ONLY PILOT UNVERIFIED**

Updated: 2026-12-05 (repository evidence reconciliation)

## Scope and constraints

- Prepare media for a confirmed historical Facebook Embed import before any content import.
- Use the existing authenticated CMS media API, Apps Script bridge and D1 metadata persistence.
- Do not create, modify or publish content as part of the thumbnail preparation tool.
- Keep original Facebook permalink, chronological publish time, authorized category and Admin owner for the separate content import.
- Write original, factual Thai website headlines, summaries, SEO titles, SEO descriptions and relevant topic tags per post. Keep the Facebook Embed body and established CMS template; do not invent missing facts.
- Skip newsletter posts and existing published content. Never import a row without a verified persisted cover.
- Preserve production authorization, backup, duplicate preflight and release gates; no new secrets or direct Drive mutation.

## Checkpoints

- [x] Identify existing thumbnail API and legacy backfill limitations.
- [x] Implement a bounded, media-only batch tool with manifest validation, partial results and retry of unresolved rows.
- [x] Merge batch tool PR #830 through the repository workflow.
- [x] Run production media preparation; identify invalid placeholder/icon and black-frame results.
- [x] Prepare and verify all 129 approved covers; recover the 18 rejected covers from real source photos, video posters or video frames through the authenticated media upload UI.
- [x] Reconcile the historical source queue, exclude 6 newsletters and 8 existing items, author distinct Thai metadata and tags, and validate completeness and duplicates before SQL preflight.
- [x] Recheck D1 duplicates, retain a pre-write recovery point, import approved content in one governed operation and verify the published result.
- [x] Review and merge preview-hardening PR #832 after required CI.
- [ ] Verify the hardened preview path with a small authenticated media-only pilot after approved deployment.

## Completed historical import

The 11 November–2 December 2026 queue contained 143 source posts. The final approved import of 129 records comprises 127 news items and 2 announcements. Categories were reconciled using source evidence with the user's authorization. All 129 covers passed visual and persistence checks before the write. The 18 replacements were 11 original photos, 3 original video posters and 4 actual video frames; there were no icon or black-frame covers in the final mapping.

One authorized atomic D1 operation inserted 128 rows and published 1 existing draft. Exact readback verified the 129 published records, their media references, dates, metadata, 129 revisions and 129 audit entries. The active content count rose from 2,872 to 3,000; the published count rose from 2,869 to 2,998. Two unrelated drafts remained untouched. Public news and announcement listings, two new announcement cards and sampled article details were confirmed. The import is complete; do not replay the batch.

## Historical checkpoint reconciliation

- Batch tool PR [#830](https://github.com/yiwssx/new-www.rcat.ac.th/pull/830) merged as `138b923eb435b16045229c878bc50e8e7d3862e4`. [CI #5173](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46852173296) passed the applicable quality gates after correcting formatting and disclosure overlap; the Vercel production deployment was READY and aliased to the public domain.
- The earlier [#831 checkpoint](https://github.com/yiwssx/new-www.rcat.ac.th/pull/831) recovered all 143 source IDs and timestamps (11 November 06:13 through 2 December 15:33 ICT, displayed minute precision) with expiring preview URLs. Exact D1 ID matching identified eight existing records; six newsletters were excluded from the 135 other candidates. The earlier unauthenticated pilot blocker and partial editorial draft were superseded by the completed authenticated preparation and import above.
- The original source inventory and provisional 43-post editorial draft remain external evidence; the final approved 129-row mapping and verified readback supersede them. No import replay or stale provisional draft should be used.

## Preview hardening

Final source acceptance: #832 merged on 2026-12-03 at `d1cc70f78dc3d42a3494891266a78852b3d66169`. Exact-head CI 47015191838 and main CI 47016301320 passed. Production Verification 47017126666 passed the actual read-only browser field QA; other operation jobs were skipped. This evidence is not an authenticated media-only pilot, which remains unverified. The earlier PR preparation details below are historical.

Batch tool PR [#830](https://github.com/yiwssx/new-www.rcat.ac.th/pull/830) was merged. The live media retry exposed a separate preview quality defect: icon MIME/dimensions and source-only media identity could allow invalid cached covers.

PR [#832](https://github.com/yiwssx/new-www.rcat.ac.th/pull/832), branch `fix/facebook-preview-image-quality`, rejects non-raster/undersized previews, attempts bounded fallback candidates, and uses verified content-informed media identity. Local regression suite passed 11/11; [CI at the code head](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/46881689075) passed all 11 jobs before this documentation update. The previous exact-head CI #5179 also passed. PR #831's historical documentation has been reconciled into this tracker; use #832 as the single remaining Facebook preview-hardening PR. Update it to the current `main`, verify the resulting exact-head CI and review before merging, and retain the separate authorized deployment and production media-only pilot gates. This fix was not deployed for the completed import; the manually recovered covers used the existing CMS media workflow.

Keep detailed source mappings, import payloads and recovery evidence outside the repository. Do not delete unused rejected media as part of this workstream. A valid-size raster still requires source-subject visual verification.
