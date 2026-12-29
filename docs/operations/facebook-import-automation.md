# Facebook Import operational configuration

The protected `Prepare / Facebook Import Secrets` workflow runs on reviewed `main` only. A post is selected at dispatch, not compiled into the Worker. It accepts **one** explicit numeric `post_id` and approved news `category` for `publish-one`; the official Page is fixed by reviewed configuration, never by a URL entered into the workflow.

## Deployment configuration (no credentials in Git)

Set these non-secret GitHub configuration variables in the authorized environments (or centrally with identical values for the two authorized environments):

- `FACEBOOK_IMPORT_SCOPE`: JSON object containing exactly `accessAud` (the dedicated exact-path Cloudflare Access application AUD), `pageId` (canonical official Page ID), `sourceAliases` (verified Page identity aliases, array), and `permalinkAliases` (verified permalink-only aliases, array). The same JSON must be copied unchanged into the production Worker plain-text binding `FACEBOOK_IMPORT_SCOPE` by an approved deployment/configuration operation. No fallback exists. Do not add a permalink-only ID to source identities.
- `FACEBOOK_IMPORT_ACCOUNT_ID`: reviewed Cloudflare account ID; initial provisioning requires equality to the existing protected Cloudflare account credential metadata.
- `FACEBOOK_IMPORT_WORKER_NAME`: reviewed production Worker name.
- `FACEBOOK_IMPORT_WORKER_ORIGIN`: exact HTTPS workers.dev origin for that named Worker.
- `FACEBOOK_IMPORT_ACCESS_ORIGIN`: exact HTTPS Access team origin.
- `FACEBOOK_IMPORT_PUBLIC_ORIGIN`: exact HTTPS public website origin for independent read-back.

Keep the existing dedicated Access client ID/secret, Graph Page token, automation bearer, media adapter secrets and token expiry in their current protected secret stores; never commit or log their values. `FACEBOOK_IMPORT_SCOPE` is a public configuration identity, not a credential. Provider settings must still confirm strict service-token authentication, the dedicated app path/AUD and exactly its single Service Auth token policy with no bypass. Native `ctx.access.aud` is authoritative only for that configured app. An independent bearer digest, expiry, rate limit, source verification and deduplication are still required to publish.

## Upgrade and acceptance

1. Obtain explicit authorization for the configuration migration; verify exact current Worker, D1 resource, Access policy, all existing bindings and secret names. Supply reviewed variables and scope binding while import remains disabled. Do not reprovision existing credentials or enable on missing configuration.
2. Run exact reviewed CI and protected Worker release. Read back the intended scope, all existing binding names, limits, schedules and disabled flag; confirm public routes are healthy.
3. Run `verify-disabled` with the original authorized expiry. It must pass both Access boundary probes and receive the exact disabled Worker response (unavailable scope is a different response and fails acceptance).
4. Only after separate activation approval, enable the existing import flag. For every post use a protected `publish-one` dispatch with reviewed main SHA, current authorized expiry, selected numeric post ID and category. It reads the original Graph post, proves public absence, makes a single publication attempt, verifies authoritative source/media and public detail, then validates duplicate refusal. A network/receipt ambiguity after the start marker is not retry authority; inspect the exact public record, revision and audit first.

There is no scheduled publication or automatic widening of Page/category access. Initial `preflight` and `provision-disabled` are one-time setup operations requiring the selected test post; existing populated credentials are deliberately not overwritten. The future post selection requires no code change or Worker release.

## Read-only incident diagnosis and new-post review

`graph-probe` uses only the protected Graph Page token, exact reviewed main and configured Page/site. It independently checks Page identity, the prior preflight fields and current caller fields for a reviewed post, reporting only fixed status and recognized numeric Meta codes. No provisioning, Access/bearer credential, Worker release, D1 write, publication or replay occurs. It can run while Import is enabled without changing the existing expiry. Discovery is bounded to ten recent Page posts and returns source-derived titles, date, identity, exact permalink and recognized media types for manual editorial review. Items with missing public/source proof, no original message, a newsletter indicator or an unsupported canonical permalink are excluded. An absent public slug is not proof of D1 deduplication or an instruction to publish. Review the source, newsletter status, category, and existing aliases (including drafts/deleted) independently before any separately authorized publication.

## Manual read-only discovery

After separate operator approval, select `discovery` for Page posts or `reels-probe` for Page Reels in the same protected workflow. Supply reviewed current main and the existing expiry input. Neither operation changes or extends expiry. Leave post ID, category and continuation empty for a first scan. These operations share no execution step with publishing, provisioning or token rotation.

