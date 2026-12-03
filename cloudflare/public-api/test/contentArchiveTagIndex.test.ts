// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { URL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  countPublishedContentArchiveRows,
  listPublishedContentArchivePageRows
} from "../src/db/contentArchiveRepository";
import type { Env } from "../src/env";

const migrationDirectory = new URL("../migrations/", import.meta.url);
const tagMigration = "0022_public_content_tag_index.sql";
const databases: DatabaseSync[] = [];

function setup() {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  for (const name of readdirSync(migrationDirectory)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    if (name !== tagMigration) db.exec(readFileSync(new URL(name, migrationDirectory), "utf8"));
  }

  const queries: Array<{ sql: string; bindings: SQLInputValue[] }> = [];
  const DB = {
    prepare(sql: string) {
      return {
        bind(...bindings: SQLInputValue[]) {
          return {
            async all() {
              queries.push({ sql, bindings });
              // Node sqlite treats ?2 as a named binding, D1 accepts positional
              // values. Use numbered placeholders throughout this test adapter.
              let position = 0;
              const positional = sql.replace(/\?(\d+)?/g, (_match, explicit: string | undefined) => {
                if (explicit) return `:$${explicit}`;
                position += 1;
                return `:$${position}`;
              });
              const parameters = Object.fromEntries(bindings.map((value, index) => [`:$${index + 1}`, value]));
              return { results: db.prepare(positional).all(parameters) };
            }
          };
        }
      };
    }
  } as unknown as D1Database;
  const env: Env = { DB, ENVIRONMENT: "test" };
  return { db, env, queries };
}

function applyMigration(db: DatabaseSync) {
  db.exec(readFileSync(new URL(tagMigration, migrationDirectory), "utf8"));
}

