import {
  createPublicContentDetailSnapshot,
  createPublicContentListSnapshot,
  selectRelatedPublicContentCardRows
} from "../adapters/publicContentAdapter";
import { mapMediaAssetRowToPublicMediaAsset } from "../adapters/publicMediaAdapter";
import { createPublicMetadata } from "../adapters/publicMetadataAdapter";
import {
  countPublishedContentArchiveRows,
  listPublishedContentArchivePageRows,
  listRelatedPublishedContentCardRows,
  type PublicContentArchiveFilters
} from "../db/contentArchiveRepository";
import {
  countPublishedContentSummaryRows,
  getPublishedContentRowBySlug,
  listPublishedContentSummaryPageRows,
  listPublishedContentSummaryRows,
  type PublicContentCardReadRow,
  type PublicContentReadRow,
  type PublicContentSummaryReadRow
} from "../db/contentRepository";
import { getContentRedirectTarget } from "../db/contentRedirectRepository";
import { readPublicMediaRowsByIds, readPublicShellMetadataRows } from "../db/publicMetadataRepository";
import type { Env } from "../env";
import { json, jsonError } from "../responses";
import { stampContentCacheIdentity } from "../publicReadCache";

const CONTENT_LIST_RESOURCE = "content-list";
const CONTENT_DETAIL_RESOURCE = "content-detail";
const PHASE = "M17-B";
const ANNOUNCEMENT_PUBLIC_PAGES_PAGE_SIZE = 12;
const FILTERED_ARCHIVE_DEFAULT_PAGE_SIZE = 20;
const MAX_PUBLIC_FILTER_LENGTH = 120;
const RELATED_CONTENT_CANDIDATE_LIMIT = 24;
const CONTENT_REDIRECT_CACHE_CONTROL = "public, max-age=86400, stale-while-revalidate=604800";

const CONTENT_KIND_TO_TYPE = {
  news: "news",
  announcements: "announcement",
  blog: "blog"
} as const;

interface PaginationInput {
  page: number;
  pageSize: number;
}

function getOptionalPaginationInput(
  url: URL,
  pageParam = "page",
  pageSizeParam = "pageSize"
): PaginationInput | undefined {
  const pageValue = url.searchParams.get(pageParam);

  if (pageValue === null) {
    return undefined;
  }

  const page = Number(pageValue);

  if (!Number.isInteger(page) || page <= 0) {
    return undefined;
  }

  const requestedPageSize = Number(url.searchParams.get(pageSizeParam));
  const pageSize = Number.isInteger(requestedPageSize) ? Math.min(Math.max(requestedPageSize, 1), 100) : 20;

  return { page, pageSize };
}

function getPaginationInput(
  url: URL,
  pageParam: string,
  pageSizeParam: string,
  defaultPageSize: number
): PaginationInput {
  const requestedPage = Number(url.searchParams.get(pageParam));
  const requestedPageSize = Number(url.searchParams.get(pageSizeParam));

  return {
    page: Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1,
    pageSize: Number.isInteger(requestedPageSize) ? Math.min(Math.max(requestedPageSize, 1), 100) : defaultPageSize
  };
}

function normalizeFilterValue(value: string | null) {
  return String(value || "")
    .trim()
    .slice(0, MAX_PUBLIC_FILTER_LENGTH);
}

function getArchiveFilters(url: URL): PublicContentArchiveFilters {
  return {
    tag: normalizeFilterValue(url.searchParams.get("tag")) || undefined,
    category: normalizeFilterValue(url.searchParams.get("category")) || undefined
  };
}

function hasArchiveFilters(filters: PublicContentArchiveFilters) {
  return Boolean(filters.tag || filters.category);
}

function createPagination(input: PaginationInput, totalItems: number) {
  const totalPages = Math.max(1, Math.ceil(totalItems / input.pageSize));
  const page = Math.min(input.page, totalPages);

  return {
    page,
    pageSize: input.pageSize,
    totalItems,
    totalPages
  };
}