1. A dedicated step verifies the configured account, protected database UUID and promoted resource name. Only the existing D1 read credential is used for the identity read and one fixed SELECT via the D1 query API (HTTP POST). The runner keeps a private temporary projection of IDs, slugs, canonical URLs and retired slugs. There is no artifact. Snapshot truncation, more than 10,000 rows, more than 8 MiB or missing zero-write proof stops processing.
2. The Graph step uses only the existing Page token. It checks `/me` and makes at most three list GETs of ten items with the configured Page and pinned Graph version. Every result needs a verified author, public visibility, publication, a matching original permalink, timestamp and source text. The review title is the first original non-empty line, limited to 160 characters. Explicit newsletters are excluded. Review every item manually for image-only newsletters and editorial suitability. No category is inferred.
3. Duplicate checks include previously seen identities in this scan and all lifecycle states in the snapshot. ID and slug suffixes cover the canonical Page and all source and permalink aliases, including redirects. Conservative canonical URL matches can exclude extra items. This snapshot cannot authorize a write or replace the Worker's final duplicate guard.
4. When `next` is present, copy only that value to `continuation` for the same operation. Graph cursors stay in memory. The next scan overlaps the boundary second and must find the matching Page-scoped identity fingerprint. A missing boundary, repeated cursor or stalled scan requires a fresh review. A changing feed can reorder items. No durable checkpoint, schedule or automatic retry is created.

The [Page video_reels edge](https://developers.facebook.com/docs/graph-api/reference/page/video_reels/) returns [Video](https://developers.facebook.com/docs/graph-api/reference/video/) objects. The probe checks `published`, public privacy, `from.id`, exact `/reel/{video-id}`, `description` and an HTTPS Facebook CDN `picture` URL. The URL check does not download or validate image bytes. Neither the signed URL nor the full description is logged. An ordinary video attachment alone cannot qualify. `REELS_UNSUPPORTED_OR_UNAVAILABLE` with a sanitized diagnostic indicates that the API contract could not be read. An empty or excluded result does not prove support for a particular Reel. Never fall back to scraping or the photo-only publication path.

## Future authorization and scheduling plan

This is a separate proposal. Keep both capabilities disabled until individually reviewed and approved.

1. Inventory the required Page read permissions, app review, Page ownership, service expiry, Access policy and revocation owners. Retain separate read and publish identities. Set up expiry alerts and a documented operator-only renewal or revocation ceremony. Never refresh a token automatically or extend the service window on a failed run.
2. Pilot read-only scheduling separately with a bounded interval, one concurrent run, a reviewed retention policy for checkpoints and a kill switch. Stop and alert on expired grants, source drift, missing public proof, rate limits or incomplete reads. Verify against manually reviewed samples before considering a publication queue.
3. Require an explicit per-item approval of source identity, text, media, category and publication time. Design a separate Reel media contract and test it before authorizing any Reel writes. Revalidate source, permissions, duplicates and expiry at execution time. Retain rate limits, idempotency, exact receipt, audit and read-back. Quarantine ambiguous attempts for manual reconciliation. Test cancellation, rollback and credential revocation before enabling scheduling.

## Existing Page-token replacement

After the operator replaces only the protected Production Graph Page token and `graph-probe` proves the identity and reviewed post, separately authorize `rotate-graph`. Supply exact reviewed current main, numeric post, active/latest Worker version UUID and script ETag. The protected runner verifies the new Page token and both source field contracts, confirms an enabled exact Worker baseline with five existing Import secrets, then sends a single-key Cloudflare secrets JSON Merge Patch (omitted keys remain untouched). The new active/latest version must preserve script ETag, all binding metadata, resource and runtime settings, both schedules and every existing secret name. Neither the service expiry nor its bearer, media or Access credentials are passed or changed. After the request-start marker, ambiguity or drift is a stop condition, not permission to retry or automatically roll back. Inspect the provider independently before any next action. No publication or Worker source release is part of rotation.

## Non-publishing bearer diagnostic

After the enabled route returns an unexpected publication response, stop without replay. The protected `diagnose` operation accepts exact reviewed main and the unchanged service expiry only. It verifies both Access boundaries, then submits exactly `{}` once with the existing bearer; the current Worker must return HTTP 422 / unsupported import scope before any Graph request, media upload or D1 write. It consumes one existing rate-limit check and does not read Graph or receive Graph/media/Cloudflare credentials. A different response is reported solely using a fixed allowlisted HTTP status and error category. The same bounded classification now applies to a future separately authorized non-201 publication response, without dumping response content or granting retry authority.

The existing Apps Script `media-upload-status` expects the original resumable upload session URL and exact total bytes, and may query Drive using a status-only PUT. The lost failed response does not provide that session URL; do not start a new upload to recover it. A D1/public absence receipt does not exclude an orphaned Drive upload. Any separate exact Drive custody inspection remains read-only; no cleanup is authorized by this workflow.
