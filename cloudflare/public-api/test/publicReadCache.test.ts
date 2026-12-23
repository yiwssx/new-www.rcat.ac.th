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

const originalCachesDescriptor = Object.getOwnPropertyDescriptor(globalThis, "caches");

function installFakeCache(entries = new Map<string, Response>()) {
  const cache = {
    async match(request: Request) {
      return entries.get(request.url)?.clone();
    },
    async put(request: Request, response: Response) {
      entries.set(request.url, response.clone());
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
