// @vitest-environment node
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import {
  isPublicReadCacheEligible,
  readPublicReadCache,
  stampContentCacheIdentity,
  storePublicReadCache,
  withPublicReadCacheStatus
} from "../src/publicReadCache";
import { invalidatePublicReadCacheAfterAdminMutation } from "../src/publicReadCacheInvalidation";

const originalCachesDescriptor = Object.getOwnPropertyDescriptor(globalThis, "caches");

function installFakeCache(entries = new Map<string, Response>()) {
  const cache = {
    async match(request: Request) {
      return entries.get(request.url)?.clone();
    },
    async put(request: Request, response: Response) {
      entries.set(request.url, response.clone());
    },
    async delete(request: Request) {
      return entries.delete(request.url);
    }
  } as unknown as Cache;

  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: { default: cache }
  });

  return entries;
}

const databases: DatabaseSync[] = [];
function createDatabase() {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  // Same indexed identity and publication fields used by the production repository.
  db.exec(`CREATE TABLE contents (
    id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, revision INTEGER NOT NULL,
    updated_at TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'news',
    status TEXT NOT NULL, publish_at TEXT NOT NULL DEFAULT '',
    unpublish_at TEXT NOT NULL DEFAULT '', deleted_at TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_contents_public_expiry ON contents(status, publish_at, unpublish_at);
  CREATE TABLE content_redirects (old_slug TEXT PRIMARY KEY, new_slug TEXT NOT NULL);`);
  const queries: { sql: string; bindings: SQLInputValue[] }[] = [];
  const binding = {
    prepare(sql: string) {
      return {
        bind(...bindings: SQLInputValue[]) {
          return {
            async all() {
              queries.push({ sql, bindings });
              return { results: db.prepare(sql).all(...bindings) };
            }
          };
        }
      };
    }
  } as unknown as D1Database;
  return { db, queries, env: { ENVIRONMENT: "production", DB: binding } as Env };
}

const currentRow = { id: "content-1", slug: "example", revision: 1, updated_at: "2026-01-01T00:00:00.000Z" };
function insertPublished(db: DatabaseSync) {
  db.prepare("INSERT INTO contents(id, slug, revision, updated_at, status) VALUES (?, ?, ?, ?, 'published')").run(
    currentRow.id,
    currentRow.slug,
    currentRow.revision,
    currentRow.updated_at
  );
}

function storeDetail(request: Request, env: Env) {
  storePublicReadCache(
    request,
    env,
    stampContentCacheIdentity(new Response("old detail", { status: 200 }), currentRow)
  );
}

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  if (originalCachesDescriptor) {
    Object.defineProperty(globalThis, "caches", originalCachesDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, "caches");
  }
});

