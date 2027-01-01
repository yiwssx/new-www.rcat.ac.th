// @vitest-environment node
import {
  buildRecoveryUpsertSql,
  planRecoveryBatches,
  reviewedRecoveryProfile
} from "../src/routes/adminBackupRecovery";
import { handleAdminOrganizationDelete } from "../src/routes/adminOrganizationDelete";
import { deleteAuditedOrganizationEntity } from "../src/db/organizationDeleteRepository";
import { getAdminPersonnelById, updateAuditedPersonnelRow } from "../src/db/organizationAdminRepository";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { URL } from "node:url";
import { afterEach, beforeEach, it, expect } from "vitest";
import type { AdminIdentity } from "../src/auth/adminAccess";
import type { Env } from "../src/env";
import { handleAdminOrganizationWrite } from "../src/routes/adminOrganizationWrite";
import { handleAdminOrganizationRead } from "../src/routes/adminOrganization";
import { readPublishedOrganization } from "../src/db/organizationReadRepository";

const folder = new URL("../migrations/", import.meta.url);
const migration = () => readFileSync(new URL("0024_personnel_profiles.sql", folder), "utf8");
let db: DatabaseSync;
let env: Env;
const admin = { actor: "fixture", mode: "cms-session", role: "admin" } as AdminIdentity;
const editor = { ...admin, role: "editor" } as AdminIdentity;
const verified = (value: string) => ({ state: "verified" as const, value });
const profile = {
  legalEmploymentStatus: verified("ข้าราชการครูและบุคลากรทางการศึกษา"),
  personnelGroup: verified("ครู"),
  formalPosition: verified("ครู"),
  academicRank: verified("ครูชำนาญการพิเศษ"),
  positionLevel: { state: "not_applicable" as const, value: null },
  publish: true
};
const path = ["organization", "personnel", "sample"];
function patch(value: unknown, revision = 0, who = admin) {
  return handleAdminOrganizationWrite(
    new Request("https://local.invalid/", {
      method: "PATCH",
      headers: { "X-RCAT-Expected-Revision": String(revision) },
      body: JSON.stringify(value)
    }),
    env,
    path,
    who
  );
}
beforeEach(() => {
  db = new DatabaseSync(":memory:");
  for (const f of readdirSync(folder)
    .filter((f) => f.endsWith(".sql") && f < "0024")
    .sort())
    db.exec(readFileSync(new URL(f, folder), "utf8"));
  db.exec(`INSERT INTO contents(id,slug,title,type,status) VALUES ('unit','unit','Unit','organization','published');
 INSERT INTO organization_units(content_id,unit_kind) VALUES ('unit','work');
 INSERT INTO personnel(id,display_name,personnel_type,employment_position) VALUES ('sample','Synthetic','staff','legacy');
 INSERT INTO organization_positions(id,unit_content_id,title) VALUES ('a','unit','A'),('b','unit','B');
 INSERT INTO organization_assignments(id,personnel_id,position_id) VALUES ('x','sample','a'),('y','sample','b');`);
  env = { DB: sqliteD1() };
});
afterEach(() => db.close());
it("migrates twice without rewriting the old model or inferring HR status", () => {
  const snapshot = () =>
    ["personnel", "organization_assignments", "organization_units", "organization_positions"].map((t) =>
      db.prepare("SELECT * FROM " + t).all()
    );
  const before = snapshot();
  db.exec(migration());
  db.exec(migration());
  expect(snapshot()).toEqual(before);
  expect(db.prepare("SELECT * FROM personnel_profiles").all()).toEqual([]);
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});
it("limits verification to authorized sessions", async () => {
  expect((await patch({ profile }, 0, editor))?.status).toBe(403);
});
it("applies one revision and exposes only the authorized presentation in both roles", async () => {
  db.exec(migration());
  const response = await patch({ profile });
  expect(response?.status).toBe(200);
  expect((await patch({ profile: { ...profile, publish: false } }))?.status).toBe(409);
  const data = await readPublishedOrganization(env);
  expect(data.positions).toHaveLength(2);
  for (const p of data.positions)
    expect(p.assignments[0].person).toMatchObject({ personnelType: "ครู", employmentPosition: "ครูชำนาญการพิเศษ" });
  expect(JSON.stringify(data)).not.toContain("ข้าราชการ");
  const audits = db.prepare("SELECT metadata_json FROM admin_audit_log WHERE entity_type='personnel'").all();
  expect(audits).toHaveLength(1);
  expect(JSON.stringify(audits)).not.toContain("ชำนาญ");
  expect(db.prepare("SELECT employment_position,revision FROM personnel").get()).toEqual({
    employment_position: "legacy",
    revision: 1
  });
  expect((await patch({ displayName: "Renamed" }, 1, editor))?.status).toBe(200);
  expect((await readPublishedOrganization(env)).positions[0].assignments[0].person.employmentPosition).toBe("");
});
function sqliteD1(): D1Database {
  return {
    prepare(query: string) {
      let values: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          values = args;
          return this;
        },
        async all() {
          return { success: true, results: db.prepare(query).all(...(values as never[])) };
        },
        async run() {
          // D1 counts trigger and cascading FK writes as well as the parent row.
          const count = () => Number(db.prepare("SELECT total_changes() AS n").get()?.n);
          const before = count();
          const results = db.prepare(query).all(...(values as never[]));
          return { success: true, results, meta: { changes: count() - before } };
        },
        async first<T>() {
          return (db.prepare(query).get(...(values as never[])) ?? null) as T | null;
        }
      };
    },
    async batch(statements: { run: () => Promise<unknown> }[]) {
      db.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  } as unknown as D1Database;
}

