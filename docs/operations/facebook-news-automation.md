# Facebook news-only automation (disabled by default)

The dedicated Worker route `POST /api/automation/facebook-import` accepts only JSON
`{ "pageId": "<approved college page ID>", "postId": "<numeric post ID>", "category": "<approved news category>" }`.
No caller-supplied copy, timestamps, URLs, media IDs, credentials, edit/delete, or
other content types are accepted. Supported page identities are 100063746585360
and 1737015713245394. The Worker verifies Graph source author, composite post ID,
published/public visibility, canonical permalink, original timestamp, original
message and original photo attachment before inserting. Reels/unsupported or inaccessible
post shapes, missing media, oversized/non-raster images and upstream uncertainty
are refused. The title is the exact first non-empty line (bounded); summary is a
bounded source excerpt; body is the original message, not generated copy.
`owner=facebook-import` distinguishes source identity from `template=facebook-embed`.
The actor is `automation:facebook-import`. Categories are explicit allowlisted news
categories; `ผลงานและความภาคภูมิใจ` is available for awards.

Before any activation separately approve production deployment, dedicated
high-entropy expiring service token, its SHA-256 digest and expiry:
`FACEBOOK_IMPORT_TOKEN_SHA256`, `FACEBOOK_IMPORT_EXPIRES_AT`, and
`FACEBOOK_IMPORT_ENABLED=true`. Provide an owner-managed page-read Graph token
(`FACEBOOK_IMPORT_GRAPH_TOKEN`) and existing protected Apps Script media bridge
configuration (`FACEBOOK_IMPORT_MEDIA_BRIDGE_URL`, `FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN`);
do not expose or reuse CMS credentials in callers. The checked-in legacy exporter has no live proof that the existing Page token returns
`is_published` and `privacy`; Meta's Page Post reference documents these fields
(https://developers.facebook.com/docs/graph-api/reference/pagepost/).
The new route requires the provider to return both, plus an actual photo attachment
(not just a potentially scraped link thumbnail); verify a live read-only source
contract before enablement. No credential access was attempted during implementation. The dedicated rate limiter is
required. Revoke by disabling or removing the token digest. No secrets in code,
URLs, logs, GitHub issue text or API responses. No client-side CORS.
Use the existing canonical public API Worker origin, not Vercel/Gateway;
no broad Gateway forwarding was added. Any new public route or service binding
is a separate decision.

Use existing protected production backup/usage controls before activation;
verify one eligible original post/cover after an approved release. The
existing media resumable protocol uses content-derived deterministic upload IDs;
if media succeeds and the subsequent D1 batch refuses, the media result can be
orphaned in Drive, not silently deleted. Stop and reconcile the exact deterministic upload key only; any archive/deletion requires a separate explicit owner approval. No public news row is written when media fails. D1 media/content inserts use a single
batch and mutation-time duplicate guarding, including existing draft/deleted
rows and redirect slug conflicts. Existing database triggers produce revision
and audit entries; no triggers changed. No unrelated D1 writes, no direct CMS
session bypass, no change to existing manual Facebook import flows. This PR
does not provision any actual token, set activation vars, deploy, or publish.
