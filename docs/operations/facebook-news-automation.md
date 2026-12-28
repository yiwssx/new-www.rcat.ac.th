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

## Initial disabled secret provisioning (separate approval)

The manually dispatched `Prepare / Facebook Import Secrets` workflow is not a
release, enablement or publication workflow. First finish the protected Worker
release with the import route disabled. Use the owner-approved current main SHA,
`operation=preflight`, and a bounded UTC expiry (10 minutes to 30 days) to
validate the exact production Worker/D1 binding, deployed rate limiter and
Graph contract for the verified college award post. The legacy permalink Page
ID 1609435494524655 is accepted only for provider-returned permalink validation;
the source and request Page allowlists are unchanged.

The owner provisions two dedicated encrypted GitHub **Production** environment
secrets through the secure settings interface:
`FACEBOOK_IMPORT_GRAPH_TOKEN` (verified Page read token) and
`FACEBOOK_IMPORT_AUTOMATION_TOKEN` (cryptographically random base64url bearer,
minimum 32 random bytes). Do not replace or read the existing
`META_PAGE_ACCESS_TOKEN`. The caller retains the bearer in an approved secret
store; it must not be displayed or returned by this workflow. Only its SHA-256
digest reaches Cloudflare. The existing `cloudflare-web-standby` environment
retains its Apps Script bridge URL/token; their names are mapped inside the
runner, never transferred through job outputs or artifacts.

After separately reviewing preflight and approving initial provisioning, use
`operation=provision-disabled` and the same exact current main/expiry inputs.
The bridge read-only preflight runs first, then the protected Production
environment approval gates Graph verification and initial import-specific
secret provisioning; only after success can the existing standby environment
provision its two import-specific bridge bindings. Both writes use Cloudflare's
documented bulk secret patch to the exact existing Worker, preserving unrelated
secrets. A provider secret update may create a Worker version. The workflow
requires the import feature to be absent or explicitly false before and after
each write and verifies only names/metadata, not secret values. It does not set
`FACEBOOK_IMPORT_ENABLED`, dispatch a Worker release, modify D1, change routing,
or call any import endpoint.

This is **initial provisioning only**. Existing import secret presence,
unexpected bindings, changes to main, expiry failure, or provider refusal stop
the operation. A failed or partial provisioning is not an invitation to retry:
keep the route disabled, inspect exact name/version metadata and request an
explicit scoped recovery decision. Rotation/revocation, enablement, publication
and any Gateway route are separate operations.