it("separates private admin search and DTOs from the editor and omits unapproved labels", async () => {
  db.exec(migration());
  expect((await patch({ profile: { ...profile, publish: false } }))?.status).toBe(200);
  const get = async (who: AdminIdentity, query: string, segments = path.slice(0, 2)) => {
    const r = await handleAdminOrganizationRead(new Request("https://local.invalid/?" + query), env, segments, who);
    expect(r?.headers.get("Cache-Control")).toBe("no-store");
    return r!.json<{ item: Record<string, unknown>; items: Record<string, unknown>[]; total: number }>();
  };
  const search = "includeTotal=1&search=" + encodeURIComponent("ข้าราชการ");
  expect((await get(admin, search)).items[0].profile).toEqual({ ...profile, publish: false });
  expect((await get(editor, search)).total).toBe(0);
  expect((await get(editor, "", path)).item).not.toHaveProperty("profile");
  expect((await get(admin, "", path)).item.profile).toBeDefined();
  expect((await get(admin, "")).items[0].profile).toBeDefined();
  const data = await readPublishedOrganization(env, "unit");
  expect(data.positions[0].assignments[0].person).toMatchObject({ employmentPosition: "", personnelType: "" });
  expect(JSON.stringify(data)).not.toContain("legacy");
});
it("rolls back profile, parent and receipt together and rejects null or contradictory facts", async () => {
  db.exec(migration());
  for (const bad of [
    null,
    { ...profile, foo: 1 },
    { ...profile, formalPosition: verified("ครูผู้ช่วย") },
    { ...profile, personnelGroup: { state: "unknown", value: "ครู" } }
  ]) {
    expect((await patch({ profile: bad }))?.status).toBe(400);
  }
  db.exec(
    "CREATE TRIGGER test_abort BEFORE INSERT ON personnel_profiles BEGIN SELECT RAISE(ABORT,'synthetic rollback'); END;"
  );
  await expect(patch({ profile })).rejects.toThrow("synthetic rollback");
  expect(db.prepare("SELECT revision FROM personnel").get()?.revision).toBe(0);
  expect(db.prepare("SELECT count(*) n FROM admin_audit_log WHERE entity_type='personnel'").get()?.n).toBe(0);
});
it("creates a private record, leaves roles alone and suspends publication on deactivation", async () => {
  db.exec(migration());
  const post = (who: AdminIdentity) =>
    handleAdminOrganizationWrite(
      new Request("https://local.invalid/", {
        method: "POST",
        body: JSON.stringify({ displayName: "Synthetic", profile: { ...profile, publish: false } })
      }),
      env,
      path.slice(0, 2),
      who
    );
  expect((await post(editor))?.status).toBe(403);
  expect((await post(admin))?.status).toBe(201);
  expect(db.prepare("SELECT publish FROM personnel_profiles").all()).toEqual([{ publish: 0 }]);
  expect((await patch({ profile }))?.status).toBe(200);
  expect((await patch({ active: false }, 1, editor))?.status).toBe(200);
  db.exec(migration());
  expect(
    db.prepare("SELECT publish,review_required FROM personnel_profiles WHERE personnel_id='sample'").get()
  ).toEqual({ publish: 0, review_required: 1 });
  expect((await readPublishedOrganization(env)).positions.flatMap((p) => p.assignments)).toHaveLength(0);
  expect(db.prepare("SELECT count(*) n FROM organization_assignments").get()?.n).toBe(2);
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});
it("guards the profile on a lost compare-and-swap and a repeated backup replay", async () => {
  db.exec(migration());
  const stale = await getAdminPersonnelById(env, "sample");
  expect((await patch({ profile }))?.status).toBe(200);
  const result = await updateAuditedPersonnelRow(env, stale!, 0, admin.actor, ["profile"], {
    ...profile,
    publish: false,
    academicRank: verified("ครูเชี่ยวชาญ")
  });
  expect(result).toBe(false);
  const snapshot = db.prepare("SELECT * FROM personnel_profiles").get()!;
  expect(snapshot).toMatchObject({ academic_rank: "ครูชำนาญการพิเศษ", publish: 1 });
  expect(() => reviewedRecoveryProfile(snapshot, new Set())).toThrow(/requires personnel/);
  const safe = reviewedRecoveryProfile(snapshot, new Set(["sample"]));
  const parent = db.prepare("SELECT * FROM personnel").get()!;
  for (let i = 0; i < 2; i++) {
    db.prepare(buildRecoveryUpsertSql("personnel", Object.keys(parent), ["id"])).run(...Object.values(parent));
    db.prepare(buildRecoveryUpsertSql("personnel_profiles", Object.keys(safe), ["personnel_id"])).run(
      ...(Object.values(safe) as never[])
    );
  }
  expect(db.prepare("SELECT revision,employment_position FROM personnel").get()).toEqual({
    revision: 3,
    employment_position: "legacy"
  });
  expect(db.prepare("SELECT * FROM personnel_profiles").get()).toEqual({ ...snapshot, publish: 0, review_required: 1 });
  expect((await readPublishedOrganization(env)).positions[0].assignments[0].person.employmentPosition).toBe("");
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});