function insert(
  db: DatabaseSync,
  id: string,
  tags: string[],
  {
    type = "news",
    status = "published",
    category = "กิจกรรม, รางวัล",
    deleted = "",
    published = "2026-01-01T00:00:00Z",
    unpublished = ""
  } = {}
) {
  db.prepare(
    `INSERT INTO contents (id, slug, type, status, title, tags_json, category, publish_at, unpublish_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, id, type, status, id, JSON.stringify(tags), category, published, unpublished, published, deleted);
}

async function ids(env: Env, tag: string, category?: string, type = "news", offset = 0, limit = 100) {
  const rows = await listPublishedContentArchivePageRows(env, type, { tag, category }, { offset, limit });
  return rows.map((row) => row.id);
}

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  vi.useRealTimers();
});

describe("indexed public content archive", () => {
  it("backfills existing rows, keeps exact literal and ASCII-insensitive tags, excludes invisible records, and retains ordering/pagination", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T00:00:00Z"));
    const { db, env } = setup();
    insert(db, "old", ["Award", "award", "รางวัล", "a%_b", 'a"b', "a\\b"]);
    insert(db, "new", ["AWARD", "รางวัล"], { published: "2026-02-01T00:00:00Z" });
    insert(db, "substring", ["awards", "aXXb"]);
    insert(db, "future", ["award"], { published: "2027-01-01T00:00:00Z" });
    insert(db, "expired", ["award"], { unpublished: "2026-11-01T00:00:00Z" });
    insert(db, "draft", ["award"], { status: "draft" });
    insert(db, "deleted", ["award"], { deleted: "2026-03-01T00:00:00Z" });
    insert(db, "blog", ["award"], { type: "blog" });
    applyMigration(db);

    expect(await ids(env, "award")).toEqual(["new", "old"]);
    expect(await ids(env, "Award", "รางวัล", "news", 1, 1)).toEqual(["old"]);
    expect(await countPublishedContentArchiveRows(env, "news", { tag: "AWARD" })).toBe(2);
    expect(await ids(env, "awards")).toEqual(["substring"]);
    expect(await ids(env, "รางวัล")).toEqual(["new", "old"]);
    expect(await ids(env, "a%_b")).toEqual(["old"]);
    expect(await ids(env, 'a"b')).toEqual(["old"]);
    expect(await ids(env, "a\\b")).toEqual(["old"]);
    expect(await ids(env, "award", undefined, "blog")).toEqual(["blog"]);
    expect(await ids(env, "award", "unknown")).toEqual([]);
  });

  it("keeps index membership synchronized for editor, bulk SQL, lifecycle and restore-style writes", async () => {
    const { db, env } = setup();
    insert(db, "draft", ["alpha"], { status: "draft" });
    applyMigration(db);
    expect(await ids(env, "alpha")).toEqual([]);
    db.exec("UPDATE contents SET status = 'published' WHERE id = 'draft'");
    expect(await ids(env, "alpha")).toEqual(["draft"]);
    db.prepare("UPDATE contents SET tags_json = ? WHERE id = 'draft'").run(JSON.stringify(["beta", "BETA"]));
    expect(await ids(env, "alpha")).toEqual([]);
    expect(await ids(env, "beta")).toEqual(["draft"]);
    db.exec("UPDATE contents SET view_count = 5 WHERE id = 'draft'");
    expect(await ids(env, "beta")).toEqual(["draft"]);
    db.exec("UPDATE contents SET type = 'blog' WHERE id = 'draft'");
    expect(await ids(env, "beta")).toEqual([]);
    expect(await ids(env, "beta", undefined, "blog")).toEqual(["draft"]);
    db.exec("UPDATE contents SET deleted_at = '2026-03-01' WHERE id = 'draft'");
    expect(await ids(env, "beta", undefined, "blog")).toEqual([]);
    db.exec("UPDATE contents SET deleted_at = '' WHERE id = 'draft'");
    expect(await ids(env, "beta", undefined, "blog")).toEqual(["draft"]);
    db.exec("DELETE FROM contents WHERE id = 'draft'");
    expect(db.prepare("SELECT COUNT(*) AS count FROM content_archive_tags").get()?.count).toBe(0);
    insert(db, "bulk", ["new"]);
    expect(await ids(env, "new")).toEqual(["bulk"]);
  });

  it("ignores malformed JSON and treats very long multibyte input as a bounded literal", async () => {
    const { db, env } = setup();
    insert(db, "valid", ["ก".repeat(120)], { category: "ข".repeat(120) });
    insert(db, "malformed", []);
    db.prepare("UPDATE contents SET tags_json = ? WHERE id = 'malformed'").run("invalid");
    applyMigration(db);
    expect(await ids(env, "ก".repeat(180), "ข".repeat(180))).toEqual(["valid"]);
    expect(await ids(env, "invalid")).toEqual([]);
    db.prepare("UPDATE contents SET tags_json = ? WHERE id = 'valid'").run('{"tag":"error"}');
    expect(await ids(env, "ก".repeat(120))).toEqual([]);
    expect(await countPublishedContentArchiveRows(env, "news", { category: "ข".repeat(180) })).toBe(1);
  });

  it("starts both count and page at the selective tag/type primary key, not a contents scan", async () => {
    const { db, env, queries } = setup();
    for (let i = 0; i < 1500; i += 1) insert(db, `row-${i}`, [i < 3 ? "rare" : "other"]);
    applyMigration(db);
    expect(await countPublishedContentArchiveRows(env, "news", { tag: "rare" })).toBe(3);
    expect(await ids(env, "rare")).toHaveLength(3);
    for (const { sql, bindings } of queries) {
      let position = 0;
      const positional = sql.replace(/\?(\d+)?/g, (_match, explicit: string | undefined) =>
        explicit ? `:$${explicit}` : `:$${++position}`
      );
      const parameters = Object.fromEntries(bindings.map((value, index) => [`:$${index + 1}`, value]));
      const plan = db
        .prepare(`EXPLAIN QUERY PLAN ${positional}`)
        .all(parameters)
        .map((row) => String(row.detail));
      expect(plan[0]).toMatch(/SEARCH content_archive_tags USING PRIMARY KEY \(tag_key=\? AND content_type=\?\)/);
      expect(plan[1]).toMatch(/SEARCH contents USING INDEX .*\(id=\?\)/);
      expect(plan.join("\n")).not.toMatch(/SCAN contents/);
    }
  });
});
