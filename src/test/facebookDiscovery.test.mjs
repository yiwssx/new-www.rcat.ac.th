// @vitest-environment node
/* global Response, URL */
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { discoverPage } from "../../scripts/facebook/page-discovery.mjs";
import { readSnapshot, SNAPSHOT_SQL } from "../../scripts/facebook/discovery-snapshot.mjs";
import { FACEBOOK_IMPORT_GRAPH, facebookReelSourceDigest } from "../../shared/facebookImportScope.ts";
import { PRODUCTION_D1_RESOURCE_NAME } from "../../cloudflare/public-api/scripts/productionResource.mjs";

const page = "1".repeat(12),
  alias = "2".repeat(12),
  link = "3".repeat(12);
const env = {
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: "a".repeat(40),
  EXPECTED_SHA: "a".repeat(40),
  FACEBOOK_IMPORT_SCOPE: JSON.stringify({
    pageId: page,
    sourceAliases: [alias],
    permalinkAliases: [link],
    accessAud: "b".repeat(64)
  }),
  FACEBOOK_IMPORT_OPERATION: "discovery",
  FACEBOOK_IMPORT_GRAPH_TOKEN: "fixture-graph"
};
const snapshot = [{ id: "existing", slug: "news", canonical_url: "", snapshot_total: 1 }];
const id = (n) => String(100000000 + n);
function post(n) {
  return {
    id: page + "_" + id(n),
    from: { id: alias },
    created_time: "2025-01-01T00:00:00Z",
    message: "กิจกรรม\nรายละเอียด",
    is_published: true,
    privacy: { value: "EVERYONE" },
    permalink_url: `https://www.facebook.com/${link}/posts/${id(n)}`
  };
}
const reel = {
  id: id(1),
  from: { id: page },
  created_time: post(1).created_time,
  description: "กิจกรรมวิดีโอ\nรายละเอียด",
  published: true,
  privacy: { value: "EVERYONE" },
  permalink_url: "https://www.facebook.com/reel/" + id(1) + "/",
  picture: "https://scontent.fbcdn.net/preview.jpg?signature=sensitive",
  post_id: page + "_" + id(101)
};
function batch(data, after) {
  return {
    data,
    ...(after ? { paging: { next: "https://evil.invalid/?access_token=secret", cursors: { after } } } : {})
  };
}
function runner(pages, overrides = {}, rows = snapshot, identity = page, details = {}) {
  const log = vi.fn();
  let index = 0;
  const fetcher = vi.fn(async (raw) => {
    if (raw === FACEBOOK_IMPORT_GRAPH + "/me?fields=id") return Response.json({ id: identity });
    const url = new URL(raw);
    if (/^\/v25\.0\/\d{8,25}$/.test(url.pathname)) {
      const result = details[url.pathname.split("/").at(-1)];
      return result instanceof Response
        ? result
        : Response.json(result || { error: { code: 100 } }, result ? {} : { status: 400 });
    }
    const result = pages[index++];
    return result instanceof Response ? result : Response.json(result);
  });
  return {
    fetcher,
    logs: () => log.mock.calls.flat().join("\n"),
    run: () => discoverPage({ ...env, ...overrides }, rows, fetcher, log)
  };
}
const reels = { FACEBOOK_IMPORT_OPERATION: "reels-probe" };

