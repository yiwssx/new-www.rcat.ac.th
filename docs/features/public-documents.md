# Public Documents / เอกสารเผยแพร่

Updated: 2026-09-11.

## Purpose

Public Documents adds a dedicated CMS module for downloadable public files such as policies, ITA documents, plans, reports, and forms. It replaces the old homepage-only heuristic that inferred documents from published content pages with document-related keywords.

Published document metadata is now structured data owned by Cloudflare Worker + D1. Existing content pages are not deleted or converted automatically.

Project-state note: Public document structured data is part of the post-P5H production baseline and is owned by Cloudflare Worker and D1; Google Drive files remain behind the Apps Script media/file bridge. Current project status is defined by `docs/architecture/current-project-state.md`; M20/M21 are historical records, not active phases.

## Admin Workflow

1. Sign in to the CMS.
2. Open `/admin/documents` from the เอกสารเผยแพร่ menu item.
3. Create or edit a document with:
   - title
   - description
   - category
   - fileUrl
   - fileName
   - mediaId
   - publishedAt
   - status
   - order
   - pinned
4. Save as `draft` to keep it private.
5. Save as `published` to show it publicly.
6. Use `pinned` and `order` to control homepage/public ordering.
7. Delete archives/removes the D1 document metadata record and clears public caches.

## Public Display Behavior

Published documents are returned through `public-document-list` and included in `public-home.documentItems`.

The homepage keeps the existing `DocumentListCard` visual design. Managed documents link directly to `fileUrl`. The Worker home snapshot maps published managed documents; it does not synthesize documents from keyword-derived content pages.

The standalone public archive is available at `/documents`. It is a TanStack Router public route backed by the same public document-list query contract, supports the validated public pagination search state, and provides client-side title/category filtering over the loaded document list before local pagination without changing document ownership.

Draft documents are excluded from all public responses.

## D1 Schema

Table: `documents`

Fields:

| Field          | Purpose                             |
| -------------- | ----------------------------------- |
| `id`           | Stable document id                  |
| `title`        | Public document title               |
| `description`  | Optional public summary             |
| `category`     | Public category label               |
| `file_url`     | HTTPS file URL                      |
| `file_name`    | Optional display/download file name |
| `media_id`     | Optional linked media id            |
| `published_at` | Public publish timestamp            |
| `status`       | `draft` or `published`              |
| `sort_order`   | Ascending display order             |
| `pinned`       | `TRUE`/`FALSE` pinned flag          |
| `updated_at`   | Last update timestamp               |

## Sorting Rules

Public documents sort by:

1. pinned first
2. order ascending
3. publishedAt descending
4. updatedAt descending

## Cache Behavior

Cloudflare Worker/D1 returns the public document list. Frontend public document cache uses `rcat.cms.public.document-list.v2`, and the shared public CMS invalidation helper clears it after document mutations.

Saving or deleting a document invalidates:

- public snapshot cache
- public home cache
- public document list cache
- other public list/search caches cleared by the shared public CMS invalidation helper

Site view tracking does not invalidate document cache.

The frontend also has a local public document list cache key: `rcat.cms.public.document-list.v2`, and `clearPublicCmsCache()` clears it.

## Migration From Keyword-Derived Pages

Existing keyword-derived content pages remain untouched.

Migration path:

1. Create matching records in `/admin/documents`.
2. Set each document to `published`.
3. Confirm the homepage document card and `/documents` archive use the managed document links.
4. Keep or archive the old content pages manually as editorial policy requires.

If the D1 `documents` table has no published records, the managed document card can display its empty state. Do not assume that historical keyword-derived pages are automatically restored as document records.

## Deployment And Verification

1. Confirm the approved Cloudflare Worker/D1 environment is configured for public and admin structured data.
2. In the CMS, create a test draft document and verify it does not appear publicly.
3. Publish the test document and verify it appears on the homepage document card, `/documents`, and the public documents response.
4. Verify `/documents` renders on desktop/mobile and its search/category controls filter the loaded document list without exposing drafts.
5. Delete/archive the test document and verify public caches update.
6. Confirm media/file bytes, if any, still use the Apps Script media bridge and Google Drive storage.

Apps Script deployment is not required for document metadata changes unless the separate media/file bridge code changed.
