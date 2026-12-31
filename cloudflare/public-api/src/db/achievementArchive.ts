import type { Env } from "../env";
import { PUBLIC_CONTENT_SUMMARY_READ_COLUMNS, type PublicContentSummaryReadRow } from "./contentRepository";
import { requireD1Database } from "./documentsRepository";
import { PUBLIC_PUBLISHED_CONTENT_FILTER_SQL, publicPublishedContentBindings } from "./publicContentVisibility";

export const ACHIEVEMENT_PAGE_SIZE = 12;

// One parser for the opt-in archive handler and its cache key. Ordinary search
// still retains the original query semantics and cache key.
export function parseAchievementArchivePage(params: URLSearchParams): number | null {
  if (params.get("archive") !== "achievements" || params.get("q")?.trim()) return null;
  const page = Number(params.get("page"));
  return Number.isSafeInteger(page) && page > 0 && Number(params.get("pageSize")) === ACHIEVEMENT_PAGE_SIZE
    ? page
    : null;
}
const KEY_BATCH = 512;
const terms = ["achievement", "award", "รางวัล", "ผลงาน", "ความสำเร็จ", "ความภาคภูมิใจ", "ชนะเลิศ", "รองชนะเลิศ", "เหรียญ"];

// ASVS 1.2.4: static column expressions only, all values bound. Terms contain no
// spaces, so a match cannot cross the legacy space-separated field boundaries.
function matches(expression: string) {
  return terms.map(() => `instr(lower(${expression}), ?) > 0`).join(" OR ");
}

const visibleMatches = `${PUBLIC_PUBLISHED_CONTENT_FILTER_SQL}
  AND type <> 'organization' AND COALESCE(deleted_at, '') = ''
  AND (${matches("title || ' ' || summary || ' ' || category")} OR EXISTS (
    SELECT 1 FROM json_each(CASE WHEN json_valid(tags_json) THEN
      CASE WHEN json_type(tags_json) = 'array' THEN tags_json ELSE '[]' END
      ELSE '[]' END) AS tag
    WHERE tag.type = 'text' AND (${matches("tag.value")})
  ))`;

interface SortKey {
  id: string;
  publish_at: string;
  start: number;
  total: number;
  span: number;
  offset_rows: number;
}

// Select only timestamp groups intersecting the clamped page. SQLite binary
// collation cannot break a boundary tie like JS localeCompare. For legacy
// non-ISO dates, defer ordering to Date.parse on compact keys as well.
const keySql = `WITH candidates AS (
  SELECT id, publish_at, updated_at,
    CASE WHEN publish_at = '' THEN -1
      WHEN (substr(publish_at,-6) GLOB '[+-][0-9][0-9]:[0-9][0-9]'
        AND substr(publish_at,1,length(publish_at)-6) IN (
          strftime('%Y-%m-%dT%H:%M:%f',substr(publish_at,1,length(publish_at)-6)),
          strftime('%Y-%m-%dT%H:%M:%S',substr(publish_at,1,length(publish_at)-6))
        )) OR publish_at = strftime('%Y-%m-%dT%H:%M:%fZ', publish_at)
        OR publish_at = strftime('%Y-%m-%dT%H:%M:%SZ', publish_at)
        OR publish_at = date(publish_at)
      THEN julianday(publish_at) END AS instant
  FROM contents WHERE ${visibleMatches}
), grouped AS (
  SELECT *, CASE WHEN count(instant) OVER () = count(*) OVER () THEN instant END AS bucket
  FROM candidates
), ranked AS (
  SELECT id, publish_at, updated_at, count(*) OVER () AS total,
    rank() OVER (ORDER BY bucket DESC) - 1 AS start,
    count(*) OVER (PARTITION BY bucket) AS peers,
    min(?, (count(*) OVER () - 1) / ${ACHIEVEMENT_PAGE_SIZE}) * ${ACHIEVEMENT_PAGE_SIZE} AS offset_rows
  FROM grouped
)
SELECT id, publish_at, start, total, offset_rows, count(*) OVER () AS span FROM ranked
WHERE start < offset_rows + ${ACHIEVEMENT_PAGE_SIZE} AND start + peers > offset_rows
ORDER BY start, publish_at DESC, updated_at DESC, id
LIMIT ? OFFSET ?`;

function compareKeys(left: SortKey, right: SortKey) {
  const a = Date.parse(left.publish_at),
    b = Date.parse(right.publish_at);
  if (Number.isFinite(a) && Number.isFinite(b) && a !== b) return b - a;
  return right.publish_at.localeCompare(left.publish_at) || right.id.localeCompare(left.id);
}

export async function readAchievementPage(env: Env, requestedPage: number) {
  const db = requireD1Database(env);
  const bindings = publicPublishedContentBindings(...terms, ...terms);
  async function readKeys(offset: number) {
    const batch = await db
      .prepare(keySql)
      .bind(...bindings, requestedPage - 1, KEY_BATCH, offset)
      .all<SortKey>();
    return batch.results;
  }
  const keys = await readKeys(0);
  const first = keys[0];
  if (!first) return { rows: [], page: 1, totalItems: 0 };
  const skip = first.offset_rows - first.start;
  // A large boundary tie can span multiple reads. Retain only the nearer
  // prefix or suffix needed for this page, never the full summary archive.
  const fromEnd = first.span - skip < skip + ACHIEVEMENT_PAGE_SIZE;
  const keep = fromEnd ? first.span - skip : skip + ACHIEVEMENT_PAGE_SIZE;
  keys.sort(compareKeys);
  for (let offset = KEY_BATCH; offset < first.span; offset += KEY_BATCH) {
    const batch = await readKeys(offset);
    if (batch[0]?.span !== first.span || batch[0].total !== first.total || batch[0].start !== first.start) {
      throw new Error("Achievement archive changed during read");
    }
    keys.push(...batch);
    keys.sort(compareKeys);
    if (keys.length > keep) keys.splice(fromEnd ? 0 : keep, keys.length - keep);
  }
  const index = fromEnd ? keys.length - keep : skip;
  const selected = keys.slice(index, index + ACHIEVEMENT_PAGE_SIZE);
  const ids = selected.map((key) => key.id);
  // Repeat publication and membership checks at projection. Fail closed on a concurrent withdrawal.
  const result = await db
    .prepare(
      `SELECT ${PUBLIC_CONTENT_SUMMARY_READ_COLUMNS.join(", ")} FROM contents
    WHERE ${visibleMatches} AND id IN (${ids.map(() => "?").join(", ")}) LIMIT ?`
    )
    .bind(...bindings, ...ids, ACHIEVEMENT_PAGE_SIZE)
    .all<PublicContentSummaryReadRow>();
  const rows = new Map(result.results.map((row) => [row.id, row]));
  if (rows.size !== ids.length || selected.some((key) => rows.get(key.id)?.publish_at !== key.publish_at)) {
    throw new Error("Achievement page changed during read");
  }
  return {
    rows: ids.map((id) => rows.get(id)!),
    page: first.offset_rows / ACHIEVEMENT_PAGE_SIZE + 1,
    totalItems: first.total
  };
}