describe("protected read-only Facebook discovery", () => {
  it("caps pages, rebuilds GETs, suppresses repeats and resumes at the precise same-second boundary", async () => {
    const a = runner([batch([post(1)], "opaque+1"), batch([post(1), post(2)], "opaque2"), batch([post(3)], "opaque3")]);
    const { reviews, duplicates, next } = await a.run();
    expect(reviews.map((x) => x.postId)).toEqual([id(1), id(2), id(3)]);
    expect(duplicates).toBe(1);
    expect(next).toBeTruthy();
    expect(a.fetcher).toHaveBeenCalledTimes(4);
    for (const [i, [raw, init]] of a.fetcher.mock.calls.entries()) {
      const u = new URL(raw);
      expect(u.origin + u.pathname).toBe(FACEBOOK_IMPORT_GRAPH + (i ? "/" + page + "/posts" : "/me"));
      expect(init).toMatchObject({
        method: "GET",
        redirect: "manual",
        cache: "no-store",
        headers: { Authorization: "Bearer fixture-graph" }
      });
      expect(init.body).toBeUndefined();
      if (i) expect(u.searchParams.get("limit")).toBe("10");
      expect(u.searchParams.get("after")).toBe([null, null, "opaque+1", "opaque2"][i]);
    }
    expect(a.logs()).not.toMatch(/opaque|evil|secret|fixture|รายละเอียด|category/);
    const b = runner([batch([post(1), post(3), post(4)])], { FACEBOOK_IMPORT_CONTINUATION: next });
    expect(await b.run()).toMatchObject({ reviews: [{ postId: id(4) }], next: null });
    expect(new URL(b.fetcher.mock.calls[1][0]).searchParams.get("until")).toBe("1735689601");
    await expect(runner([batch([post(2)])], { FACEBOOK_IMPORT_CONTINUATION: next }).run()).rejects.toThrow("BOUNDARY");
  });
  it("supports time-only paging without revealing a rejected boundary or following next URLs", async () => {
    const r = runner([
      { data: [{ ...post(9), privacy: { value: "SELF" } }], paging: { next: "https://evil.invalid/?token=sensitive" } }
    ]);
    const { next, reviews } = await r.run();
    expect(next).toMatch(/^post-1735689600-[a-f0-9]{32}$/);
    expect(reviews).toEqual([]);
    expect(r.fetcher).toHaveBeenCalledTimes(2);
    expect(r.logs()).not.toContain(id(9));
    expect(r.logs()).not.toMatch(/sensitive|evil/);
  });
  it("rejects unsafe or cyclic cursors and oversized pages without partial reviews", async () => {
    for (const pages of [
      [batch([post(1)], "x"), batch([], "x")],
      [batch([], "x&token=bad")],
      [batch(Array(11).fill(post(1)))]
    ]) {
      const r = runner(pages);
      await expect(r.run()).rejects.toThrow();
      expect(r.logs()).not.toContain("REVIEW=");
    }
  });
  it("excludes non-public, foreign, mismatched and ambiguous sources; never generates editorial text", async () => {
    const p = post(1);
    const invalid = [
      { from: { id: link } },
      { id: link + "_" + id(1) },
      { privacy: { value: "SELF" } },
      { targeting: { countries: ["TH"] } },
      { is_published: false },
      { permalink_url: p.permalink_url + "?access_token=secret" },
      { permalink_url: reel.permalink_url },
      { message: " " },
      { created_time: "invalid" },
      { attachments: { data: [{ type: "reel" }] } }
    ];
    const r = runner([batch(invalid.map((x) => ({ ...p, ...x })))]);
    expect(await r.run()).toMatchObject({ reviews: [], excluded: 10 });
    expect(r.logs()).not.toContain("secret");
  });
  it("excludes newsletter variants and flags uncertain issues for editorial review", async () => {
    const r = runner([
      batch(
        ["จดหมาย\u200bข่าว", "NewS letter", "ฉบับที่ 3", "กิจกรรม\nจดหมายข่าว"].map((message, n) => ({ ...post(n), message }))
      )
    ]);
    expect(await r.run()).toMatchObject({
      reviews: [{ kind: "post", title: "ฉบับที่ 3", newsletterReviewRequired: true, editorialReviewRequired: true }],
      excluded: 3
    });
    expect(r.logs()).not.toMatch(/category|จดหมาย/);
  });
  it("reconciles every lifecycle, alias ID, slug, canonical URL and redirect with a fixed local SQL fixture", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(
        "CREATE TABLE contents(id,slug,canonical_url,status,deleted_at); CREATE TABLE content_redirects(old_slug);"
      );
      db.prepare("INSERT INTO contents VALUES(?,?,?,?,?)").run(
        "facebook-post-" + alias + "-" + id(1),
        "renamed",
        "",
        "draft",
        ""
      );
      db.prepare("INSERT INTO contents VALUES(?,?,?,?,?)").run(
        "other",
        "facebook-" + link + "-" + id(2),
        "",
        "archived",
        "deleted"
      );
      db.prepare("INSERT INTO contents VALUES(?,?,?,?,?)").run(
        "history",
        "custom",
        "https://m.facebook.com/story.php?id=" + link + "&story_fbid=" + id(3),
        "published",
        ""
      );
      db.prepare("INSERT INTO content_redirects VALUES(?)").run("facebook-" + alias + "-" + id(4));
      const rows = db.prepare(SNAPSHOT_SQL).all();
      const r = runner([batch([1, 2, 3, 4, 5].map(post))], {}, rows);
      expect(await r.run()).toMatchObject({ reviews: [{ postId: id(5) }], duplicates: 4 });
      expect(r.logs()).not.toMatch(/renamed|history|custom/);
      await expect(runner([], {}, rows.slice(1)).run()).rejects.toThrow("complete authoritative");
    } finally {
      db.close();
    }
  });
  it("preserves ambiguous numeric matches for review and suppresses only confirmed duplicates", async () => {
    const raw = [
      {
        id: "longer-id",
        slug: "different",
        canonical_url: "https://www.facebook.com/" + link + "/posts/" + id(1) + "0"
      },
      { id: "unrelated-url", slug: "article", canonical_url: "https://example.invalid/news/" + id(2) },
      { id: "unknown-" + id(3), slug: "legacy", canonical_url: "" },
      { id: "facebook-post-" + alias + "-" + id(4), slug: "renamed", canonical_url: "" },
      {
        id: "other",
        slug: "recent",
        canonical_url: "https://m.facebook.com/story.php?id=" + link + "&story_fbid=" + id(5)
      },
      { id: "redirect:facebook-" + alias + "-" + id(6), slug: "facebook-" + alias + "-" + id(6), canonical_url: "" },
      { id: "facebook-post-" + page + "-" + id(7), slug: "renamed-7", canonical_url: "" },
      { id: "mixed-" + id(7), slug: "unrelated", canonical_url: "" },
      {
        id: "foreign",
        slug: "foreign-post",
        canonical_url: "https://www.facebook.com/" + id(90) + "/posts/" + id(8)
      }
    ];
    const rows = raw.map((row) => ({ ...row, snapshot_total: raw.length }));
    const r = runner([batch([1, 2, 3, 4, 5, 6, 7, 8, 9].map(post))], {}, rows);
    const result = await r.run();
    expect(result).toMatchObject({ duplicates: 3, ambiguous: 5 });
    expect(
      result.reviews.map(({ postId, dedupState, dedupReviewRequired }) => ({ postId, dedupState, dedupReviewRequired }))
    ).toEqual([
      { postId: id(1), dedupState: "AMBIGUOUS", dedupReviewRequired: true },
      { postId: id(2), dedupState: "AMBIGUOUS", dedupReviewRequired: true },
      { postId: id(3), dedupState: "AMBIGUOUS", dedupReviewRequired: true },
      { postId: id(7), dedupState: "CONFIRMED_AND_AMBIGUOUS", dedupReviewRequired: true },
      { postId: id(8), dedupState: "AMBIGUOUS", dedupReviewRequired: true },
      { postId: id(9), dedupState: "NO_MATCH_IN_SNAPSHOT", dedupReviewRequired: false }
    ]);
    expect(result.reviews.every((item) => item.editorialReviewRequired)).toBe(true);
    expect(r.logs()).not.toMatch(/example.invalid|longer-id|unrelated-url|mixed-|foreign-post|renamed-7/);
  });
  it("treats exact Reel paths as duplicates and other numeric or query matches as ambiguous", async () => {
    const row = (canonical_url) => [{ ...snapshot[0], canonical_url }];
    for (const canonical of ["https://m.facebook.com/reel/" + id(1), "https://www.facebook.com/reel/" + id(1) + "/"]) {
      expect(await runner([batch([reel])], reels, row(canonical)).run()).toMatchObject({
        duplicates: 1,
        ambiguous: 0,
        reviews: []
      });
    }
    for (const canonical of [
      "https://www.facebook.com/reel/" + id(1) + "0",
      "https://www.facebook.com/reel/" + id(1) + "?tracking=private",
      "https://example.invalid/reel/" + id(1)
    ]) {
      const r = runner([batch([reel])], reels, row(canonical));
      expect(await r.run()).toMatchObject({
        duplicates: 0,
        ambiguous: 1,
        reviews: [{ kind: "reel", dedupReviewRequired: true, dedupState: "AMBIGUOUS" }]
      });
      expect(r.logs()).not.toMatch(/tracking|private|example.invalid/);
    }
  });
  it("uses the Reel edge and Video evidence only, with no preview fetch or signed URL logging", async () => {
    const r = runner([batch([reel, post(2)])], reels);
    expect(await r.run()).toMatchObject({
      reviews: [{ kind: "reel", title: "กิจกรรมวิดีโอ", permalink: reel.permalink_url }],
      excluded: 1
    });
    const [raw, init] = r.fetcher.mock.calls[1];
    expect(raw).toContain(FACEBOOK_IMPORT_GRAPH + "/" + page + "/video_reels?");
    expect(new URL(raw).searchParams.get("fields")).toBe(
      "id,from{id},published,privacy,permalink_url,description,picture,created_time,post_id"
    );
    expect(init.method).toBe("GET");
    expect(r.fetcher).toHaveBeenCalledTimes(2);
    expect(r.logs()).not.toMatch(/signature|sensitive|fbcdn|รายละเอียด/);
    expect(
      await runner([batch([reel])], reels, [{ ...snapshot[0], canonical_url: reel.permalink_url }]).run()
    ).toMatchObject({ duplicates: 1, reviews: [] });
  });
  it("never promotes an ordinary video, foreign or incomplete Reel", async () => {
    const changes = [
      { from: { id: link } },
      { published: false },
      { privacy: null },
      { privacy: { value: "SELF" } },
      { description: "" },
      { permalink_url: post(1).permalink_url },
      { permalink_url: reel.permalink_url + "?secret=x" },
      { id: id(2) },
      { picture: "https://fbcdn.net.evil.invalid/image" },
      { picture: null }
    ];
    expect(await runner([batch(changes.map((x) => ({ ...reel, ...x })))], reels).run()).toMatchObject({
      reviews: [],
      excluded: 10
    });
  });
  it("counts fixed Reel rejection reasons without changing acceptance or logging rejected data", async () => {
    const cases = [
      ["ID_MISSING", { id: null }],
      ["ID_INVALID", { id: "private-id" }],
      ["OWNER_MISSING", { from: null }],
      ["OWNER_NOT_IN_SCOPE", { from: { id: "private-owner" } }],
      ["PUBLISHED_MISSING", { published: null }],
      ["PUBLISHED_NOT_TRUE", { published: "true" }],
      ["PRIVACY_MISSING", { privacy: null }],
      ["PRIVACY_SHAPE_INVALID", { privacy: "EVERYONE" }],
      ["PRIVACY_VALUE_MISSING", { privacy: {} }],
      ["PRIVACY_NOT_PUBLIC", { privacy: { value: "private-audience" } }],
      ["PRIVACY_RESTRICTED", { privacy: { value: "EVERYONE", allow: "private-list" } }],
      ["TARGETING_RESTRICTED", { targeting: { country: "private-target" } }],
      ["PREVIEW_MISSING", { picture: null }],
      ["PREVIEW_FORMAT_INVALID", { picture: { url: "private-preview" } }],
      ["PREVIEW_HOST_INVALID", { picture: "https://private-host.invalid/image" }],
      ["PERMALINK_MISSING", { permalink_url: null }],
      ["PERMALINK_FORMAT_INVALID", { permalink_url: "not-a-url" }],
      ["PERMALINK_RELATIVE_UNSAFE", { permalink_url: "//private.invalid/reel/" + id(1) }],
      ["PERMALINK_UNSAFE", { permalink_url: "https://private.invalid/reel/" + id(1) }],
      ["PERMALINK_QUERY", { permalink_url: reel.permalink_url + "?private=query" }],
      ["PERMALINK_ID_MISMATCH", { permalink_url: "https://www.facebook.com/reel/" + id(2) }],
      ["PERMALINK_PATH_UNSUPPORTED", { permalink_url: "https://www.facebook.com/watch/" + id(1) }],
      ["DATE_MISSING", { created_time: null }],
      ["DATE_INVALID", { created_time: "private-date" }],
      ["DESCRIPTION_MISSING", { description: null }],
      ["DESCRIPTION_INVALID", { description: "" }],
      ["DESCRIPTION_TOO_LONG", { description: "private-long".repeat(1100) }],
      ["DESCRIPTION_UNSAFE", { description: "access_token=private-value" }],
      ["NEWSLETTER", { description: "จดหมายข่าว private-caption" }],
      ["TITLE_INVALID", { description: "ชื่อ\u0001private-title" }]
    ];
    const collect = (log) =>
      JSON.parse(
        log
          .split("\n")
          .find((line) => line.startsWith("REELS_EXCLUSION_REASONS="))
          .split("=")[1]
          .split(";")[0]
      );
    const rows = cases.map(([, changes]) => ({ ...reel, ...changes }));
    const r = runner([batch(rows.slice(0, 10), "a"), batch(rows.slice(10, 20), "b"), batch(rows.slice(20))], reels);
    const result = await r.run();
    expect(result).toMatchObject({ reviews: [], duplicates: 0, excluded: cases.length });
    const report = collect(r.logs());
    expect(report.excluded).toBe(cases.length);
    expect(report.primary).toEqual(Object.fromEntries(cases.map(([name]) => [name, 1])));
    expect(report.overlapping).toEqual(report.primary);
    expect(r.logs()).not.toMatch(
      /private-|private=query|access_token|fbcdn|10000000|signature|not-a-url|fixture-graph/
    );

    const mixed = { id: "private-mixed" };
    const a = runner([batch([mixed, reel])], reels);
    const accepted = await runner([batch([reel])], reels).run();
    const actual = await a.run();
    expect(actual.reviews).toEqual(accepted.reviews);
    expect(actual.excluded).toBe(1);
    expect(collect(a.logs())).toEqual({
      excluded: 1,
      primary: { ID_INVALID: 1 },
      overlapping: {
        ID_INVALID: 1,
        OWNER_MISSING: 1,
        PUBLISHED_MISSING: 1,
        PRIVACY_MISSING: 1,
        PREVIEW_MISSING: 1,
        PERMALINK_MISSING: 1,
        DATE_MISSING: 1,
        DESCRIPTION_MISSING: 1
      }
    });
    expect(a.logs()).not.toContain("private-mixed");
  });
  it("normalizes only the exact root-relative Reel while preserving existing source and dedup gates", async () => {
    const path = "/reel/" + id(1);
    for (const suffix of ["", "/"]) {
      const relative = { ...reel, permalink_url: path + suffix };
      const absolute = { ...reel, permalink_url: "https://www.facebook.com" + path + suffix };
      const expected = await runner([batch([absolute])], reels).run();
      const actual = await runner([batch([relative])], reels).run();
      expect(actual).toEqual(expected);
      expect(actual.reviews[0].permalink).toBe(absolute.permalink_url);
      expect(actual.reviews[0].sourceDigest).toBe(
        await facebookReelSourceDigest(
          id(1),
          absolute.permalink_url,
          reel.description,
          new Date(reel.created_time).toISOString()
        )
      );
      const row = { ...snapshot[0], canonical_url: absolute.permalink_url };
      expect(await runner([batch([relative])], reels, [row]).run()).toMatchObject({ reviews: [], duplicates: 1 });
    }
    const invalid = [
      "/reel/" + id(2),
      "//private.invalid" + path,
      "/watch/" + id(1),
      "/videos/" + id(1),
      "/reel/../reel/" + id(1),
      "/reel/%2e%2e/reel/" + id(1),
      "/reel/%31" + id(1).slice(1),
      "/reel/\\reel/" + id(1),
      path + "?private=query",
      path + "#private-fragment",
      path + "\n",
      "/user:password@private.invalid" + path
    ];
    const rows = invalid.map((permalink_url) => ({ ...reel, permalink_url }));
    rows.push({ ...reel, permalink_url: path, description: null });
    rows.push({ ...reel, permalink_url: path, privacy: { value: "SELF" } });
    rows.push({ ...reel, permalink_url: path, from: { id: link } });
    const r = runner([batch(rows.slice(0, 10), "a"), batch(rows.slice(10))], reels);
    expect(await r.run()).toMatchObject({ excluded: rows.length, reviews: [], duplicates: 0 });
    const line = r
      .logs()
      .split("\n")
      .find((value) => value.startsWith("REELS_EXCLUSION_REASONS="));
    const report = JSON.parse(line.slice("REELS_EXCLUSION_REASONS=".length).split(";")[0]);
    expect(report.primary).toEqual({
      PERMALINK_ID_MISMATCH: 1,
      PERMALINK_PATH_UNSUPPORTED: 2,
      PERMALINK_RELATIVE_UNSAFE: 9,
      DESCRIPTION_MISSING: 1,
      PRIVACY_NOT_PUBLIC: 1,
      OWNER_NOT_IN_SCOPE: 1
    });
    expect(report.overlapping).toEqual(report.primary);
    expect(r.logs()).not.toMatch(/private|password|%2e|10000000|fixture-graph|signature/);
  });

  it("reserves verified legacy Page-post aliases including retired slugs, without guessing titles", async () => {
    const legacy = id(101);
    for (const row of [
      { id: "facebook-post-" + alias + "-" + legacy, slug: "old", canonical_url: "" },
      { id: "old", slug: "facebook-" + link + "-" + legacy, canonical_url: "" },
      { id: "old", slug: "old", canonical_url: "https://www.facebook.com/" + link + "/posts/" + legacy },
      { id: "redirect:facebook-" + alias + "-" + legacy, slug: "facebook-" + alias + "-" + legacy, canonical_url: "" }
    ]) {
      const r = runner([batch([reel])], reels, [{ ...row, snapshot_total: 1 }]);
      expect(await r.run()).toMatchObject({ reviews: [], duplicates: 1, ambiguous: 0, detailProbes: 0 });
      expect(r.logs()).not.toContain(legacy);
      expect(r.fetcher).toHaveBeenCalledTimes(2);
    }
    const r = runner([batch([reel])], reels, [
      {
        ...snapshot[0],
        canonical_url: "https://example.invalid/legacy/" + legacy + "9"
      }
    ]);
    expect(await r.run()).toMatchObject({
      duplicates: 0,
      ambiguous: 1,
      reviews: [{ dedupState: "AMBIGUOUS", dedupReviewRequired: true }]
    });
    expect(r.logs()).not.toContain("sourceDigest");
    expect(r.logs()).not.toContain("example.invalid");
  });
  it("uses bounded direct GET proof for missing Page-post relationships and never trusts a changed source", async () => {
    const missing = { ...reel, post_id: null };
    const exact = runner([batch([missing])], reels, snapshot, page, { [id(1)]: reel });
    const result = await exact.run();
    expect(result).toMatchObject({
      legacyUnverified: 0,
      detailProbes: 1,
      reviews: [{ legacyPostId: id(101), legacyVerification: "VERIFIED_DETAIL", dedupState: "NO_MATCH_IN_SNAPSHOT" }]
    });
    expect(result.reviews[0].sourceDigest).toMatch(/^[a-f0-9]{64}$/);
    const [url, init] = exact.fetcher.mock.calls.at(-1);
    expect(new URL(url).origin + new URL(url).pathname).toBe(FACEBOOK_IMPORT_GRAPH + "/" + id(1));
    expect(new URL(url).searchParams.get("fields")).toBe(
      "id,from{id},published,privacy,permalink_url,description,picture,created_time,post_id"
    );
    expect(init).toMatchObject({
      method: "GET",
      redirect: "manual",
      headers: { Authorization: "Bearer fixture-graph" }
    });
    expect(init.body).toBeUndefined();
    const retired = {
      id: "redirect:" + id(101),
      slug: "facebook-" + alias + "-" + id(101),
      canonical_url: "",
      snapshot_total: 1
    };
    expect(await runner([batch([missing])], reels, [retired], page, { [id(1)]: reel }).run()).toMatchObject({
      reviews: [],
      duplicates: 1,
      detailProbes: 1
    });
    for (const [detail, kind] of [
      [{ ...reel, post_id: null }, "DETAIL_MISSING"],
      [{ ...reel, description: "changed caption" }, "DETAIL_SOURCE_MISMATCH"],
      [{ ...reel, id: id(2) }, "DETAIL_REFUSED"],
      [{ ...reel, post_id: link + "_" + id(101) }, "DETAIL_REFUSED"],
      [Response.json({ error: { code: 100, message: "private-detail" } }, { status: 400 }), "DETAIL_UNAVAILABLE"]
    ]) {
      const r = runner([batch([missing])], reels, snapshot, page, { [id(1)]: detail });
      expect(await r.run()).toMatchObject({
        reviews: [{ dedupState: "LEGACY_ID_UNVERIFIED", legacyVerification: kind, dedupReviewRequired: true }],
        legacyUnverified: 1,
        detailProbes: 1
      });
      expect(r.logs()).not.toMatch(/sourceDigest|private-detail|changed caption/);
    }
    for (const post_id of ["private-invalid", page + "_" + id(101) + "\n", link + "_" + id(101)]) {
      const invalid = runner([batch([{ ...reel, post_id }])], reels);
      expect(await invalid.run()).toMatchObject({
        reviews: [{ dedupState: "LEGACY_ID_UNVERIFIED", legacyVerification: "EDGE_REFUSED" }],
        legacyUnverified: 1,
        detailProbes: 0
      });
      expect(invalid.logs()).not.toMatch(/sourceDigest|private-invalid/);
    }
    const duplicate = runner([batch([missing])], reels, [{ ...snapshot[0], canonical_url: reel.permalink_url }]);
    expect(await duplicate.run()).toMatchObject({ reviews: [], duplicates: 1, detailProbes: 0 });
  });
  it("caps detail verification and isolates shared legacy identity conflicts", async () => {
    const rows = Array.from({ length: 7 }, (_, index) => ({
      ...reel,
      id: id(index + 1),
      permalink_url: "/reel/" + id(index + 1),
      post_id: null
    }));
    const details = Object.fromEntries(rows.map((row) => [row.id, row]));
    const r = runner([batch(rows)], reels, snapshot, page, details);
    const result = await r.run();
    expect(result).toMatchObject({ legacyUnverified: 7, detailProbes: 5, duplicates: 0 });
    expect(result.reviews.map((item) => item.legacyVerification)).toEqual([
      ...Array(5).fill("DETAIL_MISSING"),
      ...Array(2).fill("DETAIL_BUDGET_EXHAUSTED")
    ]);
    expect(r.fetcher).toHaveBeenCalledTimes(7);
    expect(r.logs()).not.toContain("sourceDigest");
    const collisions = runner(
      [batch([reel, { ...reel, id: id(2), permalink_url: "/reel/" + id(2), post_id: id(101) }])],
      reels
    );
    expect(await collisions.run()).toMatchObject({
      duplicates: 0,
      ambiguous: 2,
      reviews: [{ dedupState: "BATCH_ALIAS_CONFLICT" }, { dedupState: "BATCH_ALIAS_CONFLICT" }]
    });
    expect(collisions.logs()).not.toContain("sourceDigest");
  });
  it("uses one safe field-compatibility fallback without weakening legacy proof", async () => {
    const missing = { ...reel, post_id: null };
    const r = runner(
      [Response.json({ error: { code: 100, message: "private-unsupported" } }, { status: 400 }), batch([missing])],
      reels,
      snapshot,
      page,
      { [id(1)]: reel }
    );
    expect(await r.run()).toMatchObject({
      detailProbes: 1,
      legacyUnverified: 0,
      reviews: [{ legacyVerification: "VERIFIED_DETAIL" }]
    });
    expect(r.fetcher).toHaveBeenCalledTimes(4);
    expect(new URL(r.fetcher.mock.calls[1][0]).searchParams.get("fields")).toContain("post_id");
    expect(new URL(r.fetcher.mock.calls[2][0]).searchParams.get("fields")).not.toContain("post_id");
    expect(r.logs()).toContain("REELS_EDGE_FIELD_FALLBACK");
    expect(r.logs()).not.toContain("private-unsupported");
  });
  it("reports unsupported or unavailable reads with safe diagnostics only", async () => {
    const r = runner([Response.json({ error: { code: 100, message: "sensitive" } }, { status: 400 })], reels);
    await expect(r.run()).rejects.toThrow("DISCOVERY_RESPONSE_REFUSED");
    expect(r.logs()).toContain("REELS_UNSUPPORTED_OR_UNAVAILABLE");
    expect(r.logs()).toContain("META_CODE=100");
    expect(r.logs()).not.toMatch(/sensitive|PASS/);
  });
  it("stops before fetching on gate failure and before discovery on wrong Page", async () => {
    for (const change of [
      { GITHUB_REF: "refs/heads/test" },
      { EXPECTED_SHA: "0".repeat(40) },
      { FACEBOOK_IMPORT_OPERATION: "publish-one" },
      { FACEBOOK_IMPORT_SCOPE: "{}" },
      { FACEBOOK_IMPORT_CONTINUATION: "https://evil.invalid" }
    ]) {
      const r = runner([], change);
      await expect(r.run()).rejects.toThrow();
      expect(r.fetcher).not.toHaveBeenCalled();
    }
    const r = runner([], {}, snapshot, alias);
    await expect(r.run()).rejects.toThrow("IDENTITY");
    expect(r.fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("read-only snapshot guard", () => {
  const account = "a".repeat(32),
    database = "12345678-1234-4123-8123-123456789012";
  const config = {
    ...env,
    FACEBOOK_IMPORT_ACCOUNT_ID: account,
    CLOUDFLARE_ACCOUNT_ID: account,
    RCAT_PRODUCTION_D1_DATABASE_ID: database,
    CLOUDFLARE_D1_READ_TOKEN: "fixture-read"
  };
  const identity = { name: PRODUCTION_D1_RESOURCE_NAME, uuid: database };
  it("checks exact identity before the sole immutable SELECT", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ success: true, result: identity }))
      .mockResolvedValueOnce(
        Response.json({ success: true, result: [{ success: true, results: snapshot, meta: { rows_written: 0 } }] })
      );
    expect(await readSnapshot(config, fetcher)).toEqual(snapshot);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const path = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}`;
    expect(fetcher.mock.calls[0]).toEqual([path, expect.objectContaining({ method: "GET", redirect: "manual" })]);
    expect(fetcher.mock.calls[1]).toEqual([
      path + "/query",
      expect.objectContaining({
        method: "POST",
        redirect: "manual",
        headers: expect.objectContaining({ Authorization: "Bearer fixture-read" }),
        body: JSON.stringify({ sql: SNAPSHOT_SQL })
      })
    ]);
    expect(SNAPSHOT_SQL).toMatch(/^SELECT /);
    expect(SNAPSHOT_SQL).not.toMatch(/;|INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|PRAGMA/i);
  });
  it("refuses a snapshot without explicit zero-write evidence", async () => {
    for (const meta of [{}, { rows_written: 1 }]) {
      const fetcher = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ success: true, result: identity }))
        .mockResolvedValueOnce(Response.json({ success: true, result: [{ success: true, results: snapshot, meta }] }));
      await expect(readSnapshot(config, fetcher)).rejects.toThrow("SNAPSHOT_REFUSED");
    }
  });
  it("rejects missing read credentials, wrong resource and write operations", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ success: true, result: { ...identity, name: "different" } }));
    await expect(readSnapshot({ ...config, CLOUDFLARE_D1_READ_TOKEN: "" }, fetcher)).rejects.toThrow();
    await expect(readSnapshot({ ...config, FACEBOOK_IMPORT_OPERATION: "publish-one" }, fetcher)).rejects.toThrow();
    await expect(readSnapshot(config, fetcher)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
