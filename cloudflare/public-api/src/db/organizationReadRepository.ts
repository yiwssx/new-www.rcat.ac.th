import { publicGroupSql, publicPositionSql } from "./personnelProfiles";
import { parseOrganizationChartLayout, type OrganizationChartLayout } from "../../../../shared/organizationChartLayout";
import type { Env } from "../env";
import { logD1QueryUsage } from "./d1QueryUsage";
import { requireD1Database } from "./documentsRepository";

/**
 * Public organization reads are rooted in effectively published ancestors.
 * Scheduled units become visible automatically once publish_at is reached.
 * This prevents a
 * published child from leaking through an unpublished/draft ancestor.
 * Binding ?1 once ensures every layer uses the same visibility timestamp.
 * CROSS JOIN intentionally fixes the indexed parent -> child -> content order.
 * An ordinary JOIN allowed D1 to rescan published contents at each recursive step.
 */
function publicOrganizationCte(scoped: boolean) {
  return `
  WITH RECURSIVE visible (content_id, parent_content_id, unit_kind, sort_order, chart_mode, chart_layout, slug, title, summary, depth${scoped ? ", in_scope" : ""}) AS (
    SELECT
      unit.content_id,
      unit.parent_content_id,
      unit.unit_kind,
      unit.sort_order,
      COALESCE(json_extract(unit.settings_json, '$.chartMode'), 'cards') AS chart_mode,
      COALESCE(json_extract(unit.settings_json, '$.chartLayout'), '{}') AS chart_layout,
      content.slug,
      content.title,
      content.summary,
      0${scoped ? ", content.slug = ?2" : ""}
    FROM organization_units AS unit
    CROSS JOIN contents AS content ON content.id = unit.content_id
    WHERE content.type = 'organization'
      AND (
        content.status = 'published'
        OR (content.status = 'scheduled' AND COALESCE(content.publish_at, '') <> '')
      )
      AND COALESCE(content.deleted_at, '') = ''
      AND (COALESCE(content.publish_at, '') = '' OR datetime(content.publish_at) <= datetime(?1))
      AND (COALESCE(content.unpublish_at, '') = '' OR datetime(content.unpublish_at) > datetime(?1))
      AND unit.parent_content_id IS NULL
    UNION ALL
    SELECT
      unit.content_id,
      unit.parent_content_id,
      unit.unit_kind,
      unit.sort_order,
      COALESCE(json_extract(unit.settings_json, '$.chartMode'), 'cards') AS chart_mode,
      COALESCE(json_extract(unit.settings_json, '$.chartLayout'), '{}') AS chart_layout,
      content.slug,
      content.title,
      content.summary,
      parent.depth + 1${scoped ? ", parent.in_scope OR content.slug = ?2" : ""}
    FROM visible AS parent
    CROSS JOIN organization_units AS unit ON unit.parent_content_id = parent.content_id
    CROSS JOIN contents AS content ON content.id = unit.content_id
    WHERE content.type = 'organization'
      AND (
        content.status = 'published'
        OR (content.status = 'scheduled' AND COALESCE(content.publish_at, '') <> '')
      )
      AND COALESCE(content.deleted_at, '') = ''
      AND (COALESCE(content.publish_at, '') = '' OR datetime(content.publish_at) <= datetime(?1))
      AND (COALESCE(content.unpublish_at, '') = '' OR datetime(content.unpublish_at) > datetime(?1))
  )
`;
}

const PUBLIC_ORGANIZATION_CTE = publicOrganizationCte(false);

export const PUBLIC_ORGANIZATION_HIERARCHY_SQL = `
  ${PUBLIC_ORGANIZATION_CTE}
  SELECT content_id, parent_content_id, unit_kind, sort_order, chart_mode, chart_layout, slug, title, summary, depth
  FROM visible
  ORDER BY depth ASC, sort_order ASC, title COLLATE NOCASE ASC, content_id ASC
`;

// ASVS 1.2.4 / 8.2.3: all current-time parameters are bound, and the public
// projection enumerates columns rather than exposing entire personnel rows.
function publicOrganizationPositionsSql(scoped: boolean) {
  return `
  ${publicOrganizationCte(scoped)}
  SELECT
    position.id AS position_id,
    position.unit_content_id,
    position.title AS position_title,
    position.group_label,
    position.group_sort_order,
    position.sort_order AS position_sort_order,
    position.display_style,
    assignment.id AS assignment_id,
    assignment.duty_detail,
    assignment.sort_order AS assignment_sort_order,
    person.id AS person_id,
    person.display_name,
    CASE WHEN pf.personnel_id IS NULL THEN person.personnel_type ELSE ${publicGroupSql} END AS personnel_type,
    CASE WHEN pf.personnel_id IS NULL THEN person.employment_position ELSE ${publicPositionSql} END AS employment_position,
    CASE WHEN unit.unit_kind = 'department' THEN COALESCE(person.education_qualifications, '') ELSE '' END AS education_qualifications,
    person.photo_media_id,
    CASE WHEN person.show_public_email = 1 THEN person.public_email ELSE '' END AS public_email,
    CASE WHEN person.show_public_phone = 1 THEN person.public_phone ELSE '' END AS public_phone
  FROM visible AS unit
  CROSS JOIN organization_positions AS position ON position.unit_content_id = unit.content_id
  LEFT JOIN organization_assignments AS assignment
    ON assignment.position_id = position.id
    AND assignment.enabled = 1
  LEFT JOIN personnel AS person ON person.id = assignment.personnel_id AND person.active = 1
  LEFT JOIN personnel_profiles pf ON pf.personnel_id = person.id
  ${scoped ? "WHERE unit.in_scope = 1" : ""}
  ORDER BY unit.depth ASC, unit.sort_order ASC, unit.content_id ASC,
           position.group_sort_order ASC, position.sort_order ASC, position.id ASC,
           assignment.sort_order ASC, assignment.id ASC
`;
}

