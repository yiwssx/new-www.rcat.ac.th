import { describe, expect, it } from "vitest";
import { installPhaseC3ThumbnailIsolation } from "../../tests/helpers/phaseC3ThumbnailIsolation.ts";
import { buildPhaseC3FacebookFixtureUrl, getPhaseC3ThumbnailCandidates } from "./phase-c3-fixture-source.mjs";

const origin = "https://fixture.invalid";
const slug = "phase-c3-qa-123-1";
const title = "Phase C3 isolated fixture";
const facebookUrl = buildPhaseC3FacebookFixtureUrl(slug);
const candidates = getPhaseC3ThumbnailCandidates(slug);
const contentId = "fixture-only";
const proxy = (path) => `/api/admin-proxy?${new URLSearchParams({ path })}`;
const content = { slug, title, canonicalUrl: facebookUrl, template: "facebook-embed", status: "draft", mediaIds: [] };
const thumbnail = (sourceUrl) => ({
  resource: "facebookThumbnail",
  payload: { sourceUrl, name: `Facebook - ${title}`, owner: "Phase C3 Disposable QA" }
});

async function harness(fixture = { origin, slug, title, facebookUrl }) {
  let handler;
  const isolation = await installPhaseC3ThumbnailIsolation(
    {
      async route(_pattern, callback) {
        handler = callback;
      }
    },
    fixture
  );

  async function request(path, method = "GET", body) {
    const outcomes = [];
    await handler({
      request: () => ({
        url: () => new URL(path, origin).href,
        method: () => method,
        postDataJSON: () => body
      }),
      async abort() {
        outcomes.push("abort");
      },
      async fallback() {
        outcomes.push("forward");
      },
      async fulfill(result) {
        outcomes.push(result);
      }
    });
    expect(outcomes).toHaveLength(1);
    return outcomes[0];
  }

  return { request, isolation };
}

describe("Phase C3 field browser isolation", () => {
  it("allows one real ordered CMS lifecycle and simulates only both matching thumbnail failures", async () => {
    const { request, isolation } = await harness();
    expect(await request("/api/cms-auth/login", "POST")).toBe("forward");
    expect(await request("/admin/content")).toBe("forward");
    for (const candidate of candidates) {
      expect(await request("/api/apps-script-proxy", "POST", thumbnail(candidate))).toMatchObject({
        status: 422,
        contentType: "application/json"
      });
    }
    expect(await request(proxy("/api/admin/content"), "POST", content)).toBe("forward");
    await isolation.acceptCreatedResponse({
      ok: () => true,
      json: async () => ({ item: { ...content, id: contentId } })
    });
    isolation.assertSaveIsolation();
    expect(await request(proxy(`/api/admin/content/${contentId}/publish`), "POST", {})).toBe("forward");
    expect(await request(`/content/${slug}`)).toBe("forward");
    expect(await request(proxy(`/api/admin/content/${contentId}`), "DELETE")).toBe("forward");
    isolation.assertLifecycleIsolation();
  });

  it("blocks legacy invalid source before login and rejects foreign bridge operations", async () => {
    await expect(
      harness({ origin, slug, title, facebookUrl: "https://example.invalid/phase-c3-qa-123-1" })
    ).rejects.toThrow("does not match its run slug");
    const { request, isolation } = await harness();
    expect(await request("https://www.facebook.com/anything")).toBe("abort");
    expect(
      await request("/api/apps-script-proxy", "POST", thumbnail("https://www.facebook.com/actual/posts/123"))
    ).toBe("abort");
    expect(await request("/api/apps-script-proxy", "POST", { resource: "uploadMedia", payload: {} })).toBe("abort");
    expect(await request(proxy("/api/admin/media"), "POST", {})).toBe("abort");
    expect(await request("/api/complaint", "POST", {})).toBe("abort");
    expect(await request(proxy("/api/admin/content"), "POST", content)).toBe("abort");
    expect(() => isolation.assertSaveIsolation()).toThrow();
  });

  it("blocks duplicate or foreign content writes and rejects unexpected create response identity", async () => {
    const { request, isolation } = await harness();
    for (const candidate of candidates) {
      await request("/api/apps-script-proxy", "POST", thumbnail(candidate));
    }
    expect(await request(proxy("/api/admin/content"), "POST", content)).toBe("forward");
    await expect(
      isolation.acceptCreatedResponse({ ok: () => true, json: async () => ({ item: { ...content, slug: "foreign" } }) })
    ).rejects.toThrow("exact disposable record");
    expect(await request(proxy("/api/admin/content"), "POST", content)).toBe("abort");
    expect(await request(proxy("/api/admin/content/foreign/publish"), "POST", {})).toBe("abort");
    expect(await request(proxy("/api/admin/content/foreign"), "DELETE")).toBe("abort");
    expect(() => isolation.assertSaveIsolation()).toThrow("unexpected protected write blocked");
  });
});
