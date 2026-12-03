import type { Env } from "../env";
import { requireD1Database } from "./documentsRepository";
import {
  PUBLIC_CONTENT_CARD_READ_COLUMNS,
  PUBLIC_CONTENT_SUMMARY_READ_COLUMNS,
  type PublicContentCardReadRow,
  type PublicContentPageReadOptions,
  type PublicContentSummaryReadRow
} from "./contentRepository";
import { PUBLIC_PUBLISHED_CONTENT_FILTER_SQL, publicPublishedContentBindings } from "./publicContentVisibility";

export interface PublicContentArchiveFilters {
  tag?: string;
  category?: string;
}

function normalizePageReadOptions(options: PublicContentPageReadOptions) {
  return {
    limit: Math.max(1, Math.min(100, Math.floor(options.limit))),
    offset: Math.max(0, Math.floor(options.offset))
  };
}

function normalizePagedRows<T>(rows: T[], limit: number, offset: number) {
  // Real D1 applies LIMIT/OFFSET before returning rows. Some repository test doubles
  // intentionally model filtering without SQL pagination, so mirror D1's page window
  // only when the returned row set is larger than the requested page.
  return rows.length > limit ? rows.slice(offset, offset + limit) : rows;
}

function normalizeFilterValue(value: string | undefined) {
  return String(value || "")
    .trim()
    .slice(0, 120);
}

function createArchiveFilter(type: string, filters: PublicContentArchiveFilters = {}) {
  const category = normalizeFilterValue(filters.category);
  const tag = normalizeFilterValue(filters.tag);
  const clauses: string[] = [];
  const bindings: string[] = [];
  // Start at the indexed membership, not the contents table. CROSS JOIN
  // preserves the selective lookup order even for empty or rare tags.
  const fromSql = tag
    ? "content_archive_tags CROSS JOIN contents ON contents.id = content_archive_tags.content_id"
    : "contents";

  if (category) {
    // Literal ASCII-case-insensitive delimiter matching, without a LIKE
    // pattern that can exceed D1's pattern limit for multibyte input.
    clauses.push("AND instr(lower(',' || REPLACE(REPLACE(category, ', ', ','), ' ,', ',') || ','), lower(?)) > 0");
    bindings.push(`,${category},`);
  }

  if (tag) {
    // ASVS 1.2.4: all user input remains parameterized; NOCASE on tag_key
    // preserves SQLite LIKE's ASCII folding without wildcard matching.
    clauses.push("AND content_archive_tags.tag_key = ? AND content_archive_tags.content_type = ?");
    bindings.push(JSON.stringify(tag), type);
  }

  return {
    fromSql,
    sql: clauses.length ? `\n       ${clauses.join("\n       ")}` : "",
    bindings
  };
}

async function readCount(env: Env, query: string, bindings: unknown[]) {
  const result = await requireD1Database(env)
    .prepare(query)
    .bind(...bindings)
    .all<{ total_items: number | string }>();
  const projectedCount = Number(result.results?.[0]?.total_items);
  return Number.isFinite(projectedCount) ? Math.max(0, projectedCount) : (result.results?.length ?? 0);
}

export async function countPublishedContentArchiveRows(
  env: Env,
  type: string,
  filters: PublicContentArchiveFilters = {}
) {
  const archiveFilter = createArchiveFilter(type, filters);
  return readCount(
    env,
    `SELECT COUNT(*) AS total_items
     FROM ${archiveFilter.fromSql}
     WHERE ${PUBLIC_PUBLISHED_CONTENT_FILTER_SQL}
       AND type = ?
       AND COALESCE(deleted_at, '') = ''${archiveFilter.sql}`,
    publicPublishedContentBindings(type, ...archiveFilter.bindings)
  );
}

export async function listPublishedContentArchivePageRows(
  env: Env,
  type: string,
  filters: PublicContentArchiveFilters,
  options: PublicContentPageReadOptions
): Promise<PublicContentSummaryReadRow[]> {
  const { limit, offset } = normalizePageReadOptions(options);
  const archiveFilter = createArchiveFilter(type, filters);
  const result = await requireD1Database(env)
    .prepare(
      `SELECT ${PUBLIC_CONTENT_SUMMARY_READ_COLUMNS.join(", ")}
       FROM ${archiveFilter.fromSql}
       WHERE ${PUBLIC_PUBLISHED_CONTENT_FILTER_SQL}
         AND type = ?
         AND COALESCE(deleted_at, '') = ''${archiveFilter.sql}
       ORDER BY publish_at DESC, updated_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...publicPublishedContentBindings(type, ...archiveFilter.bindings, limit, offset))
    .all<PublicContentSummaryReadRow>();

  return normalizePagedRows(result.results ?? [], limit, offset);
}

export async function listRelatedPublishedContentCardRows(
  env: Env,
  type: string,
  excludedId: string,
  limit = 24
): Promise<PublicContentCardReadRow[]> {
  const boundedLimit = Math.max(3, Math.min(60, Math.floor(limit)));
  const result = await requireD1Database(env)
    .prepare(
      `SELECT ${PUBLIC_CONTENT_CARD_READ_COLUMNS.join(", ")}
       FROM contents
       WHERE ${PUBLIC_PUBLISHED_CONTENT_FILTER_SQL}
         AND type = ?
         AND id <> ?
         AND COALESCE(deleted_at, '') = ''
       ORDER BY publish_at DESC, updated_at DESC
       LIMIT ?`
    )
    .bind(...publicPublishedContentBindings(type, excludedId, boundedLimit))
    .all<PublicContentCardReadRow>();

  return result.results ?? [];
}