export const PUBLIC_ORGANIZATION_POSITIONS_SQL = publicOrganizationPositionsSql(false);
export const PUBLIC_ORGANIZATION_DETAIL_POSITIONS_SQL = publicOrganizationPositionsSql(true);

export interface PublicOrganizationUnitRow {
  content_id: string;
  parent_content_id: string | null;
  unit_kind: string;
  sort_order: number;
  chart_mode?: string;
  chart_layout?: string;
  slug: string;
  title: string;
  summary: string;
  depth: number;
}

export interface PublicOrganizationUnit {
  contentId: string;
  parentContentId: string | null;
  unitKind: string;
  sortOrder: number;
  chartMode?: "cards" | "rows" | "tree";
  chartLayout?: OrganizationChartLayout;
  slug: string;
  title: string;
  summary: string;
  depth: number;
}

export function mapPublicOrganizationUnit(row: PublicOrganizationUnitRow): PublicOrganizationUnit {
  return {
    contentId: row.content_id,
    parentContentId: row.parent_content_id,
    unitKind: row.unit_kind,
    sortOrder: row.sort_order,
    chartMode: row.chart_mode === "rows" || row.chart_mode === "tree" ? row.chart_mode : "cards",
    chartLayout: parseOrganizationChartLayout(JSON.parse(row.chart_layout || "{}")),
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    depth: row.depth
  };
}

export async function listPublishedOrganizationUnits(env: Env): Promise<PublicOrganizationUnit[]> {
  const result = await requireD1Database(env)
    .prepare(PUBLIC_ORGANIZATION_HIERARCHY_SQL)
    .bind(new Date().toISOString())
    .all<PublicOrganizationUnitRow>();

  logD1QueryUsage(env, "organization:hierarchy", result);
  return (result.results ?? []).map(mapPublicOrganizationUnit);
}

export interface PublicOrganizationPositionRow {
  position_id: string;
  unit_content_id: string;
  position_title: string;
  group_label: string;
  group_sort_order: number;
  position_sort_order: number;
  display_style: string;
  assignment_id: string | null;
  duty_detail: string | null;
  assignment_sort_order: number | null;
  person_id: string | null;
  display_name: string | null;
  personnel_type: string | null;
  employment_position: string | null;
  education_qualifications: string | null;
  photo_media_id: string | null;
  public_email: string | null;
  public_phone: string | null;
}

export interface PublicOrganizationPositionAssignment {
  id: string;
  dutyDetail: string;
  sortOrder: number;
  person: {
    id: string;
    displayName: string;
    personnelType: string;
    employmentPosition: string;
    educationQualifications: string;
    photoMediaId: string | null;
    publicEmail: string;
    publicPhone: string;
  };
}

export interface PublicOrganizationPosition {
  id: string;
  unitContentId: string;
  title: string;
  groupLabel: string;
  groupSortOrder: number;
  sortOrder: number;
  displayStyle: string;
  assignments: PublicOrganizationPositionAssignment[];
}

/** Empty positions remain present; hidden or inactive personnel never appear. */
export function mapPublicOrganizationPositions(
  rows: readonly PublicOrganizationPositionRow[]
): PublicOrganizationPosition[] {
  const positions = new Map<string, PublicOrganizationPosition>();

  for (const row of rows) {
    let position = positions.get(row.position_id);
    if (!position) {
      position = {
        id: row.position_id,
        unitContentId: row.unit_content_id,
        title: row.position_title,
        groupLabel: row.group_label,
        groupSortOrder: row.group_sort_order,
        sortOrder: row.position_sort_order,
        displayStyle: row.display_style,
        assignments: []
      };
      positions.set(row.position_id, position);
    }

    if (row.assignment_id !== null && row.person_id !== null && row.display_name !== null) {
      position.assignments.push({
        id: row.assignment_id,
        dutyDetail: row.duty_detail ?? "",
        sortOrder: row.assignment_sort_order ?? 0,
        person: {
          id: row.person_id,
          displayName: row.display_name,
          personnelType: row.personnel_type ?? "",
          employmentPosition: row.employment_position ?? "",
          educationQualifications: row.education_qualifications ?? "",
          photoMediaId: row.photo_media_id,
          publicEmail: row.public_email ?? "",
          publicPhone: row.public_phone ?? ""
        }
      });
    }
  }

  return [...positions.values()];
}

/**
 * Read both public projections against the same UTC instant. No N+1 queries.
 * Active/visible parent chains are enforced by the common recursive CTE.
 */
export async function readPublishedOrganization(env: Env, slug?: string) {
  const timestamp = new Date().toISOString();
  const database = requireD1Database(env);
  const positionStatement =
    slug === undefined
      ? database.prepare(PUBLIC_ORGANIZATION_POSITIONS_SQL).bind(timestamp)
      : database.prepare(PUBLIC_ORGANIZATION_DETAIL_POSITIONS_SQL).bind(timestamp, slug);
  const [unitRows, positionRows] = await Promise.all([
    database.prepare(PUBLIC_ORGANIZATION_HIERARCHY_SQL).bind(timestamp).all<PublicOrganizationUnitRow>(),
    positionStatement.all<PublicOrganizationPositionRow>()
  ]);

  logD1QueryUsage(env, "organization:hierarchy", unitRows);
  logD1QueryUsage(env, slug === undefined ? "organization:positions" : "organization:detail-positions", positionRows);
  return {
    items: (unitRows.results ?? []).map(mapPublicOrganizationUnit),
    positions: mapPublicOrganizationPositions(positionRows.results ?? [])
  };
}
