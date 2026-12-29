// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { deflateSync } from "node:zlib";
import { readFileSync, readdirSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/env";
import { facebookReelSourceDigest, FACEBOOK_REEL_IMPORT_FIELDS } from "../../../shared/facebookImportScope.ts";

const path = "https://worker.example/api/automation/facebook-import";
const accessAud = "a".repeat(64);
function accessContext(aud = accessAud) {
  return {
    access: {
      aud,
      getIdentity: async () => {
        throw new Error("Service Auth has no user identity");
      }
    }
  } as unknown as ExecutionContext;
}
// Fixture transport metadata; only the native runtime context proves Access.
const accessAssertion = "fixture.header.signature";
const accessCookie = { Cookie: `CF_Authorization=${accessAssertion}`, "Cf-Access-Jwt-Assertion": accessAssertion };
function authenticatedFetch(req: Request, env: Env) {
  return worker.fetch(req, env, accessContext());
}
const pageId = "1111111111111111";
const alias = "2222222222222222";
const permalinkOnlyAlias = "3333333333333333";
const postId = "1234567890123456";
const category = "ผลงานและความภาคภูมิใจ";
const message = "ตัวอย่างข่าวการได้รับรางวัล\nข้อความต้นฉบับ";
const token = "A".repeat(43);
const permalink = `https://www.facebook.com/${pageId}/posts/${postId}`;
const source = {
  id: pageId + "_" + postId,
  from: { id: alias },
  message,
  created_time: "2026-12-28T02:09:00Z",
  permalink_url: permalink,
  full_picture: "https://scontent.fbcdn.net/source.png",
  is_published: true,
  privacy: { value: "EVERYONE" },
  attachments: { data: [{ type: "photo", media: { image: { src: "https://scontent.fbcdn.net/source.png" } } }] }
};
const databases: DatabaseSync[] = [];
function createDb() {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  const dir = new NodeURL("../migrations/", import.meta.url);
  for (const file of readdirSync(dir)
    .filter((name) => /^\d+.*\.sql$/.test(name))
    .sort())
    db.exec(readFileSync(new NodeURL(file, dir), "utf8"));
  function wrap(sql: string, params: (string | number | null)[] = []) {
    return {
      bind: (...next: (string | number | null)[]) => wrap(sql, next),
      first: async () => db.prepare(sql).get(...params) ?? null,
      run: async () => ({ meta: { changes: db.prepare(sql).run(...params).changes } }),
      all: async () => ({ results: db.prepare(sql).all(...params) }),
      execute: () => {
        const before = Number(db.prepare("SELECT total_changes() AS count").get()?.count);
        const results = db.prepare(sql).all(...params);
        const after = Number(db.prepare("SELECT total_changes() AS count").get()?.count);
        return { results, meta: { changes: after - before } };
      }
    };
  }
  const binding = {
    prepare: (sql: string) => wrap(sql),
    batch: async (statements: ReturnType<typeof wrap>[]) => {
      db.exec("BEGIN");
      try {
        const out = statements.map((s) => s.execute());
        db.exec("COMMIT");
        return out;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  } as unknown as D1Database;
  return { db, binding };
}
async function makeEnv(overrides: Partial<Env> = {}) {
  const { db, binding } = createDb();
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return {
    db,
    env: {
      DB: binding,
      FACEBOOK_IMPORT_ENABLED: "true",
      FACEBOOK_IMPORT_SCOPE: JSON.stringify({
        accessAud,
        pageId,
        sourceAliases: [alias],
        permalinkAliases: [permalinkOnlyAlias]
      }),
      FACEBOOK_IMPORT_TOKEN_SHA256: hash,
      FACEBOOK_IMPORT_EXPIRES_AT: "2099-01-01T00:00:00Z",
      FACEBOOK_IMPORT_GRAPH_TOKEN: "fixture-graph",
      FACEBOOK_IMPORT_MEDIA_BRIDGE_URL: "https://script.google.com/macros/s/fixture/exec",
      FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN: "fixture-bridge",
      FACEBOOK_IMPORT_RATE_LIMITER: { limit: async () => ({ success: true }) },
      ...overrides
    } satisfies Env
  };
}
function request(body: unknown = { pageId, postId, category }, headers: Record<string, string> = {}, method = "POST") {
  return new Request(path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...headers },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {})
  });
}
function pngChunk(type: string, data: Buffer) {
  const name = Buffer.from(type);
  const payload = Buffer.concat([name, data]);
  let crc = 0xffffffff;
  for (const byte of payload) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  const header = Buffer.alloc(4);
  header.writeUInt32BE(data.length);
  const trailer = Buffer.alloc(4);
  trailer.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([header, payload, trailer]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(240, 0);
ihdr.writeUInt32BE(120, 4);
ihdr[8] = 8;
ihdr[9] = 2;
const raster = Buffer.alloc((240 * 3 + 1) * 120);
const image = new Uint8Array(
  Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raster)),
    pngChunk("IEND", Buffer.alloc(0))
  ])
);
function mockedFetch(overrides: Record<string, unknown> = {}, badReceipt = false) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === "graph.facebook.com") {
      expect(url.pathname).toMatch(new RegExp("_" + postId + "$"));
      expect(init?.headers).toMatchObject({ Authorization: "Bearer fixture-graph" });
      expect(init?.redirect).toBe("manual");
      expect(url.searchParams.has("access_token")).toBe(false);
      return Response.json({ ...source, ...overrides });
    }
    if (url.hostname === "scontent.fbcdn.net") {
      expect(init?.headers).toBeUndefined();
      expect(init?.redirect).toBe("manual");
      return new Response(image, { headers: { "Content-Type": "image/png" } });
    }
    if (url.hostname === "script.google.com") {
      const payload = JSON.parse(String(init?.body));
      expect(payload.appsScriptBridgeToken).toBe("fixture-bridge");
      expect(url.searchParams.get("resource")).toBe("media-upload-start");
      return Response.json({
        uploadComplete: true,
        asset: {
          id: badReceipt ? "wrong" : payload.id,
          type: "image",
          mimeType: "image/png",
          fileId: "fixtureFileId12345"
        }
      });
    }
    throw new Error("unexpected network destination");
  });
}
function count(db: DatabaseSync, table: string) {
  return Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n);
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const db of databases.splice(0)) db.close();
});
describe("isolated news-only Facebook automation", () => {
  it("fails closed for missing config, disabled, expired, missing and wrong bearer, other methods and CORS", async () => {
    const fetch = mockedFetch();
    vi.stubGlobal("fetch", fetch);
    const { env, db } = await makeEnv();
    for (const override of [
      { FACEBOOK_IMPORT_ENABLED: "false" },
      { FACEBOOK_IMPORT_SCOPE: undefined },
      { FACEBOOK_IMPORT_SCOPE: "{}" },
      { FACEBOOK_IMPORT_EXPIRES_AT: "2000-01-01" },
      { FACEBOOK_IMPORT_GRAPH_TOKEN: undefined },
      { FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN: undefined },
      { FACEBOOK_IMPORT_RATE_LIMITER: undefined }
    ])
      expect((await authenticatedFetch(request(), { ...env, ...override })).status).toBe(503);
    for (const headers of [{ Authorization: "" }, { Authorization: "Bearer " + "B".repeat(43) }])
      expect((await authenticatedFetch(request(undefined, headers), env)).status).toBe(401);
    expect((await authenticatedFetch(request(undefined, {}, "OPTIONS"), env)).status).toBe(405);
    const cross = await authenticatedFetch(request(undefined, { Origin: "https://www.rcat.ac.th" }), env);
    expect(cross.status).toBe(403);
    expect(cross.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(count(db, "contents")).toBe(0);
  });
  it("requires exact authoritative native Access for every request; cookie is optional transport metadata", async () => {
    const fetch = mockedFetch();
    vi.stubGlobal("fetch", fetch);
    const { env, db } = await makeEnv();
    const service = accessContext();
    const disabledEnv = { ...env, FACEBOOK_IMPORT_ENABLED: "false" };
    const transportHeaders: Record<string, string>[] = [{}, { Cookie: "" }, accessCookie];
    for (const headers of transportHeaders) {
      const disabled = await worker.fetch(request(undefined, { ...headers, Authorization: "" }), disabledEnv, service);
      expect(disabled.status).toBe(503);
      expect(await disabled.json()).toMatchObject({ error: "Facebook import unavailable" });
      const noBearer = await worker.fetch(request(undefined, { ...headers, Authorization: "" }), env, service);
      expect(noBearer.status).toBe(401);
      const wrongBearer = await worker.fetch(
        request(undefined, { ...headers, Authorization: "Bearer " + "B".repeat(43) }),
        env,
        service
      );
      expect(wrongBearer.status).toBe(401);
    }
    for (const [headers, ctx, expected] of [
      [{}, undefined, "Access context refused"],
      [{ Authorization: "" }, undefined, "Access context refused"],
      [{ Cookie: "" }, undefined, "Access context refused"],
      [accessCookie, undefined, "Access context refused"],
      [
        {
          "Cf-Access-Jwt-Assertion": accessAssertion,
          "CF-Access-Client-Id": "fixture",
          "CF-Access-Client-Secret": "fixture"
        },
        undefined,
        "Access context refused"
      ],
      [{}, accessContext("wrong"), "Access context refused"],
      [accessCookie, accessContext("wrong"), "Access context refused"],
      [{ ...accessCookie, Cookie: "cms_session=fixture" }, service, "interactive cookie forbidden"],
      [
        { ...accessCookie, Cookie: accessCookie.Cookie + "; cms_session=fixture" },
        service,
        "interactive cookie forbidden"
      ],
      [
        { ...accessCookie, Cookie: accessCookie.Cookie + "; " + accessCookie.Cookie },
        service,
        "interactive cookie forbidden"
      ],
      [{ Cookie: accessCookie.Cookie }, service, "Access cookie assertion refused"],
      [
        { ...accessCookie, "Cf-Access-Jwt-Assertion": "different.header.signature" },
        service,
        "Access cookie assertion refused"
      ],
      [
        { Cookie: "CF_Authorization=broken", "Cf-Access-Jwt-Assertion": "broken" },
        service,
        "Access cookie assertion refused"
      ],
      [{ ...accessCookie, Origin: "https://www.rcat.ac.th" }, service, "request origin forbidden"]
    ] as const) {
      for (const targetEnv of [env, disabledEnv]) {
        const response = await worker.fetch(request(undefined, headers), targetEnv, ctx);
        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({ error: expected });
      }
    }
    const query = new Request(path + "?access_token=fixture", {
      method: "POST",
      headers: { ...accessCookie, Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: "{}"
    });
    const queryResponse = await worker.fetch(query, env, service);
    expect(queryResponse.status).toBe(403);
    expect(await queryResponse.json()).toMatchObject({ error: "query authentication forbidden" });
    expect(fetch).not.toHaveBeenCalled();
    expect(count(db, "contents")).toBe(0);
    expect(count(db, "media_assets")).toBe(0);
    expect((await worker.fetch(request(undefined, accessCookie), env, service)).status).toBe(201);
    expect(count(db, "contents")).toBe(1);
  });
  it("refuses invalid scope bindings, and bases source IDs on the reviewed environment not a fixed Page", async () => {
    const { env, db } = await makeEnv();
    const fetch = mockedFetch();
    vi.stubGlobal("fetch", fetch);
    const config = { accessAud, pageId, sourceAliases: [alias], permalinkAliases: [permalinkOnlyAlias] };
    for (const value of [
      undefined,
      "not-json",
      JSON.stringify({ ...config, accessAud: "wrong" }),
      JSON.stringify({ ...config, pageId: "../bad" }),
      JSON.stringify({ ...config, sourceAliases: [pageId] }),
      JSON.stringify({ ...config, permalinkAliases: [alias] }),
      JSON.stringify({ ...config, unexpected: true })
    ]) {
      const response = await authenticatedFetch(request(), { ...env, FACEBOOK_IMPORT_SCOPE: value });
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ error: "Facebook import scope unavailable" });
    }
    const anotherPage = "4444444444444444";
    const alternate = { ...env, FACEBOOK_IMPORT_SCOPE: JSON.stringify({ ...config, pageId: anotherPage }) };
    expect((await authenticatedFetch(request(), alternate)).status).toBe(422);
    expect(fetch).not.toHaveBeenCalled();
    vi.stubGlobal(
      "fetch",
      mockedFetch({
        id: `${anotherPage}_${postId}`,
        from: { id: anotherPage },
        permalink_url: `https://www.facebook.com/${anotherPage}/posts/${postId}`
      })
    );
    expect((await authenticatedFetch(request({ pageId: anotherPage, postId, category }), alternate)).status).toBe(201);
    expect(db.prepare("SELECT id,slug FROM contents").get()).toMatchObject({
      id: `facebook-post-${anotherPage}-${postId}`,
      slug: `facebook-${anotherPage}-${postId}`
    });
  });
  it("rejects caller-supplied content, category/account injection, unsupported method and oversized body", async () => {
    const fetch = mockedFetch();
    vi.stubGlobal("fetch", fetch);
    const { env, db } = await makeEnv();
    const diagnostic = await authenticatedFetch(request({}), env);
    expect(diagnostic.status).toBe(422);
    expect(await diagnostic.json()).toMatchObject({ error: "unsupported import scope" });
    expect(fetch).not.toHaveBeenCalled();
    expect(count(db, "contents")).toBe(0);
    expect(count(db, "media_assets")).toBe(0);
    for (const invalid of [
      { pageId, postId, category, title: "fake" },
      { pageId, postId, category: "ประกาศ" },
      { pageId: "123", postId, category },
      { pageId: permalinkOnlyAlias, postId, category },
      { pageId, postId: "../../private", category },
      { pageId, postId, category, imageUrl: "https://127.0.0.1" }
    ])
      expect((await authenticatedFetch(request(invalid), env)).status).toBe(422);
    expect((await authenticatedFetch(request({ pageId, postId: "1".repeat(2000), category }), env)).status).toBe(413);
    expect(fetch).not.toHaveBeenCalled();
    expect(count(db, "contents")).toBe(0);
  });
  it("refuses unverified private/foreign/mismatched source, SSRF and media receipt mismatch without D1 writes", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T03:00:00Z"), toFake: ["Date"] });
    const { env, db } = await makeEnv();
    for (const invalid of [
      { is_published: false },
      { privacy: { value: "SELF" } },
      { from: { id: "987" } },
      { from: { id: permalinkOnlyAlias } },
      { id: permalinkOnlyAlias + "_" + postId },
      { permalink_url: `https://www.facebook.com/${permalinkOnlyAlias}/posts/1234567890123457` },
      { id: pageId + "_123" },
      { permalink_url: "https://www.facebook.com/123/posts/" + postId },
      {
        attachments: { data: [{ type: "photo", media: { image: { src: "https://fbcdn.net.evil.test/image.png" } } }] }
      },
      { attachments: { data: [{ type: "share", media: { image: { src: "https://scontent.fbcdn.net/source.png" } } }] } }
    ]) {
      const fetch = mockedFetch(invalid);
      vi.stubGlobal("fetch", fetch);
      expect((await authenticatedFetch(request(), env)).status).toBe(422);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
    vi.stubGlobal("fetch", mockedFetch({}, true));
    expect((await authenticatedFetch(request(), env)).status).toBe(422);
    expect(count(db, "contents")).toBe(0);
    expect(count(db, "media_assets")).toBe(0);
  });
  it("publishes exact source once, stores verified media and audit/revision, refuses all aliases afterwards", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T03:00:00Z"), toFake: ["Date"] });
    const { env, db } = await makeEnv();
    const fetch = mockedFetch();
    vi.stubGlobal("fetch", fetch);
    const response = await authenticatedFetch(request(), env);
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const row = db.prepare("SELECT * FROM contents").get();
    expect(row).toMatchObject({
      type: "news",
      status: "published",
      owner: "facebook-import",
      template: "facebook-embed",
      category,
      canonical_url: permalink,
      body_snapshot: message,
      revision: 1,
      created_by: "automation:facebook-import"
    });
    expect(row?.featured_media_id).toMatch(/^facebook-graph-/);
    expect(count(db, "media_assets")).toBe(1);
    expect(count(db, "content_revisions")).toBe(1);
    expect(count(db, "admin_audit_log")).toBe(1);
    expect((await authenticatedFetch(request({ pageId: alias, postId, category }), env)).status).toBe(409);
    db.prepare("UPDATE contents SET status='draft',deleted_at='2026-12-28'").run();
    expect((await authenticatedFetch(request(), env)).status).toBe(409);
    expect(count(db, "contents")).toBe(1);
    expect(count(db, "media_assets")).toBe(1);
    expect(fetch.mock.calls.filter(([url]) => new URL(String(url)).hostname === "script.google.com")).toHaveLength(1);
  });
  it("accepts the Graph-verified legacy permalink alias without granting source identity scope", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T03:00:00Z"), toFake: ["Date"] });
    const { env, db } = await makeEnv();
    const legacyPermalink = `https://www.facebook.com/${permalinkOnlyAlias}/posts/${postId}`;
    vi.stubGlobal("fetch", mockedFetch({ from: { id: pageId }, permalink_url: legacyPermalink }));
    expect((await authenticatedFetch(request(), env)).status).toBe(201);
    expect(db.prepare("SELECT id, slug, canonical_url, owner FROM contents").get()).toMatchObject({
      id: `facebook-post-${pageId}-${postId}`,
      slug: `facebook-${pageId}-${postId}`,
      canonical_url: legacyPermalink,
      owner: "facebook-import"
    });
    expect((await authenticatedFetch(request({ pageId: alias, postId, category }), env)).status).toBe(409);
    expect(count(db, "contents")).toBe(1);
  });
  it("uploads only verified photo bytes through the bounded existing resumable bridge, and never forwards credentials on redirect", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T03:00:00Z"), toFake: ["Date"] });
    const { env, db } = await makeEnv();
    const calls: string[] = [];
    const fallback = mockedFetch();
    const uploadUrl = "https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture";
    let metadata: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        calls.push(url.hostname);
        if (url.hostname === "script.google.com") {
          const p = JSON.parse(String(init?.body));
          if (url.searchParams.get("resource") === "media-upload-start") {
            metadata = p;
            return new Response(null, {
              status: 302,
              headers: { Location: "https://script.googleusercontent.com/result" }
            });
          }
          expect(url.searchParams.get("resource")).toBe("media-upload-chunk");
          expect(p.uploadUrl).toBe(uploadUrl);
          expect(Buffer.from(p.chunkBase64, "base64")).toEqual(Buffer.from(image));
          expect(p.startByte).toBe(0);
          expect(p.endByte).toBe(image.length - 1);
          return Response.json({
            uploadComplete: true,
            asset: { id: p.id, type: "image", mimeType: "image/png", fileId: "fixtureFileId12345" }
          });
        }
        if (url.hostname === "script.googleusercontent.com") {
          expect(init?.redirect).toBe("manual");
          expect(init?.method).toBeUndefined();
          expect(init?.headers).toBeUndefined();
          expect(init?.body).toBeUndefined();
          expect(metadata).toBeDefined();
          return Response.json({ uploadComplete: false, uploadUrl, nextByte: 0, chunkSizeBytes: 1536 * 1024 });
        }
        return fallback(input, init);
      })
    );
    expect((await authenticatedFetch(request(), env)).status).toBe(201);
    expect(count(db, "contents")).toBe(1);
    expect(calls.filter((host) => host === "script.google.com")).toHaveLength(2);
  });
  it("rejects redirects from Graph, photo, and bridge result without following or forwarding credentials", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T03:00:00Z"), toFake: ["Date"] });
    const { env, db } = await makeEnv();
    for (const target of ["graph.facebook.com", "scontent.fbcdn.net", "script.googleusercontent.com"]) {
      for (const status of [301, 302, 303, 307, 308]) {
        const fallback = mockedFetch();
        const hosts: string[] = [];
        vi.stubGlobal(
          "fetch",
          vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(String(input));
            hosts.push(url.hostname);
            expect(init?.redirect).toBe("manual");
            if (url.hostname === target) {
              if (target === "script.googleusercontent.com") {
                expect(init?.headers).toBeUndefined();
                expect(init?.body).toBeUndefined();
              }
              return new Response(null, { status, headers: { Location: "https://evil.example/credential" } });
            }
            if (url.hostname === "script.google.com")
              return new Response(null, {
                status: 302,
                headers: { Location: "https://script.googleusercontent.com/result" }
              });
            return fallback(input, init);
          })
        );
        expect((await authenticatedFetch(request(), env)).status).toBe(502);
        expect(hosts).not.toContain("evil.example");
        expect(hosts.at(-1)).toBe(target);
        expect(count(db, "contents")).toBe(0);
        expect(count(db, "media_assets")).toBe(0);
      }
    }
  });
  it("does not write content or media when image bytes or bridge destination are invalid", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T03:00:00Z"), toFake: ["Date"] });
    const { env, db } = await makeEnv();
    const fallback = mockedFetch();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.hostname === "scontent.fbcdn.net")
        return new Response(image.subarray(0, 24), { headers: { "Content-Type": "image/png" } });
      return fallback(input, init);
    });
    vi.stubGlobal("fetch", fetch);
    expect((await authenticatedFetch(request(), env)).status).toBe(422);
    expect(count(db, "contents")).toBe(0);
    vi.stubGlobal("fetch", mockedFetch());
    expect(
      (
        await authenticatedFetch(request(), {
          ...env,
          FACEBOOK_IMPORT_MEDIA_BRIDGE_URL: "https://evil.test/macros/s/fixture/exec"
        })
      ).status
    ).toBe(422);
    expect(count(db, "media_assets")).toBe(0);
    expect(count(db, "admin_audit_log")).toBe(0);
  });
  it("blocks an alias draft/deleted collision that arrives during external media preparation", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T03:00:00Z"), toFake: ["Date"] });
    const { env, db } = await makeEnv();
    const fallback = mockedFetch();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (new URL(String(input)).hostname === "script.google.com") {
          db.prepare(
            "INSERT INTO contents (id,slug,type,status,title,canonical_url,deleted_at) VALUES (?,?,?,?,?,?,?)"
          ).run(
            "legacy-facebook-id-fixture",
            "legacy-archived-fixture",
            "news",
            "draft",
            "existing fixture",
            "https://m.facebook.com/story.php?legacy_source=" + postId + "&id=" + alias,
            "2026-12-28"
          );
        }
        return fallback(input, init);
      })
    );
    const result = await authenticatedFetch(request(), env);
    expect(result.status).toBe(409);
    expect(count(db, "contents")).toBe(1);
    expect(count(db, "media_assets")).toBe(0);
    expect(count(db, "admin_audit_log")).toBe(1);
    expect(count(db, "content_revisions")).toBe(1);
    expect(db.prepare("SELECT status FROM contents").get()?.status).toBe("draft");
  });
});

