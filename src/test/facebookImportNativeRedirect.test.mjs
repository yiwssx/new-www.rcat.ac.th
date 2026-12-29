// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

describe("Facebook Import pinned Workers native redirect compatibility", () => {
  it("reproduces the old unsupported mode and confirms manual mode at the reviewed date", async () => {
    const config = readFileSync("cloudflare/public-api/wrangler.toml", "utf8");
    const date = config.match(/^compatibility_date = "([^"]+)"$/m)?.[1];
    expect(date).toBe("2026-05-27");
    // Resolve the exact transitive runtime used by the reviewed, locked Wrangler dependency.
    const { Miniflare, convertV4MiniflareOptions } = createRequire(require.resolve("wrangler/package.json"))(
      "miniflare"
    );
    const mf = new Miniflare(
      await convertV4MiniflareOptions({
        modules: true,
        compatibilityDate: date,
        script: `export default { async fetch() {
        const result = {};
        for (const mode of ["error", "manual"]) {
          try {
            result[mode] = new Request("https://fixture.example", { redirect: mode }).redirect;
          } catch (error) {
            result[mode] = error.name;
          }
        }
        return Response.json(result);
      } }`
      })
    );
    try {
      const response = await mf.dispatchFetch("http://localhost/");
      expect(await response.json()).toEqual({ error: "TypeError", manual: "manual" });
    } finally {
      await mf.dispose();
    }
  }, 45000);
  it("uses exact RETURNING row identity despite D1 trigger-inclusive changes", async () => {
    const { Miniflare, convertV4MiniflareOptions } = createRequire(require.resolve("wrangler/package.json"))(
      "miniflare"
    );
    const mf = new Miniflare(
      await convertV4MiniflareOptions({
        modules: true,
        compatibilityDate: "2026-05-27",
        script: 'export default { fetch() { return new Response("OK"); } }',
        d1Databases: ["DB"],
        d1Persist: false
      })
    );
    try {
      const db = await mf.getD1Database("DB");
      for (const sql of [
        "CREATE TABLE contents(id TEXT PRIMARY KEY, slug TEXT, revision INTEGER)",
        "CREATE TABLE audit(id TEXT)",
        "CREATE TABLE revisions(id TEXT)",
        "CREATE TRIGGER audit_in AFTER INSERT ON contents BEGIN INSERT INTO audit VALUES(new.id); END",
        "CREATE TRIGGER rev_in AFTER INSERT ON contents BEGIN INSERT INTO revisions VALUES(new.id); END"
      ]) {
        await db.prepare(sql).run();
      }
      const insert =
        "INSERT INTO contents SELECT 'fixture-id', 'fixture-slug', 1 WHERE NOT EXISTS(SELECT 1 FROM contents WHERE id='fixture-id') RETURNING id,slug,revision";
      const [created] = await db.batch([db.prepare(insert)]);
      expect(created.meta.changes).toBe(3);
      expect(created.results).toEqual([{ id: "fixture-id", slug: "fixture-slug", revision: 1 }]);
      const [duplicate] = await db.batch([db.prepare(insert)]);
      expect(duplicate.meta.changes).toBe(0);
      expect(duplicate.results).toEqual([]);
      const counts = await Promise.all([
        db.prepare("SELECT count(*) AS n FROM contents").first("n"),
        db.prepare("SELECT count(*) AS n FROM audit").first("n"),
        db.prepare("SELECT count(*) AS n FROM revisions").first("n")
      ]);
      expect(counts).toEqual([1, 1, 1]);
    } finally {
      await mf.dispose();
    }
  }, 45000);
});
