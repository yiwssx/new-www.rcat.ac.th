// @vitest-environment node
/* global URL, Response */
import { describe, expect, it, vi } from "vitest";
import { runImportTest, safeImportFailure } from "../../scripts/facebook/verify-publish-post.mjs";
import { facebookReelSourceDigest, FACEBOOK_REEL_IMPORT_FIELDS } from "../../shared/facebookImportScope.ts";
const ORIGIN = "https://fixture-worker.fixture-team.workers.dev";
const PAGE = "1111111111111111";
const POST = "2222222222222222";
const CATEGORY = "ผลงานและความภาคภูมิใจ";
const originalMessage = "ตัวอย่างข้อความต้นฉบับจากเพจทางการ";
const timestamp = "2026-12-28T02:00:00.000Z";
const now = Date.parse("2026-12-28T05:00:00Z");
const env = {
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: "a".repeat(40),
  EXPECTED_SHA: "a".repeat(40),
  FACEBOOK_IMPORT_SCOPE: JSON.stringify({
    accessAud: "a".repeat(64),
    pageId: PAGE,
    sourceAliases: [],
    permalinkAliases: ["3333333333333333"]
  }),
  FACEBOOK_IMPORT_WORKER_ORIGIN: ORIGIN,
  FACEBOOK_IMPORT_WORKER_NAME: "fixture-worker",
  FACEBOOK_IMPORT_ACCESS_ORIGIN: "https://fixture-team.cloudflareaccess.com",
  FACEBOOK_IMPORT_PUBLIC_ORIGIN: "https://example.edu",
  FACEBOOK_IMPORT_POST_ID: POST,
  FACEBOOK_IMPORT_CATEGORY: CATEGORY,
  FACEBOOK_IMPORT_ACCESS_CLIENT_ID: "fixture-client",
  FACEBOOK_IMPORT_ACCESS_CLIENT_SECRET: "fixture-access",
  FACEBOOK_IMPORT_AUTOMATION_TOKEN: "A".repeat(43),
  FACEBOOK_IMPORT_GRAPH_TOKEN: "fixture-graph",
  FACEBOOK_IMPORT_EXPIRY: "2026-12-29T05:00:00Z"
};
const options = { now, pause: async () => {} };
function fixture(overrides = {}) {
  const POST = overrides.post || env.FACEBOOK_IMPORT_POST_ID;
  const CATEGORY = overrides.category || env.FACEBOOK_IMPORT_CATEGORY;
  const SLUG = `facebook-${PAGE}-${POST}`,
    ID = `facebook-post-${PAGE}-${POST}`;
  const CANONICAL = overrides.reel
    ? `https://www.facebook.com/reel/${POST}/`
    : `https://www.facebook.com/3333333333333333/posts/${POST}`;
  const mediaId = `facebook-graph-${POST}-${"a".repeat(32)}`;
  let published = Boolean(overrides.existing);
  const mutations = [];
  const markers = [];
  const diagnostics = [];
  const denied = () =>
    new Response(null, {
      status: 302,
      headers: { Location: "https://fixture-team.cloudflareaccess.com/cdn-cgi/access/login/fixture" }
    });
  const fetcher = vi.fn(async (raw, init) => {
    const url = new URL(raw);
    expect(init.redirect).toBe("manual");
    const headers = init.headers || {};
    if (url.hostname === "graph.facebook.com") {
      expect(headers).toEqual({ Authorization: "Bearer fixture-graph" });
      if (overrides.reel) {
        if (url.pathname === "/v25.0/me") {
          expect(url.searchParams.get("fields")).toBe("id");
          return Response.json({ id: overrides.identity || PAGE });
        }
        expect(url.pathname).toBe("/v25.0/" + POST);
        expect(url.searchParams.get("fields")).toBe(FACEBOOK_REEL_IMPORT_FIELDS);
        return Response.json({
          id: POST,
          from: { id: PAGE },
          published: true,
          privacy: { value: "EVERYONE" },
          description: originalMessage,
          created_time: timestamp,
          permalink_url: "/reel/" + POST + "/",
          picture: "https://scontent.fbcdn.net/image.jpg?signature=fixture",
          ...overrides.graph
        });
      }
      expect(url.pathname).toBe(`/v25.0/${PAGE}_${POST}`);
      return Response.json({
        id: `${PAGE}_${POST}`,
        from: { id: PAGE },
        message: originalMessage,
        created_time: timestamp,
        permalink_url: CANONICAL,
        is_published: true,
        privacy: { value: "EVERYONE" },
        ...overrides.graph
      });
    }
    if (url.hostname === "example.edu") {
      expect(headers.Authorization).toBeUndefined();
      expect(headers["CF-Access-Client-Id"]).toBeUndefined();
      expect([`/content/${SLUG}`, "/news"]).toContain(url.pathname);
      return new Response(
        `<html>${originalMessage}<a href="${CANONICAL}">source</a><a href="/content/${SLUG}">post</a><img src="https://drive.google.com/thumbnail?id=fixtureFileId12345"></html>`,
        { headers: { "Content-Type": "text/html" } }
      );
    }
    expect(url.origin).toBe(ORIGIN);
    if (url.pathname === "/api/automation/rcat-boundary-probe") {
      expect(headers["CF-Access-Client-Id"]).toBe(env.FACEBOOK_IMPORT_ACCESS_CLIENT_ID);
      expect(headers.Authorization).toBeUndefined();
      return overrides.siblingOpen ? Response.json({ notFound: true }, { status: 404 }) : denied();
    }
    if (url.pathname === `/api/public/content/${SLUG}`) {
      expect(headers.Authorization).toBeUndefined();
      expect(headers["CF-Access-Client-Secret"]).toBeUndefined();
      if (!published) return Response.json({ error: "not found" }, { status: 404 });
      return Response.json({
        item: {
          id: ID,
          slug: SLUG,
          type: "news",
          status: "published",
          owner: "facebook-import",
          template: "facebook-embed",
          category: CATEGORY,
          title: originalMessage,
          canonicalUrl: CANONICAL,
          body: originalMessage,
          publishAt: timestamp,
          featuredMediaId: mediaId,
          mediaIds: [mediaId],
          updatedAt: timestamp,
          ...overrides.publicItem
        },
        media: [
          { id: mediaId, type: "image", owner: "facebook-import", mimeType: "image/jpeg", fileId: "fixtureFileId12345" }
        ]
      });
    }
    expect(url.pathname).toBe("/api/automation/facebook-import");
    expect(init.method).toBe("POST");
    if (!headers["CF-Access-Client-Id"])
      return overrides.unauthOpen ? Response.json({ error: "Facebook import unavailable" }, { status: 503 }) : denied();
    expect(headers["CF-Access-Client-Secret"]).toBe(env.FACEBOOK_IMPORT_ACCESS_CLIENT_SECRET);
    if (!headers.Authorization && overrides.boundaryResponse) return overrides.boundaryResponse;
    if (!headers.Authorization)
      return overrides.disabled
        ? Response.json({ error: "Facebook import unavailable" }, { status: 503 })
        : Response.json({ error: "invalid service authorization" }, { status: 401 });
    expect(headers.Authorization).toBe(`Bearer ${env.FACEBOOK_IMPORT_AUTOMATION_TOKEN}`);
    if (init.body === "{}") {
      diagnostics.push(init.body);
      return overrides.diagnoseResponse || Response.json({ error: "unsupported import scope" }, { status: 422 });
    }
    expect(JSON.parse(init.body)).toEqual(
      overrides.reel
        ? {
            pageId: PAGE,
            postId: POST,
            category: CATEGORY,
            kind: "reel",
            editorialReviewed: true,
            sourceDigest: overrides.digest
          }
        : { pageId: PAGE, postId: POST, category: CATEGORY }
    );
    mutations.push(JSON.parse(init.body));
    if (overrides.networkFail) throw new Error("sensitive fixture");
    if (overrides.publishResponse) return overrides.publishResponse;
    if (published) return Response.json({ error: "source already exists or conflicts" }, { status: 409 });
    published = true;
    return Response.json({ id: ID, slug: SLUG, revision: 1 }, { status: 201 });
  });
  return { fetcher, mutations, markers, diagnostics, opts: { ...options, report: (marker) => markers.push(marker) } };
}
describe("reusable protected one-post caller test", () => {
  it("verifies no Access bypass, unrelated protected route, and disabled Worker with no authorized import mutation", async () => {
    const f = fixture({ disabled: true });
    expect(await runImportTest("verify-disabled", env, f.fetcher, f.opts)).toBe("ACCESS_EXACT_AND_IMPORT_DISABLED");
    expect(f.mutations).toHaveLength(0);
    expect(f.fetcher).toHaveBeenCalledTimes(3);
  });
  it("reports only fixed status and response categories for the authorized disabled boundary, with no mutation", async () => {
    for (const [response, diagnostic] of [
      [
        new Response(null, {
          status: 302,
          headers: { Location: "https://fixture-team.cloudflareaccess.com/cdn-cgi/access/login/private" }
        }),
        "HTTP=302; KIND=ACCESS_LOGIN_REDIRECT"
      ],
      [
        new Response("private credential fixture", { status: 401, headers: { "Content-Type": "text/html" } }),
        "HTTP=401; KIND=NON_JSON"
      ],
      [
        Response.json({ error: "interactive or query authentication forbidden", detail: "private" }, { status: 403 }),
        "HTTP=403; KIND=WORKER_INTERACTIVE_GUARD"
      ],
      [
        Response.json({ error: "invalid service authorization" }, { status: 401 }),
        "HTTP=401; KIND=WORKER_BEARER_GUARD"
      ],
      [Response.json({ error: "private credential fixture" }, { status: 404 }), "HTTP=404; KIND=OTHER_JSON"],
      [
        new Response("private credential fixture", { status: 403, headers: { "Content-Type": "application/json" } }),
        "HTTP=403; KIND=JSON_UNREADABLE"
      ]
    ]) {
      const f = fixture({ disabled: true, boundaryResponse: response });
      const error = await runImportTest("verify-disabled", env, f.fetcher, f.opts).catch((reason) => reason);
      expect(safeImportFailure(error)).toBe(`WORKER_AUTH_BOUNDARY_REFUSED; ${diagnostic}`);
      expect(safeImportFailure(error)).not.toContain("private");
      expect(f.mutations).toHaveLength(0);
      expect(f.markers).toEqual([]);
      expect(f.fetcher).toHaveBeenCalledTimes(3);
    }
    expect(safeImportFailure(new Error("private credential fixture"))).toBe("IMPORT_TEST_REFUSED");
  });
  it("classifies each new exact static worker transport guard without exposing metadata", async () => {
    for (const [error, kind] of [
      ["request origin forbidden", "WORKER_ORIGIN_GUARD"],
      ["query authentication forbidden", "WORKER_QUERY_GUARD"],
      ["interactive cookie forbidden", "WORKER_COOKIE_GUARD"],
      ["Access context refused", "WORKER_ACCESS_CONTEXT_GUARD"],
      ["Access cookie context refused", "WORKER_ACCESS_CONTEXT_GUARD"],
      ["Access cookie assertion refused", "WORKER_ACCESS_ASSERTION_GUARD"],
      ["Access cookie identity refused", "WORKER_ACCESS_IDENTITY_GUARD"]
    ]) {
      const f = fixture({ disabled: true, boundaryResponse: Response.json({ error }, { status: 403 }) });
      const failure = await runImportTest("verify-disabled", env, f.fetcher, f.opts).catch((reason) => reason);
      expect(safeImportFailure(failure)).toBe(`WORKER_AUTH_BOUNDARY_REFUSED; HTTP=403; KIND=${kind}`);
      expect(f.mutations).toEqual([]);
    }
  });
  it("reports only allowlisted signed-assertion guard diagnostics", async () => {
    for (const diagnostic of [
      "JWT_FORMAT_REFUSED",
      "JWT_ISSUER_REFUSED",
      "JWT_AUDIENCE_REFUSED",
      "JWT_IDENTITY_REFUSED",
      "JWT_TIME_REFUSED",
      "JWT_JWKS_TRANSPORT_REFUSED",
      "JWT_JWKS_RESPONSE_REFUSED",
      "JWT_KID_REFUSED",
      "JWT_SIGNATURE_REFUSED",
      "private fixture"
    ]) {
      const f = fixture({
        disabled: true,
        boundaryResponse: Response.json({ error: "Access cookie identity refused", diagnostic }, { status: 403 })
      });
      const error = await runImportTest("verify-disabled", env, f.fetcher, f.opts).catch((reason) => reason);
      const expected = diagnostic === "private fixture" ? "WORKER_ACCESS_IDENTITY_GUARD" : "WORKER_" + diagnostic;
      expect(safeImportFailure(error)).toBe("WORKER_AUTH_BOUNDARY_REFUSED; HTTP=403; KIND=" + expected);
      expect(f.mutations).toEqual([]);
    }
  });
  it("diagnoses only the fixed empty body with a valid bearer, independent of source input, without publishing", async () => {
    const f = fixture();
    expect(
      await runImportTest(
        "diagnose",
        { ...env, FACEBOOK_IMPORT_GRAPH_TOKEN: "", FACEBOOK_IMPORT_POST_ID: "", FACEBOOK_IMPORT_CATEGORY: "" },
        f.fetcher,
        f.opts
      )
    ).toBe("DIAGNOSE_BEARER_AND_SCOPE_GUARD_PASS; HTTP=422; KIND=WORKER_SCOPE_GUARD; NO_PUBLISH");
    expect(f.diagnostics).toEqual(["{}"]);
    expect(f.mutations).toEqual([]);
    expect(f.markers).toEqual([]);
    expect(f.fetcher).toHaveBeenCalledTimes(4);
    expect(f.fetcher.mock.calls.every(([url]) => new URL(url).origin === ORIGIN)).toBe(true);
  });
  it("refuses invalid credentials and unexpected diagnostic guard outcomes without a valid publication body", async () => {
    for (const [response, diagnostic] of [
      [
        Response.json({ error: "invalid service authorization", secret: "private" }, { status: 401 }),
        "HTTP=401; KIND=WORKER_BEARER_GUARD"
      ],
      [Response.json({ error: "Facebook import rate limited" }, { status: 429 }), "HTTP=429; KIND=WORKER_RATE_LIMITED"],
      [Response.json({ error: "secret private" }, { status: 422 }), "HTTP=422; KIND=OTHER_JSON"],
      [Response.json({ id: "private" }, { status: 201 }), "HTTP=201; KIND=OTHER_JSON"]
    ]) {
      const f = fixture({ diagnoseResponse: response });
      const error = await runImportTest("diagnose", env, f.fetcher, f.opts).catch((reason) => reason);
      expect(safeImportFailure(error)).toBe("DIAGNOSE_BOUNDARY_REFUSED; " + diagnostic);
      expect(f.diagnostics).toEqual(["{}"]);
      expect(f.mutations).toEqual([]);
      expect(f.fetcher).toHaveBeenCalledTimes(4);
    }
    const f = fixture();
    await expect(
      runImportTest("diagnose", { ...env, FACEBOOK_IMPORT_AUTOMATION_TOKEN: "" }, f.fetcher, f.opts)
    ).rejects.toThrow("IMPORT_CREDENTIALS_MISSING");
    expect(f.fetcher).not.toHaveBeenCalled();
  });
  it("classifies a non-201 publication without printing remote payload or replaying", async () => {
    for (const [message, status, kind] of [
      ["invalid service authorization", 401, "WORKER_BEARER_GUARD"],
      ["Facebook source unavailable", 502, "WORKER_GRAPH_UNAVAILABLE"],
      ["source image is not a usable verified raster", 422, "WORKER_RASTER_REFUSED"],
      ["import media unavailable", 502, "WORKER_MEDIA_UNAVAILABLE"],
      ["Facebook import unavailable", 502, "WORKER_UNEXPECTED_FAILURE"],
      ["source already exists or conflicts", 409, "WORKER_SOURCE_CONFLICT"],
      ["private response with token value", 500, "OTHER_JSON"]
    ]) {
      const f = fixture({ publishResponse: Response.json({ error: message, detail: "private" }, { status }) });
      const error = await runImportTest("publish-one", env, f.fetcher, f.opts).catch((reason) => reason);
      expect(safeImportFailure(error)).toBe(`PUBLISH_REFUSED_OR_UNCERTAIN; HTTP=${status}; KIND=${kind}`);
      expect(f.mutations).toHaveLength(1);
      expect(f.markers).toEqual(["PUBLISH_REQUEST_STARTED; DO_NOT_REPLAY_IF_UNCERTAIN"]);
    }
  });
  it("publishes only the explicitly selected source, independently matches Graph body/media, then confirms dedup and unchanged row", async () => {
    const f = fixture();
    expect(await runImportTest("publish-one", env, f.fetcher, f.opts)).toBe(
      "EXACT_POST_PUBLISHED; PUBLIC_SOURCE_MEDIA_AND_DEDUPE_PASS"
    );
    expect(f.mutations).toEqual(Array.from({ length: 2 }, () => ({ pageId: PAGE, postId: POST, category: CATEGORY })));
    expect(f.markers).toEqual(["PUBLISH_REQUEST_STARTED; DO_NOT_REPLAY_IF_UNCERTAIN", "PUBLISH_RECEIPT_EXACT"]);
  });
  it("uses a second explicit numeric post and category, not the first fixture", async () => {
    const selection = { post: "4444444444444444", category: "กิจกรรม" };
    const f = fixture(selection);
    expect(
      await runImportTest(
        "publish-one",
        { ...env, FACEBOOK_IMPORT_POST_ID: selection.post, FACEBOOK_IMPORT_CATEGORY: selection.category },
        f.fetcher,
        f.opts
      )
    ).toBe("EXACT_POST_PUBLISHED; PUBLIC_SOURCE_MEDIA_AND_DEDUPE_PASS");
    expect(f.mutations).toEqual(
      Array.from({ length: 2 }, () => ({ pageId: PAGE, postId: selection.post, category: selection.category }))
    );
  });
  it("blocks incorrect source, expiry, operation, or missing token before provider calls", async () => {
    const f = fixture();
    for (const overrides of [
      { GITHUB_REF: "refs/heads/not-main" },
      { EXPECTED_SHA: "b".repeat(40) },
      { FACEBOOK_IMPORT_ACCESS_CLIENT_SECRET: "" },
      { FACEBOOK_IMPORT_AUTOMATION_TOKEN: "" },
      { FACEBOOK_IMPORT_SCOPE: "{}" },
      { FACEBOOK_IMPORT_POST_ID: "1/../../evil" },
      { FACEBOOK_IMPORT_POST_ID: "" },
      { FACEBOOK_IMPORT_CATEGORY: "" },
      { FACEBOOK_IMPORT_CATEGORY: "arbitrary" },
      { FACEBOOK_IMPORT_WORKER_ORIGIN: "https://evil.fixture-team.workers.dev" },
      { FACEBOOK_IMPORT_ACCESS_ORIGIN: "https://evil.example" },
      { FACEBOOK_IMPORT_PUBLIC_ORIGIN: "https://example.edu/path" },
      { FACEBOOK_IMPORT_EXPIRY: "2027-01-01T05:00:00Z" }
    ])
      await expect(runImportTest("publish-one", { ...env, ...overrides }, f.fetcher, f.opts)).rejects.toThrow();
    await expect(runImportTest("wrong", env, f.fetcher, f.opts)).rejects.toThrow("OPERATION_REFUSED");
    expect(f.fetcher).not.toHaveBeenCalled();
  });
  it("does not publish if Access scope, source proof, or public absence is not exact", async () => {
    for (const overrides of [
      { siblingOpen: true },
      { unauthOpen: true },
      { graph: { is_published: false } },
      { graph: { permalink_url: "https://www.facebook.com/55555555/posts/2222222222222222" } },
      { existing: true }
    ]) {
      const f = fixture(overrides);
      await expect(runImportTest("publish-one", env, f.fetcher, f.opts)).rejects.toThrow();
      expect(f.mutations).toHaveLength(0);
    }
  });
  it("never automatically retries ambiguous publication or duplicate-tests a mismatched public source", async () => {
    for (const overrides of [{ networkFail: true }, { publicItem: { body: "wrong" } }]) {
      const f = fixture(overrides);
      await expect(runImportTest("publish-one", env, f.fetcher, f.opts)).rejects.toThrow();
      expect(f.mutations).toHaveLength(1);
      expect(f.markers[0]).toContain("DO_NOT_REPLAY");
    }
  });
  it("verifies an existing official post without Access or bearer credentials and with GET only", async () => {
    const f = fixture({ existing: true });
    expect(
      await runImportTest(
        "verify-existing",
        {
          ...env,
          FACEBOOK_IMPORT_ACCESS_CLIENT_ID: "",
          FACEBOOK_IMPORT_ACCESS_CLIENT_SECRET: "",
          FACEBOOK_IMPORT_AUTOMATION_TOKEN: ""
        },
        f.fetcher,
        f.opts
      )
    ).toBe("EXACT_EXISTING_POST_VERIFIED; PUBLIC_SOURCE_MEDIA_AND_LISTING_PASS; NO_PUBLISH");
    expect(f.mutations).toEqual([]);
    expect(f.markers).toEqual([]);
    expect(f.fetcher).toHaveBeenCalledTimes(4);
    expect(f.fetcher.mock.calls.every(([, init]) => !init.method || init.method === "GET")).toBe(true);
  });
  it("refuses existing-source mismatch or absence without any publication", async () => {
    for (const override of [{ existing: false }, { existing: true, publicItem: { body: "wrong" } }]) {
      const f = fixture(override);
      await expect(runImportTest("verify-existing", env, f.fetcher, f.opts)).rejects.toThrow();
      expect(f.mutations).toEqual([]);
      expect(f.fetcher.mock.calls.every(([, init]) => !init.method || init.method === "GET")).toBe(true);
    }
  });
});

