import { describe, it, expect, vi } from "vitest";
import { selectFacebookReelRaster } from "../../shared/facebookReelRaster.ts";
import { parseFacebookImportScope } from "../../shared/facebookImportScope.ts";
import { probeReelThumbnail } from "../../scripts/facebook/reel-thumbnail-probe.mjs";
const id = "1234567890123456";
const page = "1234567890123457";
const sha = "a".repeat(40);
const env = {
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: sha,
  EXPECTED_SHA: sha,
  FACEBOOK_IMPORT_OPERATION: "reel-thumbnail-probe",
  FACEBOOK_IMPORT_POST_ID: id,
  FACEBOOK_IMPORT_GRAPH_TOKEN: "fixture-token",
  FACEBOOK_IMPORT_SCOPE: JSON.stringify({
    accessAud: "b".repeat(64),
    pageId: page,
    sourceAliases: [],
    permalinkAliases: []
  })
};
function mockFetch() {
  return vi.fn(async (input, init) => {
    const url = new URL(input);
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    if (url.pathname.endsWith("/me")) return Response.json({ id: page });
    if (url.pathname.endsWith("/thumbnails"))
      return Response.json({ data: [{ uri: "https://evil.test/private?token=never-log", width: 800, height: 800 }] });
    if (url.hostname === "graph.facebook.com")
      return Response.json({
        id,
        from: { id: page },
        published: true,
        privacy: { value: "EVERYONE" },
        description: "Verified fixture",
        created_time: "2020-01-01T00:00:00Z",
        permalink_url: "/reel/" + id,
        picture: "https://scontent.fbcdn.net/preview?private=never-log"
      });
    expect(init.headers).toBeUndefined();
    return new Response("not a raster", { headers: { "Content-Type": "image/webp" } });
  });
}
describe("protected Reel thumbnail diagnostic", () => {
  it("uses exact verified provider source and reports bounded safe refusal without writes", async () => {
    const fetcher = mockFetch(),
      log = vi.fn();
    expect(await probeReelThumbnail(env, fetcher, log)).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(4);
    const lines = JSON.stringify(log.mock.calls);
    expect(lines).toContain("MIME");
    expect(lines).toContain("URL_INVALID");
    expect(lines).toContain("NO_WRITES");
    expect(lines).not.toMatch(/never-log|fixture-token|evil\.test|scontent/);
  });
  it("refuses unreviewed main or wrong operation before any request", async () => {
    const fetcher = mockFetch();
    await expect(probeReelThumbnail({ ...env, EXPECTED_SHA: "b".repeat(40) }, fetcher)).rejects.toThrow();
    await expect(probeReelThumbnail({ ...env, FACEBOOK_IMPORT_OPERATION: "publish-reel" }, fetcher)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("bounded provider thumbnail recovery", () => {
  const picture = new URL("https://scontent.fbcdn.net/small.jpeg");
  const tiny = Uint8Array.from([
    255, 216, 255, 192, 0, 17, 8, 0, 128, 0, 228, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0, 255, 217
  ]);
  const large = new Uint8Array(tiny);
  large[7] = 1;
  large[8] = 44;
  large[9] = 2;
  large[10] = 88;
  const media = (bytes) => new Response(bytes, { headers: { "Content-Type": "image/jpeg" } });
  const scope = parseFacebookImportScope(env.FACEBOOK_IMPORT_SCOPE);
  const legacyId = "1234567890123458";
  it("distinguishes the measured small picture and bounded over-return, using a verified larger raster", async () => {
    const log = vi.fn(),
      fetcher = vi.fn(async (input) => {
        const url = new URL(input);
        if (url.pathname.endsWith("/thumbnails"))
          return Response.json({
            data: [
              ...Array.from({ length: 10 }, () => ({ uri: "https://evil.test/hidden", width: 800, height: 800 })),
              { uri: "https://scontent.fbcdn.net/large.jpeg", width: 600, height: 300 }
            ]
          });
        return media(url.pathname === "/large.jpeg" ? large : tiny);
      });
    expect(await selectFacebookReelRaster(id, picture, "fixture-token", fetcher, log)).not.toBeNull();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ source: "PICTURE", reason: "DIMENSIONS", width: 228, height: 128 })
    );
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ source: "EDGE", reason: "BOUNDED_OVER_RETURN", count: 11 })
    );
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it.each([
    ["JSON_INVALID", () => new Response("not json")],
    ["SHAPE_INVALID", () => Response.json([])],
    ["PROVIDER_ERROR", () => Response.json({ error: { message: "never-log" } })],
    ["DATA_NOT_ARRAY", () => Response.json({ data: {} })],
    ["ROW_LIMIT", () => Response.json({ data: Array(51).fill(null) })],
    ["RESPONSE_LIMIT", () => new Response("x", { headers: { "content-length": "1000000" } })]
  ])("classifies edge %s without disclosing payload", async (reason, edge) => {
    const log = vi.fn(),
      fetcher = vi.fn(async (input) => (new URL(input).pathname.endsWith("/thumbnails") ? edge() : media(tiny)));
    expect(await selectFacebookReelRaster(id, picture, "fixture-token", fetcher, log)).toBeNull();
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ source: "EDGE", reason }));
    expect(JSON.stringify(log.mock.calls)).not.toContain("never-log");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([true, false])("legacy fallback requires exact relationship (%s)", async (valid) => {
    const log = vi.fn(),
      fetcher = vi.fn(async (input, init) => {
        const url = new URL(input);
        if (url.pathname.endsWith("/thumbnails")) return Response.json({ data: null });
        if (url.hostname === "graph.facebook.com")
          return Response.json({
            id: page + "_" + legacyId,
            from: { id: page },
            is_published: true,
            privacy: { value: "EVERYONE" },
            permalink_url: "https://www.facebook.com/" + page + "/posts/" + legacyId,
            object_id: id,
            full_picture: "https://scontent.fbcdn.net/large.jpeg",
            attachments: { data: [{ type: "video", target: { id: valid ? id : legacyId } }] }
          });
        expect(init.headers).toBeUndefined();
        return media(url.pathname === "/large.jpeg" ? large : tiny);
      });
    expect(
      Boolean(await selectFacebookReelRaster(id, picture, "fixture-token", fetcher, log, { scope, postId: legacyId }))
    ).toBe(valid);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ source: "LEGACY_POST", reason: valid ? "IDENTITY_PASS" : "IDENTITY_REFUSED" })
    );
    expect(fetcher).toHaveBeenCalledTimes(valid ? 4 : 3);
  });
});
