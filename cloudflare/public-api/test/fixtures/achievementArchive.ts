import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { URL } from "node:url";
import type { Env } from "../../src/env";

export function createArchive() {
  const db = new DatabaseSync(":memory:");
  const migrations = new URL("../../migrations/", import.meta.url);
  for (const name of readdirSync(migrations)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync(new URL(name, migrations), "utf8"));
  }
  const queries: { sql: string; rows: number }[] = [];
  function prepare(sql: string, bindings: SQLInputValue[] = []) {
    return {
      bind: (...args: SQLInputValue[]) => prepare(sql, args),
      async all() {
        const results = db.prepare(sql).all(...bindings);
        queries.push({ sql, rows: results.length });
        return { success: true, results };
      }
    };
  }
  const env: Env = { ENVIRONMENT: "test", DB: { prepare } as unknown as D1Database };
  const insert = db.prepare(`INSERT INTO contents
    (id,slug,type,status,title,summary,category,tags_json,publish_at,updated_at,body_snapshot)
    VALUES (?,?,?,'published',?,?,?,?,?,?,'award in body only')`);
  function add(
    id: string,
    date: string,
    fields: { title?: string; summary?: string; category?: string; tags?: string; type?: string } = {}
  ) {
    insert.run(
      id,
      id,
      fields.type ?? "news",
      fields.title ?? id,
      fields.summary ?? "",
      fields.category ?? "",
      fields.tags ?? "[]",
      date,
      date
    );
  }
  function seedLarge() {
    db.exec("BEGIN");
    for (let i = 0; i < 3600; i++) {
      const type = i < 2925 ? "news" : ["announcement", "blog", "page", "program"][i % 4];
      add("item-" + i, new Date(Date.UTC(2020, 0, 1, 0, Math.floor(i / 3) * 60)).toISOString(), {
        type,
        title: "ข่าวกิจกรรมนักศึกษา ประจำสัปดาห์ " + i,
        summary: "นักศึกษาเข้าร่วมกิจกรรมการเรียนรู้ด้านการเกษตรและเทคโนโลยีร่วมกับชุมชน ".repeat(2),
        category: i % 19 === 0 ? "ผลงานดีเด่น" : "ข่าวทั่วไป",
        tags: i % 31 === 0 ? '["Student Award"]' : '["เกษตร","กิจกรรม"]'
      });
    }
    db.exec("COMMIT");
  }
  return { db, env, queries, add, seedLarge };
}