const reelPermalink = "https://www.facebook.com/reel/" + postId + "/";
const legacyPostId = "1234567890123499";
const reelSource = {
  id: postId,
  from: { id: alias },
  published: true,
  privacy: { value: "EVERYONE" },
  description: message,
  created_time: source.created_time,
  permalink_url: "/reel/" + postId + "/",
  picture: "https://scontent.fbcdn.net/source.png",
  post_id: pageId + "_" + legacyPostId
};
async function reelRequestBody(overrides: Record<string, unknown> = {}) {
  return {
    pageId,
    postId,
    category,
    kind: "reel",
    editorialReviewed: true,
    sourceDigest: await facebookReelSourceDigest(
      postId,
      reelPermalink,
      message,
      new Date(source.created_time).toISOString()
    ),
    ...overrides
  };
}
function reelFetch(overrides: Record<string, unknown> = {}, badReceipt = false) {
  const fallback = mockedFetch({}, badReceipt);
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === "graph.facebook.com") {
      if (url.pathname === "/v25.0/me") {
        expect(url.searchParams.get("fields")).toBe("id");
        expect(init?.headers).toMatchObject({ Authorization: "Bearer fixture-graph" });
        expect(init?.redirect).toBe("manual");
        return Response.json({ id: pageId });
      }
      expect(url.pathname).toBe("/v25.0/" + postId);
      expect(url.searchParams.get("fields")).toBe(FACEBOOK_REEL_IMPORT_FIELDS);
      expect(init?.headers).toMatchObject({ Authorization: "Bearer fixture-graph" });
      expect(init?.redirect).toBe("manual");
      expect(url.searchParams.has("access_token")).toBe(false);
      return Response.json({ ...reelSource, ...overrides });
    }
    return fallback(input, init);
  });
}
describe("explicit reviewed Reel import through the Worker entry point", () => {
  it("commits exact source and preview once with the canonical identity, revision and audit", async () => {
    const { env, db } = await makeEnv();
    const fetch = reelFetch();
    vi.stubGlobal("fetch", fetch);
    const body = await reelRequestBody();
    const result = await authenticatedFetch(request(body), env);
    expect(result.status).toBe(201);
    expect(await result.json()).toEqual({
      id: "facebook-post-" + pageId + "-" + postId,
      slug: "facebook-" + pageId + "-" + postId,
      revision: 1
    });
    expect(db.prepare("SELECT * FROM contents").get()).toMatchObject({
      canonical_url: reelPermalink,
      body_snapshot: message,
      template: "facebook-embed",
      status: "published",
      category,
      title: message.split("\n")[0],
      owner: "facebook-import",
      revision: 1
    });
    expect(db.prepare("SELECT * FROM media_assets").get()).toMatchObject({
      type: "image",
      file_id: "fixtureFileId12345",
      mime_type: "image/png"
    });
    for (const table of ["contents", "media_assets", "content_revisions", "admin_audit_log"])
      expect(count(db, table)).toBe(1);
    expect((await authenticatedFetch(request({ ...body, pageId: alias }), env)).status).toBe(409);
    expect(fetch.mock.calls.filter(([url]) => new URL(String(url)).hostname === "script.google.com")).toHaveLength(1);
    for (const table of ["contents", "media_assets", "content_revisions", "admin_audit_log"])
      expect(count(db, table)).toBe(1);
  });
  it("requires exact protected authorization and explicit editorial approval before Graph", async () => {
    const { env, db } = await makeEnv();
    const fetch = reelFetch();
    vi.stubGlobal("fetch", fetch);
    const body = await reelRequestBody();
    expect((await worker.fetch(request(body), env, accessContext("wrong"))).status).toBe(403);
    expect(
      (await authenticatedFetch(request(body), { ...env, FACEBOOK_IMPORT_EXPIRES_AT: "2000-01-01T00:00:00Z" })).status
    ).toBe(503);
    expect((await authenticatedFetch(request(body, { Authorization: "" }), env)).status).toBe(401);
    for (const change of [
      { editorialReviewed: false },
      { sourceDigest: "not-reviewed" },
      { kind: "video" },
      { title: "fake" },
      { pageId: permalinkOnlyAlias }
    ])
      expect((await authenticatedFetch(request({ ...body, ...change }), env)).status).toBe(422);
    expect(fetch).not.toHaveBeenCalled();
    expect(count(db, "contents")).toBe(0);
  });
  it("rejects missing or changed source, private/foreign/mismatched IDs and unsafe preview before any mutation", async () => {
    const { env, db } = await makeEnv();
    const body = await reelRequestBody();
    for (const change of [
      { id: legacyPostId },
      { from: { id: permalinkOnlyAlias } },
      { published: false },
      { privacy: null },
      { privacy: { value: "EVERYONE", deny: "fixture" } },
      { permalink_url: "//evil.test/reel/" + postId },
      { permalink_url: "/reel/" + legacyPostId },
      { permalink_url: "/reel/../reel/" + postId },
      { permalink_url: "https://www.facebook.com/reel/../reel/" + postId + "/" },
      { permalink_url: "/videos/" + postId },
      { description: null },
      { description: "จดหมายข่าว" },
      { description: "changed source" },
      { picture: "https://fbcdn.net.evil.test/image.png" },
      { picture: null },
      { post_id: permalinkOnlyAlias + "_" + legacyPostId }
    ]) {
      const fetch = reelFetch(change);
      vi.stubGlobal("fetch", fetch);
      expect((await authenticatedFetch(request(body), env)).status).toBe(422);
      expect(fetch).toHaveBeenCalledTimes(2);
    }
    vi.stubGlobal("fetch", reelFetch({}, true));
    expect((await authenticatedFetch(request(body), env)).status).toBe(422);
    for (const table of ["contents", "media_assets", "admin_audit_log", "content_revisions"])
      expect(count(db, table)).toBe(0);
  });
  it("uses only a verified bounded alternative thumbnail when the picture is too small", async () => {
    const { env, db } = await makeEnv();
    const fallback = reelFetch();
    const tiny = new Uint8Array(image);
    new DataView(tiny.buffer).setUint32(16, 64);
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/source.png") return new Response(tiny, { headers: { "Content-Type": "image/png" } });
      if (url.pathname === "/v25.0/" + postId + "/thumbnails") {
        expect(init?.headers).toMatchObject({ Authorization: "Bearer fixture-graph" });
        expect(init?.redirect).toBe("manual");
        return Response.json({
          data: [
            { uri: "https://fbcdn.net.evil.test/evil.png", width: 800, height: 800, is_preferred: true },
            { uri: "https://scontent.fbcdn.net/small.png", width: 30, height: 40 },
            { uri: "https://scontent.fbcdn.net/redirect.png", width: 800, height: 800, is_preferred: true },
            { uri: "https://scontent.fbcdn.net/valid.png", width: 800, height: 800 }
          ]
        });
      }
      if (url.pathname === "/redirect.png")
        return new Response(null, { status: 302, headers: { Location: "https://evil.test/" } });
      if (url.pathname === "/valid.png") {
        expect(init?.headers).toBeUndefined();
        expect(init?.redirect).toBe("manual");
        return new Response(image, { headers: { "Content-Type": "image/png" } });
      }
      expect(url.hostname).not.toBe("fbcdn.net.evil.test");
      expect(url.hostname).not.toBe("evil.test");
      return fallback(input, init);
    });
    vi.stubGlobal("fetch", fetch);
    expect((await authenticatedFetch(request(await reelRequestBody()), env)).status).toBe(201);
    expect(count(db, "contents")).toBe(1);
    expect(count(db, "media_assets")).toBe(1);
    expect(fetch.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith("/thumbnails"))).toHaveLength(
      1
    );
  });
  it("uses an independently verified legacy Page post raster after the exact small JPEG and invalid edge", async () => {
    const { env, db } = await makeEnv();
    const fallback = reelFetch();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/source.png") {
        const tiny = Uint8Array.from([
          255, 216, 255, 192, 0, 17, 8, 0, 128, 0, 228, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0, 255, 217
        ]);
        return new Response(tiny, { headers: { "Content-Type": "image/jpeg" } });
      }
      if (url.pathname.endsWith("/thumbnails")) return Response.json({ data: null });
      if (url.pathname === "/v25.0/" + pageId + "_" + legacyPostId) {
        expect(init?.headers).toMatchObject({ Authorization: "Bearer fixture-graph" });
        return Response.json({
          id: pageId + "_" + legacyPostId,
          from: { id: pageId },
          is_published: true,
          privacy: { value: "EVERYONE" },
          permalink_url: "https://www.facebook.com/" + pageId + "/posts/" + legacyPostId,
          object_id: postId,
          full_picture: "https://scontent.fbcdn.net/legacy.png",
          attachments: {
            data: [
              {
                type: "video",
                target: { id: postId },
                media: { image: { src: "https://scontent.fbcdn.net/legacy.png" } }
              }
            ]
          }
        });
      }
      if (url.pathname === "/legacy.png") {
        expect(init?.headers).toBeUndefined();
        return new Response(image, { headers: { "Content-Type": "image/png" } });
      }
      return fallback(input, init);
    });
    vi.stubGlobal("fetch", fetch);
    expect((await authenticatedFetch(request(await reelRequestBody()), env)).status).toBe(201);
    expect(count(db, "contents")).toBe(1);
    expect(count(db, "media_assets")).toBe(1);
  });
  it("refuses all invalid thumbnails without media upload or content mutation", async () => {
    const { env, db } = await makeEnv();
    const fallback = reelFetch();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/thumbnails"))
        return Response.json({
          data: Array.from({ length: 5 }, (_, i) => ({
            uri: "https://scontent.fbcdn.net/bad" + i,
            width: 800,
            height: 800
          }))
        });
      if (url.hostname === "scontent.fbcdn.net")
        return new Response("unsupported", { headers: { "Content-Type": "image/webp" } });
      expect(url.hostname).not.toBe("script.google.com");
      if (url.pathname === "/v25.0/" + pageId + "_" + legacyPostId)
        return Response.json({ error: {} }, { status: 404 });
      return fallback(input, init);
    });
    vi.stubGlobal("fetch", fetch);
    expect((await authenticatedFetch(request(await reelRequestBody()), env)).status).toBe(422);
    expect(fetch.mock.calls.filter(([input]) => new URL(String(input)).hostname === "scontent.fbcdn.net")).toHaveLength(
      4
    );
    for (const table of ["contents", "media_assets", "admin_audit_log", "content_revisions"])
      expect(count(db, table)).toBe(0);
  });
  it("refuses legacy Video.post_id, ambiguous canonical and retired alias reservations before preview upload", async () => {
    const cases = [
      { slug: "facebook-" + alias + "-" + legacyPostId, canonical: "" },
      { slug: "unrelated", canonical: "https://example.test/legacy/" + postId + "9" },
      { redirect: "facebook-" + permalinkOnlyAlias + "-" + postId },
      { redirect: "facebook-" + permalinkOnlyAlias + "-" + legacyPostId }
    ];
    for (const row of cases) {
      const { env, db } = await makeEnv();
      if (row.redirect)
        db.prepare("INSERT INTO content_redirects(old_slug,new_slug,created_at,updated_at) VALUES(?,?,?,?)").run(
          row.redirect,
          "reserved",
          "2026-12-28",
          "2026-12-28"
        );
      else
        db.prepare("INSERT INTO contents(id,slug,type,status,title,canonical_url) VALUES(?,?,?,?,?,?)").run(
          "legacy",
          row.slug!,
          "news",
          "draft",
          "historic",
          row.canonical!
        );
      const fetch = reelFetch();
      vi.stubGlobal("fetch", fetch);
      expect((await authenticatedFetch(request(await reelRequestBody()), env)).status).toBe(409);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(count(db, "media_assets")).toBe(0);
    }
  });
});
