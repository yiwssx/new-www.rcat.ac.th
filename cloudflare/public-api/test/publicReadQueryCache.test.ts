// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { URL } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import worker from "../src/index";
import { invalidatePublicReadCacheAfterAdminMutation } from "../src/publicReadCacheInvalidation";

const db = new DatabaseSync(":memory:");
const origin = "https://worker.test";
let reads = 0;

function prepare(sql: string, bindings: SQLInputValue[] = []) {
  return {
    bind: (...values: SQLInputValue[]) => prepare(sql, values),
    async all() {
      reads++;
      return { results: db.prepare(sql).all(...bindings) };
    },
    async first() {
      reads++;
      return db.prepare(sql).get(...bindings) ?? null;
    }
  };
}

const env: Env = { ENVIRONMENT: "production", DB: { prepare } as unknown as D1Database };

beforeAll(() => {
  const migrations = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(migrations)
    .filter((file) => file.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  db.exec(`
    INSERT INTO contents (id, slug, type, status, title, category, tags_json, publish_at) VALUES
      ('n1','rice','news','published','Rice seed','crops','["ข้าว"]','2026-01-01'),
      ('n2','tea','news','published','Tea seed','crops','["tea"]','2026-01-02'),
      ('a1','notice','announcement','published','Notice','','[]','2026-01-01'),
      ('p1','first','page','published','First','','[]','2026-01-01'),
      ('p2','second','page','published','Second','','[]','2026-01-02');
    INSERT INTO content_revisions (id, content_id, revision, snapshot_json, created_at)
      VALUES ('old','n1',1,'{"slug":"old-notice","type":"announcement"}','2026-01-01');
    PRAGMA query_only=ON;
  `);
});
afterAll(() => db.close());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-13T10:00:00Z"));
  const entries = new Map<string, Response>();
  const key = (r: Request) => [r.method, r.url, r.headers.get("Accept")].join(" ");
  vi.stubGlobal("caches", {
    default: {
      async match(request: Request) {
        return entries.get(key(request))?.clone();
      },
      async put(request: Request, response: Response) {
        entries.set(key(request), response.clone());
      },
      async delete(request: Request) {
        return entries.delete(key(request));
      }
    }
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function get(path: string, expected: "BYPASS" | "HIT" | "MISS", host = origin) {
  const request = new Request(host + "/api/public/" + path);
  const originalUrl = request.url;
  const pending: Promise<unknown>[] = [];
  const context = { waitUntil: (task: Promise<unknown>) => pending.push(task) } as unknown as ExecutionContext;
  const before = reads;
  const response = await worker.fetch(request, expected === "BYPASS" ? { ...env, ENVIRONMENT: "test" } : env, context);
  await Promise.all(pending);
  expect(request.url).toBe(originalUrl);
  expect(response.status).toBe(200);
  expect(response.headers.get("X-RCAT-Public-Cache"), path).toBe(expected);
  if (expected === "HIT") {
    expect(reads).toBe(before);
    expect(response.headers.get("Cache-Control")).toBe(`public, s-maxage=${path.startsWith("search") ? 120 : 300}`);
  } else {
    expect(reads).toBeGreaterThan(before);
  }
  return response.json();
}

describe("public query cache keys", () => {
  it.each([
    ["search?q=Rice+seed&page=1&pageSize=2", "search?pageSize=2&%71=Rice%20seed&q=Tea&page=1&page=2&extra=1"],
    ["search?q=A%2BB%26x%3Dy", "search?ignore=1&q=A%2bB%26x%3dy"],
    ["search?q=&page=bad", "search?page=bad&page=1&q=&q=Tea"],
    [
      "content?kind=news&tag=ข้าว&category=crops",
      "content?category=crops&tag=ข้าว&tag=tea&kind=news&kind=blog&pagesPage=2"
    ],
    [
      "content?kind=announcements&pagesPage=2&pagesPageSize=1",
      "content?pagesPageSize=1&pagesPage=2&pagesPage=1&kind=announcements&x=y"
    ]
  ])("reuses %s only when the direct handlers agree", async (canonical, variant) => {
    const expected = await get(canonical, "BYPASS");
    expect(await get(variant, "BYPASS")).toEqual(expected);
    expect(await get(variant, "MISS")).toEqual(expected);
    expect(await get(canonical, "HIT")).toEqual(expected);
    for (const host of ["http://worker.test", "https://worker.test:8443", "https://other.test"]) {
      await get(canonical, "MISS", host);
    }
  });

  it.each([
    ["search?q=Rice&q=Tea", "search?q=Tea&q=Rice", "search?q=rice", "search?q=Rice+seed", "search?q=Rice%2Bseed"],
    ["search", "search?q=", "search?q=Tea", "search?q=Tea%26page%3D1", "search?q=Tea&page=1"],
    [
      "search?q=seed",
      "search?q=seed&page=",
      "search?q=seed&page=invalid",
      "search?q=seed&page=1",
      "search?q=seed&page=1&pageSize=invalid"
    ],
    ["content", "content?page=1", "content?page=bad", "content?page=1&pageSize=2", "content?page=1&pageSize=1"],
    ["content?tag=tea&tag=ข้าว", "content?tag=ข้าว&tag=tea", "content?category=tea", "content?category=crops"],
    [
      "content?kind=+ANNOUNCEMENTS+&pagesPage=1&pagesPageSize=1",
      "content?kind=+ANNOUNCEMENTS+&pagesPage=2&pagesPageSize=1",
      "content?kind=+ANNOUNCEMENTS+&pagesPage=1&pagesPageSize=2"
    ]
  ])("keeps distinct inputs separate starting with %s", async (...paths) => {
    for (const path of paths) expect(await get(path, "MISS")).toEqual(await get(path, "BYPASS"));
    for (const path of paths) expect(await get(path, "HIT")).toEqual(await get(path, "BYPASS"));
  });

  it("does not reuse a valid kind for an invalid first value or store the error", async () => {
    await get("content?kind=news&kind=invalid", "MISS");
    for (const query of ["kind=invalid&kind=news", "kind=invalid"]) {
      const response = await worker.fetch(new Request(origin + "/api/public/content?" + query), env);
      expect(response.status).toBe(400);
      expect(response.headers.get("X-RCAT-Public-Cache")).toBe("MISS");
    }
    await get("content?kind=news&kind=invalid", "HIT");
  });

  it("invalidates existing local targets for current and previous kinds after a successful mutation", async () => {
    const targets = [
      "search?tracking=1",
      "content?unknown=1",
      "content?pageSize=12&kind=news&page=1",
      "content?pagesPage=1&kind=announcements&pagesPageSize=12"
    ];
    for (const path of targets) await get(path, "MISS");
    await get("search?q=Rice", "MISS");
    await get(targets[0], "MISS", "https://other.test");
    const mutation = new Request(origin + "/api/admin/content/n1", { method: "PATCH" });
    await invalidatePublicReadCacheAfterAdminMutation(mutation, env, new Response(null, { status: 403 }));
    for (const path of targets) await get(path, "HIT");
    await invalidatePublicReadCacheAfterAdminMutation(mutation, env, new Response(null, { status: 204 }));
    for (const path of targets) await get(path, "MISS");
    await get("search?q=Rice", "HIT");
    await get(targets[0], "HIT", "https://other.test");
  });
});
