import { describe, it, expect, vi } from "vitest";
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
