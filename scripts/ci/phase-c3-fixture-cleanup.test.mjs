// @vitest-environment node

import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { buildPhaseC3CleanupQueries } from "./phase-c3-fixture-cleanup.mjs";

const fixture = {
  userId: "phase-c3-qa-123-1",
  username: "phasec3_123_1",
  email: "phase-c3-123-1@qa.invalid",
  slug: "phase-c3-qa-123-1",
  title: "Phase C3 QA 123-1",
  actor: "phase-c3-field"
};
const { cleanupSql, verifySql } = buildPhaseC3CleanupQueries(fixture);

function withDatabase(callback) {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE app_admin_users (
        id TEXT PRIMARY KEY, email TEXT, username TEXT, created_by TEXT, role TEXT, is_root INTEGER
      );
      CREATE TABLE admin_credentials (user_id TEXT REFERENCES app_admin_users(id) ON DELETE CASCADE);
      CREATE TABLE admin_sessions (user_id TEXT REFERENCES app_admin_users(id) ON DELETE CASCADE);
      CREATE TABLE contents (id TEXT PRIMARY KEY, slug TEXT, title TEXT, created_by TEXT, deleted_at TEXT);
    `);
    callback(db);
  } finally {
    db.close();
  }
}

function counts(db) {
  return { ...db.prepare(verifySql).get() };
}
function addUser(db, changes = {}) {
  const user = {
    id: fixture.userId,
    email: fixture.email,
    username: fixture.username,
    createdBy: fixture.actor,
    role: "editor",
    isRoot: 0,
    ...changes
  };
  db.prepare("INSERT INTO app_admin_users VALUES (?, ?, ?, ?, ?, ?)").run(...Object.values(user));
}
function addContent(db, changes = {}) {
  const content = {
    id: "content-123",
    slug: fixture.slug,
    title: fixture.title,
    createdBy: fixture.email,
    deletedAt: "",
    ...changes
  };
  db.prepare("INSERT INTO contents VALUES (?, ?, ?, ?, ?)").run(...Object.values(content));
}
const empty = { qa_user_count: 0, qa_credential_count: 0, qa_session_count: 0, qa_content_count: 0 };

describe("Phase C3 run-owned cleanup SQL in isolated SQLite", () => {
  it("cleans the exact run-owned active row, disposable user, credentials and session", () => {
    withDatabase((db) => {
      expect(counts(db)).toEqual(empty);
      addUser(db);
      db.prepare("INSERT INTO admin_credentials VALUES (?)").run(fixture.userId);
      db.prepare("INSERT INTO admin_sessions VALUES (?)").run(fixture.userId);
      addContent(db);
      addContent(db, { id: "foreign", slug: "other", createdBy: "someone@example.invalid" });
      expect(counts(db)).toEqual({
        qa_user_count: 1,
        qa_credential_count: 1,
        qa_session_count: 1,
        qa_content_count: 1
      });
      db.exec(cleanupSql);
      expect(counts(db)).toEqual(empty);
      expect(
        db
          .prepare("SELECT id FROM contents")
          .all()
          .map((row) => row.id)
      ).toEqual(["foreign"]);
    });
  });

  it("counts and cleans the tombstone produced by the actual CMS soft-delete convention", () => {
    withDatabase((db) => {
      addContent(db);
      db.prepare("UPDATE contents SET slug = '__deleted__:' || id, deleted_at = ? WHERE id = ?").run(
        "2026-01-01",
        "content-123"
      );
      expect(counts(db).qa_content_count).toBe(1);
      db.exec(cleanupSql);
      expect(counts(db)).toEqual(empty);
    });
  });

  it("detects but preserves a foreign row with the exact slug and conflicting identity", () => {
    withDatabase((db) => {
      addUser(db, { id: "foreign", email: fixture.email.toUpperCase(), createdBy: "other" });
      addContent(db, { createdBy: "someone@example.invalid" });
      expect(counts(db)).toEqual({ ...empty, qa_user_count: 1, qa_content_count: 1 });
      // Even if the guarded cleanup were invoked, the ownership predicates fail closed.
      db.exec(cleanupSql);
      expect(counts(db)).toEqual({ ...empty, qa_user_count: 1, qa_content_count: 1 });
    });
  });

  it("preserves an unexpected owned record or changed privileged user and reports nonzero counts", () => {
    withDatabase((db) => {
      addUser(db, { role: "admin" });
      addContent(db, { title: "Unexpected title", slug: "different" });
      addContent(db, { id: "foreign", slug: "__deleted__:foreign", createdBy: "other", deletedAt: "2026-01-01" });
      db.exec(cleanupSql);
      expect(counts(db)).toEqual({ ...empty, qa_user_count: 1, qa_content_count: 1 });
      expect(db.prepare("SELECT COUNT(*) AS n FROM contents").get().n).toBe(2);
    });
  });

  it("does not treat a tombstone-shaped slug with no deleted timestamp as owned cleanup", () => {
    withDatabase((db) => {
      addContent(db, { slug: "__deleted__:content-123" });
      db.exec(cleanupSql);
      expect(counts(db).qa_content_count).toBe(1);
    });
  });
});