describe("protected one-Reel caller and read-only receipt", () => {
  async function reviewed() {
    const digest = await facebookReelSourceDigest(
      POST,
      "https://www.facebook.com/reel/" + POST + "/",
      originalMessage,
      timestamp
    );
    return {
      digest,
      config: { ...env, FACEBOOK_IMPORT_REEL_SOURCE_DIGEST: digest, FACEBOOK_IMPORT_REEL_EDITORIAL_REVIEW: "true" }
    };
  }
  it("uses independent Video proof and exact reviewed digest, then validates the public source/preview and duplicate refusal", async () => {
    const { digest, config } = await reviewed();
    const f = fixture({ reel: true, digest });
    expect(await runImportTest("publish-reel", config, f.fetcher, f.opts)).toBe(
      "EXACT_REEL_PUBLISHED; PUBLIC_SOURCE_MEDIA_AND_DEDUPE_PASS"
    );
    expect(f.mutations).toHaveLength(2);
    expect(f.mutations[0]).toEqual(f.mutations[1]);
    expect(f.markers).toEqual(["PUBLISH_REQUEST_STARTED; DO_NOT_REPLAY_IF_UNCERTAIN", "PUBLISH_RECEIPT_EXACT"]);
    const read = fixture({ reel: true, digest, existing: true });
    expect(
      await runImportTest(
        "verify-existing-reel",
        {
          ...config,
          FACEBOOK_IMPORT_ACCESS_CLIENT_ID: "",
          FACEBOOK_IMPORT_ACCESS_CLIENT_SECRET: "",
          FACEBOOK_IMPORT_AUTOMATION_TOKEN: ""
        },
        read.fetcher,
        read.opts
      )
    ).toBe("EXACT_EXISTING_REEL_VERIFIED; PUBLIC_SOURCE_MEDIA_AND_LISTING_PASS; NO_PUBLISH");
    expect(read.mutations).toEqual([]);
    expect(read.fetcher.mock.calls.every(([, init]) => init.method !== "POST")).toBe(true);
  });
  it("rejects unapproved, stale, foreign, missing-caption or unsafe sources without publication", async () => {
    const { digest, config } = await reviewed();
    for (const change of [
      { FACEBOOK_IMPORT_REEL_EDITORIAL_REVIEW: "false" },
      { FACEBOOK_IMPORT_REEL_SOURCE_DIGEST: "bad" }
    ]) {
      const f = fixture({ reel: true, digest });
      await expect(runImportTest("publish-reel", { ...config, ...change }, f.fetcher, f.opts)).rejects.toThrow(
        "IMPORT_SELECTION_REFUSED"
      );
      expect(f.fetcher).not.toHaveBeenCalled();
    }
    const wrongPage = fixture({ reel: true, digest, identity: "3333333333333333" });
    await expect(runImportTest("publish-reel", config, wrongPage.fetcher, wrongPage.opts)).rejects.toThrow(
      "GRAPH_IDENTITY_REFUSED"
    );
    expect(wrongPage.mutations).toEqual([]);
    for (const graph of [
      { description: "changed caption" },
      { description: null },
      { description: "จดหมายข่าว" },
      { from: { id: "3333333333333333" } },
      { permalink_url: "//evil.test/reel/" + POST },
      { picture: "https://fbcdn.net.evil.test/image.jpg" },
      { published: false }
    ]) {
      const f = fixture({ reel: true, digest, graph });
      await expect(runImportTest("publish-reel", config, f.fetcher, f.opts)).rejects.toThrow("GRAPH_IDENTITY_REFUSED");
      expect(f.mutations).toEqual([]);
    }
  });
  it("does not replay an uncertain Reel publication and rejects mismatched public receipt", async () => {
    const { digest, config } = await reviewed();
    const f = fixture({ reel: true, digest, networkFail: true });
    await expect(runImportTest("publish-reel", config, f.fetcher, f.opts)).rejects.toThrow("NETWORK_REFUSED");
    expect(f.mutations).toHaveLength(1);
    const bad = fixture({ reel: true, digest, existing: true, publicItem: { title: "different" } });
    await expect(runImportTest("verify-existing-reel", config, bad.fetcher, bad.opts)).rejects.toThrow(
      "PUBLIC_SOURCE_MISMATCH"
    );
    expect(bad.mutations).toEqual([]);
  });
});