function parseMediaIdsJson(value: string | undefined) {
  try {
    const parsed: unknown = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function collectContentMediaIds(rows: Array<PublicContentReadRow | PublicContentSummaryReadRow>) {
  const ids = new Set<string>();

  rows.forEach((row) => {
    if (row.featured_media_id) {
      ids.add(row.featured_media_id);
    }

    parseMediaIdsJson(row.media_ids_json).forEach((id) => {
      if (id) {
        ids.add(id);
      }
    });
  });

  return [...ids];
}

function collectDetailMediaIds(row: PublicContentReadRow, relatedRows: PublicContentCardReadRow[]) {
  const ids = new Set(collectContentMediaIds([row]));
  relatedRows.forEach((relatedRow) => {
    if (relatedRow.featured_media_id) {
      ids.add(relatedRow.featured_media_id);
    }
  });
  return [...ids];
}

function contentRedirectResponse(targetSlug: string) {
  return new Response(null, {
    status: 308,
    headers: {
      Location: `/api/public/content/${encodeURIComponent(targetSlug)}`,
      "Cache-Control": CONTENT_REDIRECT_CACHE_CONTROL
    }
  });
}

// Missing D1 bindings are an availability failure (503), not an empty published-content result.
export async function publicContentList(request: Request, env: Env) {
  if (!env.DB) {
    return jsonError("database binding is not configured", 503, {
      resource: CONTENT_LIST_RESOURCE,
      phase: PHASE
    });
  }

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind")?.trim().toLowerCase() || "news";

  if (!(kind in CONTENT_KIND_TO_TYPE)) {
    return jsonError("invalid public content list kind", 400, {
      resource: CONTENT_LIST_RESOURCE
    });
  }

  const publicKind = kind as keyof typeof CONTENT_KIND_TO_TYPE;
  const contentType = CONTENT_KIND_TO_TYPE[publicKind];
  const archiveFilters = getArchiveFilters(url);
  const requestedPagination = getOptionalPaginationInput(url);
  const paginationInput =
    requestedPagination ??
    (hasArchiveFilters(archiveFilters) ? { page: 1, pageSize: FILTERED_ARCHIVE_DEFAULT_PAGE_SIZE } : undefined);
  const pageItemsPaginationInput =
    publicKind === "announcements"
      ? getPaginationInput(url, "pagesPage", "pagesPageSize", ANNOUNCEMENT_PUBLIC_PAGES_PAGE_SIZE)
      : undefined;

  try {
    const shellMetadataPromise = readPublicShellMetadataRows(env);
    const [totalItems, totalPageItems] = await Promise.all([
      paginationInput ? countPublishedContentArchiveRows(env, contentType, archiveFilters) : Promise.resolve(undefined),
      pageItemsPaginationInput ? countPublishedContentSummaryRows(env, "page") : Promise.resolve(undefined)
    ]);

    const pagination =
      paginationInput && totalItems !== undefined ? createPagination(paginationInput, totalItems) : undefined;
    const pageItemsPagination =
      pageItemsPaginationInput && totalPageItems !== undefined
        ? createPagination(pageItemsPaginationInput, totalPageItems)
        : undefined;

    const rowsPromise = pagination
      ? listPublishedContentArchivePageRows(env, contentType, archiveFilters, {
          limit: pagination.pageSize,
          offset: (pagination.page - 1) * pagination.pageSize
        })
      : listPublishedContentSummaryRows(env, contentType);
    const pageRowsPromise = pageItemsPagination
      ? listPublishedContentSummaryPageRows(env, "page", {
          limit: pageItemsPagination.pageSize,
          offset: (pageItemsPagination.page - 1) * pageItemsPagination.pageSize
        })
      : Promise.resolve([]);

    const [rows, pageRows, shellMetadataRows] = await Promise.all([rowsPromise, pageRowsPromise, shellMetadataPromise]);
    const mediaRows = await readPublicMediaRowsByIds(env, collectContentMediaIds([...rows, ...pageRows]));
    const metadata = createPublicMetadata({
      ...shellMetadataRows,
      media: mediaRows,
      carouselSlides: [],
      externalServices: [],
      events: []
    });

    return json(
      createPublicContentListSnapshot(publicKind, rows, pageRows, metadata, new Date(), pagination, pageItemsPagination)
    );
  } catch {
    return jsonError("Unable to load content-list", 500, {
      resource: CONTENT_LIST_RESOURCE,
      phase: PHASE
    });
  }
}

export async function publicContentDetail(env: Env, slug: string) {
  if (!env.DB) {
    return jsonError("database binding is not configured", 503, {
      resource: CONTENT_DETAIL_RESOURCE,
      phase: PHASE
    });
  }

  try {
    const row = await getPublishedContentRowBySlug(env, slug);

    if (!row) {
      const redirectTarget = await getContentRedirectTarget(env, slug);
      if (redirectTarget) return contentRedirectResponse(redirectTarget);
      return jsonError("not found", 404, {
        resource: CONTENT_DETAIL_RESOURCE
      });
    }

    const candidateRows = await listRelatedPublishedContentCardRows(
      env,
      row.type || "page",
      row.id || "",
      RELATED_CONTENT_CANDIDATE_LIMIT
    );
    const relatedRows = selectRelatedPublicContentCardRows(row, candidateRows);
    const mediaRows = await readPublicMediaRowsByIds(env, collectDetailMediaIds(row, relatedRows));
    const media = mediaRows.map(mapMediaAssetRowToPublicMediaAsset);
    return stampContentCacheIdentity(json(createPublicContentDetailSnapshot(row, media, relatedRows)), row);
  } catch {
    return jsonError("Unable to load content-detail", 500, {
      resource: CONTENT_DETAIL_RESOURCE,
      phase: PHASE
    });
  }
}
