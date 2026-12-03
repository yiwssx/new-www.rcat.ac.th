// @vitest-environment node

import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderSsrResponse } from "../entry-server";
import { publicSsrFixtureResponse } from "./fixtures/publicSsrFixtures";

const originalClear = QueryClient.prototype.clear;

function observeQueryCleanup() {
  const sizes: Array<{ before: number; after: number }> = [];
  vi.spyOn(QueryClient.prototype, "clear").mockImplementation(function (this: QueryClient) {
    const before = this.getQueryCache().getAll().length;
    originalClear.call(this);
    sizes.push({ before, after: this.getQueryCache().getAll().length });
  });
  return sizes;
}

function stubFixture() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      publicSsrFixtureResponse(new URL(input instanceof Request ? input.url : String(input)))
    )
  );
  vi.stubEnv("VITE_CLOUDFLARE_PUBLIC_API_URL", "https://public-api.example.edu");
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("request-scoped SSR query lifetime", () => {
  it("clears every request cache after HTML and hydration are finalized, including public 404s", async () => {
    stubFixture();
    const sizes = observeQueryCleanup();

    const [valid, missing] = await Promise.all([
      renderSsrResponse(new Request("https://www.rcat.ac.th/content/published-news")),
      renderSsrResponse(new Request("https://www.rcat.ac.th/content/missing-news"))
    ]);

    expect(valid.status).toBe(200);
    expect(missing.status).toBe(404);
    const html = await valid.text();
    expect(html).toContain("ข่าว SSR Production");
    expect(html).toContain("published-news");
    expect(html).toContain("nonce=");
    expect(missing.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(sizes).toHaveLength(2);
    expect(sizes.every(({ before, after }) => before > 0 && after === 0)).toBe(true);
  });

  it("clears the failed request cache without changing the 503 response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "synthetic upstream unavailable" }, { status: 503 }))
    );
    const sizes = observeQueryCleanup();

    const response = await renderSsrResponse(new Request("https://www.rcat.ac.th/news"));
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("300");
    expect(await response.text()).toContain("<!DOCTYPE html>");
    expect(sizes).toHaveLength(1);
    expect(sizes[0].before).toBeGreaterThan(0);
    expect(sizes[0].after).toBe(0);
  });

  it("clears query timers even when bounded HTML finalization rejects", async () => {
    stubFixture();
    const sizes = observeQueryCleanup();

    await expect(
      renderSsrResponse(new Request("https://www.rcat.ac.th/news"), { maximumHtmlBytes: 64 })
    ).rejects.toThrow(/SSR HTML byte budget exceeded/);
    expect(sizes).toHaveLength(1);
    expect(sizes[0].before).toBeGreaterThan(0);
    expect(sizes[0].after).toBe(0);
  });
});