it("keeps restore parent and profile revision atomic at the 100-statement boundary", async () => {
  db.exec(migration());
  expect((await patch({ profile }))?.status).toBe(200);
  const parent = db.prepare("SELECT * FROM personnel").get()!;
  const stored = db.prepare("SELECT * FROM personnel_profiles").get()!;
  const safe = reviewedRecoveryProfile(stored, new Set(["sample"]));
  const d1 = env.DB!;
  const groups = planRecoveryBatches([
    ...Array.from({ length: 99 }, () => ({
      table: "contents" as const,
      statement: d1.prepare("SELECT 1")
    })),
    {
      table: "personnel" as const,
      personnelId: "sample",
      statement: d1
        .prepare(buildRecoveryUpsertSql("personnel", Object.keys(parent), ["id"]))
        .bind(...Object.values(parent))
    },
    {
      table: "personnel_profiles" as const,
      personnelId: "sample",
      statement: d1
        .prepare(buildRecoveryUpsertSql("personnel_profiles", Object.keys(safe), ["personnel_id"]))
        .bind(...Object.values(safe))
    }
  ]);
  expect(groups.map((group) => group.length)).toEqual([99, 2]);
  await d1.batch(groups[0]);
  db.exec(
    "CREATE TRIGGER test_restore_abort BEFORE UPDATE ON personnel_profiles BEGIN SELECT RAISE(ABORT,'restore rollback'); END;"
  );
  await expect(d1.batch(groups[1])).rejects.toThrow("restore rollback");
  expect(db.prepare("SELECT * FROM personnel").get()).toEqual(parent);
  expect(db.prepare("SELECT * FROM personnel_profiles").get()).toEqual(stored);
  db.exec("DROP TRIGGER test_restore_abort;");
  await d1.batch(groups[1]);
  expect(db.prepare("SELECT revision FROM personnel").get()?.revision).toBe(2);
  expect(db.prepare("SELECT * FROM personnel_profiles").get()).toEqual({ ...stored, publish: 0, review_required: 1 });
  expect((await patch({ profile }, 1))?.status).toBe(409);
  expect((await patch({ profile }, 2))?.status).toBe(200);
  expect(db.prepare("SELECT revision FROM personnel").get()?.revision).toBe(3);
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});

it("confirms only the intended parent when a dependent profile is also removed", async () => {
  db.exec(migration());
  db.exec(
    "INSERT INTO personnel(id,display_name) VALUES('unassigned','Synthetic'); INSERT INTO personnel_profiles(personnel_id) VALUES('unassigned');"
  );
  const denied = await handleAdminOrganizationDelete(
    new Request("https://local.invalid/", { method: "DELETE", headers: { "X-RCAT-Expected-Revision": "0" } }),
    env,
    ["organization", "personnel", "unassigned"],
    editor
  );
  expect(denied?.status).toBe(403);
  const remove = (rev: number) =>
    deleteAuditedOrganizationEntity(env, "personnel", "unassigned", rev, admin.actor, new Date().toISOString());
  expect(await remove(1)).toBe(false);
  expect(await remove(0)).toBe(true);
  expect(await remove(0)).toBe(false);
  expect(db.prepare("SELECT count(*) n FROM personnel_profiles").get()?.n).toBe(0);
  expect(db.prepare("SELECT count(*) n FROM organization_assignments").get()?.n).toBe(2);
  expect(db.prepare("SELECT count(*) n FROM admin_audit_log WHERE entity_type='personnel'").get()?.n).toBe(1);
});
