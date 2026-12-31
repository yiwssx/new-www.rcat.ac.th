// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublicSearchSnapshotContract } from "../src/contracts/publicSearch";
import worker from "../src/index";
import { createArchive } from "./fixtures/achievementArchive";

const path = "https://worker.test/api/public/search";
const archive = "?archive=achievements&pageSize=12&page=";
const fixtures: ReturnType<typeof createArchive>[] = [];
function setup() {
  const fixture = createArchive();
  fixtures.push(fixture);
  return fixture;
}
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.db.close();
  vi.unstubAllGlobals();
});

// Frozen pre-P1-B3 page logic, independent of the new SQL and server ordering.
function legacy(snapshot: PublicSearchSnapshotContract) {
  return snapshot.items
    .filter(
      (item) =>
        item.status === "published" &&
        /achievement|award|รางวัล|ผลงาน|ความสำเร็จ|ความภาคภูมิใจ|ชนะเลิศ|รองชนะเลิศ|เหรียญ/i.test(
          [item.title, item.summary, item.category, ...item.tags].join(" ")
        )
    )
    .sort((a, b) => {
      const left = Date.parse(a.publishAt),
        right = Date.parse(b.publishAt);
      return Number.isFinite(left) && Number.isFinite(right) && left !== right
        ? right - left
        : b.publishAt.localeCompare(a.publishAt) || b.id.localeCompare(a.id);
    });
}
async function comparePages({ env, queries }: ReturnType<typeof setup>) {
  const direct = await worker.fetch(new Request(path), env);
  expect(direct.status).toBe(200);
  const expected = legacy(await direct.json<PublicSearchSnapshotContract>());
  const totalPages = Math.max(1, Math.ceil(expected.length / 12));
  for (const requested of [...Array.from({ length: totalPages }, (_, i) => i + 1), 999999]) {
    queries.length = 0;
    const response = await worker.fetch(new Request(path + archive + requested), env);
    expect(response.status).toBe(200);
    const data = await response.json<PublicSearchSnapshotContract & { archive: string }>();
    expect(data.archive).toBe("achievements");
    const page = Math.min(requested, totalPages);
    expect(data.pagination).toEqual({ page, pageSize: 12, totalPages, totalItems: expected.length });
    expect(data.items).toEqual(expected.slice((page - 1) * 12, page * 12));
    expect(queries.every((q) => q.rows <= 512)).toBe(true);
    expect(queries.filter((q) => q.sql.includes("seo_title")).reduce((n, q) => n + q.rows, 0)).toBe(data.items.length);
  }
  return expected;
}
describe("bounded achievement archive", () => {
  it("matches every full-index page on a 3600-row archive beyond the Candidate byte limit", async () => {
    const fixture = setup();
    fixture.seedLarge();
    const response = await worker.fetch(new Request(path), fixture.env);
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(2 * 1024 * 1024);
    expect((await comparePages(fixture)).length).toBeGreaterThan(250);
  });
  it("resolves boundary ties by legacy date and locale order, including mixed types and decoded string tags", async () => {
    const f = setup();
    const date = "2020-01-01T00:00:00.000Z";
    for (const [i, word] of [
      "aWarD",
      "ACHIEVEMENT",
      "รางวัล",
      "ผลงาน",
      "ความสำเร็จ",
      "ความภาคภูมิใจ",
      "ชนะเลิศ",
      "รองชนะเลิศ",
      "เหรียญ"
    ].entries()) {
      for (const field of ["title", "summary", "category", "tags"]) {
        f.add((i % 2 ? "Z" : "a") + "-" + field + i, date, {
          type: ["news", "page", "announcement", "blog", "program"][i % 5],
          [field]: field === "tags" ? JSON.stringify(["x" + word + "y"]) : "x" + word + "y"
        });
      }
    }
    f.add("offset", "2020-01-01T05:30:00+07:00", { title: "Award" });
    f.add("same", "2020-01-01T07:00:00+07:00", { title: "Award" });
    f.add("blank", "", { tags: '["\\u0061ward"]' });
    for (const [id, tags] of [
      ["object", '{"key":"award"}'],
      ["nested", '[["award"]]'],
      ["malformed", "award"],
      ["plain", "[]"]
    ])
      f.add(id, date, { tags });
    for (const id of ["expired", "deleted", "draft", "org", "future"]) f.add(id, date, { title: "award" });
    f.db.exec(`UPDATE contents SET unpublish_at='2021-01-01' WHERE id='expired';
      UPDATE contents SET deleted_at='2021-01-01' WHERE id='deleted';
      UPDATE contents SET status='draft' WHERE id='draft';
      UPDATE contents SET type='organization' WHERE id='org';
      UPDATE contents SET publish_at='2999-01-01' WHERE id='future'`);
    expect(await comparePages(f)).toHaveLength(39);
  });
  it("resolves a tie larger than one key batch across the start, middle and last partial page", async () => {
    const f = setup();
    for (let i = 0; i < 530; i++) f.add((i % 2 ? "z" : "A") + i, "2020-01-01T07:00:00+07:00", { title: "award" });
    expect(await comparePages(f)).toHaveLength(530);
  });
  it("does not return a withdrawn item between selection and projection", async () => {
    const f = setup();
    f.add("test", "2020-01-01", { title: "award" });
    const db = f.env.DB!;
    const prepare = db.prepare.bind(db);
    vi.spyOn(db, "prepare").mockImplementation((sql) => {
      if (sql.includes("seo_title")) f.db.exec("UPDATE contents SET status='draft'");
      return prepare(sql);
    });
    expect((await worker.fetch(new Request(path + archive + 1), f.env)).status).toBe(500);
  });
  it("returns a real empty page and fails closed on missing or broken D1", async () => {
    const f = setup();
    expect(await comparePages(f)).toEqual([]);
    const request = new Request(path + archive + 1);
    expect((await worker.fetch(request, {})).status).toBe(503);
    f.db.exec("DROP TABLE contents");
    expect((await worker.fetch(request, f.env)).status).toBe(500);
  });
  it("separates the archive from ordinary search, retains first-value behavior and bounds invalid input", async () => {
    const f = setup();
    f.add("x", "2020-01-01", { title: "vegetables" });
    const env = { ...f.env, ENVIRONMENT: "production" };
    const entries = new Map<string, Response>();
    vi.stubGlobal("caches", {
      default: {
        async put(r: Request, v: Response) {
          entries.set(r.url, v.clone());
        },
        async match(r: Request) {
          return entries.get(r.url)?.clone();
        }
      }
    });
    const get = (query: string) => worker.fetch(new Request(path + query), env);
    const normal = "?page=1&pageSize=12";
    expect((await (await get(normal)).json<PublicSearchSnapshotContract>()).items).toHaveLength(1);
    expect((await (await get(archive + 1)).json<PublicSearchSnapshotContract>()).items).toHaveLength(0);
    f.queries.length = 0;
    const equivalent = await get("?q=+&q=ignored&page=01&page=2&pageSize=012&archive=achievements&archive=x");
    expect(equivalent.status).toBe(200);
    expect(equivalent.headers.get("X-RCAT-Public-Cache")).toBe("HIT");
    expect(f.queries).toHaveLength(0);
    expect((await equivalent.json<PublicSearchSnapshotContract>()).items).toHaveLength(0);
    expect((await get(archive + 2)).headers.get("X-RCAT-Public-Cache")).toBe("MISS");
    const repeated = await get(normal + "&archive=achievements&archive=x");
    expect(repeated.headers.get("X-RCAT-Public-Cache")).toBe("HIT");
    expect(repeated.headers.get("Cache-Control")).toBe("public, s-maxage=120");
    expect(
      (await (await get(normal + "&archive=x&archive=achievements")).json<PublicSearchSnapshotContract>()).items
    ).toHaveLength(1);
    for (const invalid of [
      "?archive=achievements",
      archive + "bad",
      archive + "1&q=x",
      "?archive=achievements&page=1&pageSize=100"
    ])
      expect((await get(invalid)).status).toBe(400);
  });
});