describe("public D1 read cache", () => {
  const productionEnv = { ENVIRONMENT: "production" } as Env;

  it("only enables cache for bounded production public GET routes", () => {
    expect(isPublicReadCacheEligible(new Request("https://worker.test/api/public/home"), productionEnv)).toBe(true);
    expect(isPublicReadCacheEligible(new Request("https://worker.test/api/public/visitor-stats"), productionEnv)).toBe(
      true
    );
    expect(
      isPublicReadCacheEligible(new Request("https://worker.test/api/public/content/example"), productionEnv)
    ).toBe(true);
    expect(
      isPublicReadCacheEligible(
        new Request("https://worker.test/api/public/home", { headers: { "Cache-Control": "no-cache" } }),
        productionEnv
      )
    ).toBe(true);
    expect(
      isPublicReadCacheEligible(new Request("https://worker.test/api/public/home"), { ENVIRONMENT: "preview" } as Env)
    ).toBe(false);
  });

  it.each([
    ["home", 900],
    ["shell", 900],
    ["programs", 900],
    ["documents", 300],
    ["events", 300],
    ["visitor-stats", 300]
  ] as const)("shares one %s key per origin across irrelevant queries for %i seconds", async (path, ttl) => {
    const entries = installFakeCache();
    const canonical = `https://worker.test/api/public/${path}`;
    const original = new Request(canonical + "?utm_source=one");
    storePublicReadCache(original, productionEnv, new Response(path));

    expect(original.url).toBe(canonical + "?utm_source=one");
    expect([...entries.keys()]).toEqual([canonical]);
    for (const query of ["", "?utm_source=two", "?x=1&x=2", "?x=%E0%B8%81&page=2"]) {
      const hit = await readPublicReadCache(new Request(canonical + query), productionEnv);
      expect(await hit?.text()).toBe(path);
      expect(hit?.headers.get("Cache-Control")).toBe(`public, s-maxage=${ttl}`);
    }
    for (const origin of ["https://other.test", "https://worker.test:8443", "http://worker.test"]) {
      const other = new Request(`${origin}/api/public/${path}?utm_source=one`);
      await expect(readPublicReadCache(other, productionEnv)).resolves.toBeNull();
    }
    await expect(readPublicReadCache(new Request(canonical, { method: "POST" }), productionEnv)).resolves.toBeNull();
  });

  it("invalidates query-warmed home and documents only for the origin of a successful document write", async () => {
    installFakeCache();
    const home = new Request("https://worker.test/api/public/home?source=menu");
    const documents = new Request("https://worker.test/api/public/documents?source=home");
    const other = new Request("https://other.test/api/public/documents?source=home");
    for (const request of [home, documents, other]) {
      storePublicReadCache(request, productionEnv, new Response("snapshot"));
    }
    const mutation = new Request("https://worker.test/api/admin/documents/sample", { method: "PATCH" });
    await invalidatePublicReadCacheAfterAdminMutation(mutation, productionEnv, new Response(null, { status: 403 }));
    expect((await readPublicReadCache(documents, productionEnv))?.status).toBe(200);
    await invalidatePublicReadCacheAfterAdminMutation(mutation, productionEnv, new Response(null, { status: 204 }));
    await expect(readPublicReadCache(documents, productionEnv)).resolves.toBeNull();
    await expect(readPublicReadCache(home, productionEnv)).resolves.toBeNull();
    expect((await readPublicReadCache(other, productionEnv))?.status).toBe(200);
  });

  it("keeps exact search, archive filter and pagination keys and bypasses organization views", async () => {
    const entries = installFakeCache();
    const paths = [
      "search?q=rice&page=1&pageSize=10",
      "search?q=rice&page=2&pageSize=10",
      "search?q=rice&page=1&pageSize=20",
      "search?q=tea&page=1&pageSize=10",
      "content?kind=news&page=1&pageSize=12",
      "content?kind=news&page=2&pageSize=12",
      "content?kind=blog&page=1&pageSize=12",
      "content?kind=news&category=rice",
      "content?kind=news&tag=rice",
      "content?kind=announcements&pagesPage=1&pagesPageSize=12",
      "content?kind=announcements&pagesPage=2&pagesPageSize=12"
    ];
    const urls = paths.map((path) => "https://worker.test/api/public/" + path);
    for (const url of urls) storePublicReadCache(new Request(url), productionEnv, new Response(url));
    expect([...entries.keys()]).toEqual(urls);
    for (const url of urls) {
      const hit = await readPublicReadCache(new Request(url), productionEnv);
      expect(await hit?.text()).toBe(url);
    }
    for (const path of ["organization", "organization?view=index", "home/", "events/archive"]) {
      expect(isPublicReadCacheEligible(new Request("https://worker.test/api/public/" + path), productionEnv)).toBe(
        false
      );
    }
  });

  it("caches only one bounded E-Service snapshot key and never stores a failed read", async () => {
    const entries = installFakeCache();
    const path = "https://worker.test/api/public/eservice-status";
    const request = new Request(path + "?bypass=1");
    const pending: Promise<unknown>[] = [];
    const context = {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      }
    } as ExecutionContext;
    storePublicReadCache(
      request,
      productionEnv,
      new Response("{}", { headers: { "Cache-Control": "no-store" } }),
      context
    );
    expect(entries.size).toBe(0);
    storePublicReadCache(request, productionEnv, new Response('{"checkedAt":1,"statuses":{}}'), context);
    await Promise.all(pending);
    expect([...entries.keys()]).toEqual([path]);
    const read = await readPublicReadCache(new Request(path + "?bypass=2"), productionEnv);
    expect(read?.headers.get("Cache-Control")).toBe("public, s-maxage=60");
    expect(await read?.text()).toBe('{"checkedAt":1,"statuses":{}}');
  });

  it("stores a successful response and serves the next identical URL from cache", async () => {
    const entries = installFakeCache();
    const request = new Request("https://worker.test/api/public/home?locale=th");
    const pending: Promise<unknown>[] = [];
    const context = {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      }
    } as unknown as ExecutionContext;

    storePublicReadCache(request, productionEnv, new Response(JSON.stringify({ ok: true }), { status: 200 }), context);
    await Promise.all(pending);

    expect(entries.size).toBe(1);
    const cached = await readPublicReadCache(request, productionEnv);
    expect(cached?.status).toBe(200);
    await expect(cached?.json()).resolves.toEqual({ ok: true });
    expect(cached?.headers.get("Cache-Control")).toBe("public, s-maxage=900");
  });

  it("does not let anonymous clients force a D1 cache miss with no-cache headers", async () => {
    installFakeCache();
    const warmRequest = new Request("https://worker.test/api/public/home");
    const bypassAttempt = new Request("https://worker.test/api/public/home", {
      headers: { "Cache-Control": "no-cache", Pragma: "no-cache" }
    });
    const pending: Promise<unknown>[] = [];
    const context = {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      }
    } as unknown as ExecutionContext;

    storePublicReadCache(warmRequest, productionEnv, new Response("cached", { status: 200 }), context);
    await Promise.all(pending);

    const cached = await readPublicReadCache(bypassAttempt, productionEnv);
    expect(cached?.status).toBe(200);
    await expect(cached?.text()).resolves.toBe("cached");
  });

  it("negative-caches missing content detail reads for a short TTL", async () => {
    const entries = installFakeCache();
    const request = new Request("https://worker.test/api/public/content/missing-slug");
    const pending: Promise<unknown>[] = [];
    const context = {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      }
    } as unknown as ExecutionContext;

    const { env } = createDatabase();
    storePublicReadCache(request, env, new Response("not found", { status: 404 }), context);
    await Promise.all(pending);

    expect(entries.size).toBe(1);
    const cached = await readPublicReadCache(request, env);
    expect(cached?.status).toBe(404);
    expect(cached?.headers.get("Cache-Control")).toBe("public, s-maxage=60");
    expect(withPublicReadCacheStatus(cached!, "HIT", request).headers.get("Cache-Control")).toBe("no-store");
  });

  it("revalidates a warm detail with one indexed identity query without reading the content body", async () => {
    const { db, queries, env } = createDatabase();
    insertPublished(db);
    installFakeCache();
    const request = new Request("https://worker.test/api/public/content/example");
    storeDetail(request, env);
    const hit = await readPublicReadCache(request, env);
    expect(hit?.status).toBe(200);
    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toMatch(/SELECT id, slug, revision, updated_at/);
    expect(queries[0].sql).not.toContain("body_snapshot");
    const plan = db.prepare("EXPLAIN QUERY PLAN " + queries[0].sql).all(...queries[0].bindings);
    expect(plan.map((row) => String(row.detail)).join(" ")).toMatch(/SEARCH contents USING INDEX/);
    expect(plan.some((row) => String(row.detail).includes("SCAN contents"))).toBe(false);
    const external = withPublicReadCacheStatus(hit!, "HIT", request);
    expect(external.headers.get("Cache-Control")).toBe("no-store");
    expect(external.headers.get("X-RCAT-Internal-Content-Cache-Identity")).toBeNull();
    expect(await external.text()).toBe("old detail");
    const queryVariant = new Request(request.url + "?utm_source=example");
    expect((await readPublicReadCache(queryVariant, env))?.status).toBe(200);
    expect(queries).toHaveLength(2);
  });

  it("rejects stale positive entries left in remote caches by edit, unpublish, delete and slug reuse", async () => {
    const { db, env } = createDatabase();
    insertPublished(db);
    const remote = installFakeCache();
    const request = new Request("https://worker.test/api/public/content/example");
    const alias = new Request("https://worker.test/api/public/content/content-1");
    storeDetail(request, env);
    storeDetail(alias, env);
    // The write/invalidator runs in a different location; remote entries stay warm.
    installFakeCache();
    db.exec("UPDATE contents SET revision = 2 WHERE id = 'content-1'");
    installFakeCache(remote);
    expect(remote.size).toBe(2);
    await expect(readPublicReadCache(request, env)).resolves.toBeNull();
    db.exec("UPDATE contents SET revision = 1, status = 'draft' WHERE id = 'content-1'");
    await expect(readPublicReadCache(request, env)).resolves.toBeNull();
    db.exec("UPDATE contents SET status = 'published', unpublish_at = '2000-01-01T00:00:00Z' WHERE id = 'content-1'");
    await expect(readPublicReadCache(request, env)).resolves.toBeNull();
    db.exec(
      "UPDATE contents SET unpublish_at = '', slug = '__deleted__:content-1', deleted_at = '2026-01-01' WHERE id = 'content-1'"
    );
    await expect(readPublicReadCache(request, env)).resolves.toBeNull();
    await expect(readPublicReadCache(alias, env)).resolves.toBeNull();
    db.exec(
      "INSERT INTO contents(id, slug, revision, updated_at, status) VALUES ('content-2', 'example', 1, '2026-01-01T00:00:00.000Z', 'published')"
    );
    await expect(readPublicReadCache(request, env)).resolves.toBeNull();
  });

  it("rejects a cached 404 after publication or a newly valid redirect, without waiting for TTL", async () => {
    const { db, env } = createDatabase();
    insertPublished(db);
    db.exec("UPDATE contents SET status = 'draft' WHERE id = 'content-1'");
    installFakeCache();
    const request = new Request("https://worker.test/api/public/content/example");
    const redirect = new Request("https://worker.test/api/public/content/old-example");
    for (const r of [request, redirect]) {
      storePublicReadCache(r, env, new Response("missing", { status: 404 }));
      expect((await readPublicReadCache(r, env))?.status).toBe(404);
    }
    db.exec("UPDATE contents SET status = 'published', publish_at = '2999-01-01T00:00:00Z' WHERE id = 'content-1'");
    expect((await readPublicReadCache(request, env))?.status).toBe(404);
    db.exec("UPDATE contents SET publish_at = '2000-01-01T00:00:00Z' WHERE id = 'content-1'");
    await expect(readPublicReadCache(request, env)).resolves.toBeNull();
    db.exec("INSERT INTO content_redirects(old_slug,new_slug) VALUES ('old-example','example')");
    await expect(readPublicReadCache(redirect, env)).resolves.toBeNull();
  });

  it("does not return unversioned legacy positives or trust request headers; failed D1 reads never return stale data", async () => {
    const { db, env } = createDatabase();
    insertPublished(db);
    const entries = installFakeCache();
    const request = new Request("https://worker.test/api/public/content/example", {
      headers: { "X-RCAT-Internal-Content-Cache-Identity": "forged", "Cache-Control": "no-cache" }
    });
    entries.set(request.url, new Response("legacy stale detail", { status: 200 }));
    await expect(readPublicReadCache(request, env)).resolves.toBeNull();
    entries.clear();
    storePublicReadCache(request, env, new Response("unversioned", { status: 200 }));
    expect(entries.size).toBe(0);
    storeDetail(request, env);
    expect((await readPublicReadCache(request, env))?.status).toBe(200);
    await expect(readPublicReadCache(request, { ENVIRONMENT: "production" })).rejects.toThrow();
  });

  it("never stores transient failed public reads", async () => {
    const entries = installFakeCache();
    const request = new Request("https://worker.test/api/public/visitor-stats");
    const pending: Promise<unknown>[] = [];
    const context = {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      }
    } as unknown as ExecutionContext;

    storePublicReadCache(request, productionEnv, new Response("unavailable", { status: 503 }), context);
    await Promise.all(pending);

    expect(entries.size).toBe(0);
    await expect(readPublicReadCache(request, productionEnv)).resolves.toBeNull();
  });
});
