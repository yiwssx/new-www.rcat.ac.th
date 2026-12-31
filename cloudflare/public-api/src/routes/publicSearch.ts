import { ACHIEVEMENT_PAGE_SIZE, readAchievementPage } from "../db/achievementArchive";
import { createPublicSearchSnapshot } from "../adapters/publicSearchAdapter";
import { createPublicMetadata } from "../adapters/publicMetadataAdapter";
import { searchPublishedContentRows, type PublicContentSummaryReadRow } from "../db/contentRepository";
import { readPublicShellMetadataRows } from "../db/publicMetadataRepository";
import { searchPublishedContentPageWithCountRows } from "../db/publicSearchRepository";
import { listPublishedOrganizationUnits } from "../db/organizationReadRepository";
import type { Env } from "../env";
import { json, jsonError } from "../responses";

const RESOURCE = "search";
const PHASE = "M17-B";

interface SearchPaginationInput {
  page: number;
  pageSize: number;
}

function getOptionalPaginationInput(url: URL): SearchPaginationInput | undefined {
  const pageValue = url.searchParams.get("page");

  if (pageValue === null) {
    return undefined;
  }

  const page = Number(pageValue);

  if (!Number.isInteger(page) || page <= 0) {
    return undefined;
  }

  const requestedPageSize = Number(url.searchParams.get("pageSize"));
  const pageSize = Number.isInteger(requestedPageSize) ? Math.min(Math.max(requestedPageSize, 1), 100) : 20;

  return { page, pageSize };
}

function createPagination(input: SearchPaginationInput, totalItems: number) {
  const totalPages = Math.max(1, Math.ceil(totalItems / input.pageSize));
  const page = Math.min(input.page, totalPages);

  return {
    page,
    pageSize: input.pageSize,
    totalItems,
    totalPages
  };
}

export async function publicSearch(request: Request, env: Env) {
  if (!env.DB) {
    return jsonError("database binding is not configured", 503, {
      resource: RESOURCE,
      phase: PHASE
    });
  }

  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim() ?? "";
  const paginationInput = getOptionalPaginationInput(url);
  const achievements = url.searchParams.get("archive") === "achievements";
  if (
    achievements &&
    (query ||
      !paginationInput ||
      !Number.isSafeInteger(paginationInput.page) ||
      paginationInput.pageSize !== ACHIEVEMENT_PAGE_SIZE)
  ) {
    return jsonError("invalid achievement page", 400, { resource: RESOURCE });
  }

  try {
    const shellMetadataPromise = readPublicShellMetadataRows(env);
    const organizationPromise = query ? listPublishedOrganizationUnits(env) : Promise.resolve([]);
    let rows: PublicContentSummaryReadRow[];
    let pagination: ReturnType<typeof createPagination> | undefined;

    if (achievements && paginationInput) {
      const result = await readAchievementPage(env, paginationInput.page);
      rows = result.rows;
      pagination = createPagination({ page: result.page, pageSize: ACHIEVEMENT_PAGE_SIZE }, result.totalItems);
    } else if (paginationInput) {
      const result = await searchPublishedContentPageWithCountRows(env, query, paginationInput);
      rows = result.rows;
      pagination = createPagination(
        {
          page: result.page,
          pageSize: result.pageSize
        },
        result.totalItems
      );
    } else {
      rows = await searchPublishedContentRows(env, query);
    }

    const [shellMetadataRows, visibleUnits] = await Promise.all([shellMetadataPromise, organizationPromise]);
    const normalizedQuery = query.toLocaleLowerCase("th");
    const organizationItems = visibleUnits
      .filter((unit) =>
        [unit.title, unit.summary, unit.slug].some((field) => field.toLocaleLowerCase("th").includes(normalizedQuery))
      )
      .slice(0, 30);
    const metadata = createPublicMetadata({
      ...shellMetadataRows,
      media: [],
      carouselSlides: [],
      externalServices: [],
      events: []
    });

    const snapshot = createPublicSearchSnapshot(query, rows, metadata, new Date(), pagination, organizationItems);
    return json(achievements ? { ...snapshot, archive: "achievements" } : snapshot);
  } catch {
    return jsonError("Unable to load search", 500, {
      resource: RESOURCE,
      phase: PHASE
    });
  }
}
