import {
  fieldKeys,
  isPersonnelProfile,
  type PersonnelField,
  type PersonnelProfile
} from "../../../../shared/personnelProfile";
import type { AdminIdentity } from "../auth/adminAccess";

export function mayVerifyPersonnel(identity?: AdminIdentity) {
  // Additional restriction inside the existing organization.read/manage gates.
  return identity?.mode === "cms-session" && identity.role === "admin";
}
const columns: Record<PersonnelField, string> = {
  legalEmploymentStatus: "legal_employment_status",
  personnelGroup: "personnel_group",
  formalPosition: "formal_position",
  academicRank: "academic_rank",
  positionLevel: "position_level"
};
const names = fieldKeys.flatMap((k) => [columns[k], columns[k] + "_state"]);

// ASVS 1.2.4: fixed column allowlist. The unique audit receipt exists only
// for the winning parent CAS, inside the same atomic D1 batch.
export function saveProfile(db: D1Database, id: string, profile: PersonnelProfile, auditId: string) {
  const values = fieldKeys.flatMap((k) => [profile[k].value, profile[k].state]);
  return db
    .prepare(
      `INSERT INTO personnel_profiles (personnel_id,${names.join(",")},publish)
   SELECT ?,${names.map(() => "?").join(",")},? WHERE EXISTS
   (SELECT 1 FROM admin_audit_log WHERE id=? AND entity_id=? AND entity_type='personnel')
   ON CONFLICT(personnel_id) DO UPDATE SET ${names.map((n) => n + "=excluded." + n).join(",")},publish=excluded.publish,review_required=0`
    )
    .bind(id, ...values, Number(profile.publish), auditId, id);
}

export const profileSearch = `EXISTS (SELECT 1 FROM personnel_profiles pf WHERE pf.personnel_id=r.id AND
 (${Object.values(columns)
   .map((c) => `instr(lower(pf.${c}), lower(?)) > 0`)
   .join(" OR ")}))`;

export function readProfile(row: Record<string, unknown>) {
  const profile = {
    ...Object.fromEntries(fieldKeys.map((k) => [k, { value: row[columns[k]], state: row[columns[k] + "_state"] }])),
    publish: row.publish === 1
  };
  if (!isPersonnelProfile(profile)) throw new TypeError("Invalid stored personnel classification");
  return profile;
}

// One indexed lookup per returned person, in the same SELECT and revision.
// Only the admin handler can request the private representation.
export const publicGroupSql =
  "CASE WHEN pf.publish=1 AND pf.review_required=0 THEN coalesce(pf.personnel_group,'') ELSE '' END";
export const publicPositionSql = `CASE WHEN pf.publish=1 AND pf.review_required=0 THEN COALESCE(pf.academic_rank,
        trim(COALESCE(pf.formal_position,'') || ' ' || COALESCE(pf.position_level,'')))
      ELSE '' END`;
export function profileProjection(verify: boolean) {
  const privateFields = verify ? [...names, "publish", "review_required"].map((n) => `'${n}',pf.${n}`) : [];
  return `(SELECT json_object('personnelType',${publicGroupSql},'employmentPosition',${publicPositionSql}
  ${privateFields.length ? "," + privateFields.join(",") : ""}) FROM personnel_profiles pf WHERE pf.personnel_id=r.id) AS profile_json`;
}
export function personnelResponse(item: unknown, identity?: AdminIdentity) {
  const { profile_json, ...legacy } = item as Record<string, unknown>;
  if (typeof profile_json !== "string") return legacy;
  const row = JSON.parse(profile_json) as Record<string, unknown>;
  const publicLabels = { personnelType: row.personnelType, employmentPosition: row.employmentPosition };
  return mayVerifyPersonnel(identity)
    ? { ...legacy, publicLabels, profile: readProfile(row), profileReviewRequired: row.review_required === 1 }
    : { ...legacy, publicLabels };
}
