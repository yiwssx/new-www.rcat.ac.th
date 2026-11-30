import assert from "node:assert/strict";
import type { Page, Response, Route } from "@playwright/test";
import {
  buildPhaseC3FacebookFixtureUrl,
  getPhaseC3ThumbnailCandidates
} from "../../scripts/ci/phase-c3-fixture-source.mjs";

interface PhaseC3Fixture {
  origin: string;
  slug: string;
  title: string;
  facebookUrl: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readBody(route: Route): Record<string, unknown> | null {
  try {
    const body: unknown = route.request().postDataJSON();
    return isRecord(body) ? body : null;
  } catch {
    return null;
  }
}

export function isPhaseC3ContentCreate(response: Response, origin: string) {
  const url = new URL(response.url());
  return (
    url.origin === origin &&
    url.pathname === "/api/admin-proxy" &&
    url.searchParams.get("path") === "/api/admin/content" &&
    response.request().method() === "POST"
  );
}

// ASVS 2.3.1 and 3.5.3: only the real login and the exact run-owned content
// lifecycle may write. The sole simulated response is a bounded, matching
// thumbnail failure; no production Media bridge call is sent or replayed.
export async function installPhaseC3ThumbnailIsolation(page: Page, fixture: PhaseC3Fixture) {
  if (fixture.facebookUrl !== buildPhaseC3FacebookFixtureUrl(fixture.slug)) {
    throw new Error("Phase C3 Facebook fixture does not match its run slug");
  }
  const candidates = getPhaseC3ThumbnailCandidates(fixture.slug);
  const thumbnailSources: string[] = [];
  const blockedWrites: string[] = [];
  let createCount = 0;
  let publishCount = 0;
  let deleteCount = 0;
  let loginCount = 0;
  let contentId = "";

  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();

    // Public visibility is witnessed through the real same-origin SSR document,
    // not a fabricated public API or a real Facebook iframe/network request.
    if (url.origin !== fixture.origin) {
      await route.abort("blockedbyclient");
      return;
    }

    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      await route.fallback();
      return;
    }

    if (url.pathname === "/api/apps-script-proxy" && method === "POST" && !url.search) {
      const body = readBody(route);
      const payload = body?.payload;
      if (
        body?.resource === "facebookThumbnail" &&
        isRecord(payload) &&
        thumbnailSources.length < candidates.length &&
        typeof payload.sourceUrl === "string" &&
        payload.sourceUrl === candidates[thumbnailSources.length] &&
        payload.name === `Facebook - ${fixture.title}`.slice(0, 160) &&
        payload.owner === "Phase C3 Disposable QA"
      ) {
        thumbnailSources.push(payload.sourceUrl);
        await route.fulfill({
          status: 422,
          contentType: "application/json",
          body: JSON.stringify({ error: "Unable to create Facebook thumbnail", statusCode: 422 })
        });
        return;
      }
    }

    if (url.pathname === "/api/cms-auth/login" && method === "POST" && !url.search && loginCount === 0) {
      loginCount++;
      await route.fallback();
      return;
    }

    if (url.pathname === "/api/admin-proxy") {
      const path = url.searchParams.get("path");
      if (method === "POST" && path === "/api/admin/content" && createCount === 0) {
        const body = readBody(route);
        if (
          body?.slug === fixture.slug &&
          body.title === fixture.title &&
          body.canonicalUrl === fixture.facebookUrl &&
          body.template === "facebook-embed" &&
          body.status === "draft" &&
          !body.featuredMediaId &&
          (body.mediaIds === undefined || (Array.isArray(body.mediaIds) && body.mediaIds.length === 0)) &&
          thumbnailSources.length === candidates.length
        ) {
          createCount++;
          await route.fallback();
          return;
        }
      }
      if (
        contentId &&
        method === "POST" &&
        path === `/api/admin/content/${encodeURIComponent(contentId)}/publish` &&
        publishCount === 0
      ) {
        publishCount++;
        await route.fallback();
        return;
      }
      if (
        contentId &&
        method === "DELETE" &&
        path === `/api/admin/content/${encodeURIComponent(contentId)}` &&
        publishCount === 1 &&
        deleteCount === 0
      ) {
        deleteCount++;
        await route.fallback();
        return;
      }
    }

    // Fail closed for every unexpected mutation. Keep only fixed diagnostic
    // classes (no request URL, body, credentials, headers, or response payload).
    blockedWrites.push(
      url.pathname === "/api/apps-script-proxy" ||
        url.pathname === "/api/admin-proxy" ||
        url.pathname === "/api/complaint"
        ? "protected"
        : "other"
    );
    await route.abort("blockedbyclient");
  });

  function assertSaveIsolation() {
    assert.deepEqual(thumbnailSources, candidates, "both synthetic thumbnail candidates must be intercepted");
    assert.equal(createCount, 1, "exactly one scoped content create allowed");
    assert.deepEqual(
      blockedWrites.filter((kind) => kind === "protected"),
      [],
      "unexpected protected write blocked"
    );
  }

  return {
    async acceptCreatedResponse(response: Response) {
      assert.equal(response.ok(), true, "real content create request must succeed");
      const envelope: unknown = await response.json();
      const item = isRecord(envelope) ? envelope.item : null;
      if (
        !isRecord(item) ||
        typeof item.id !== "string" ||
        !item.id ||
        item.slug !== fixture.slug ||
        item.title !== fixture.title
      ) {
        throw new Error("Phase C3 create response did not identify the exact disposable record");
      }
      contentId = item.id;
    },
    assertSaveIsolation,
    assertLifecycleIsolation(expectedLoginCount: 0 | 1 = 1) {
      assertSaveIsolation();
      assert.equal(loginCount, expectedLoginCount, "scoped login count");
      assert.equal(publishCount, 1, "exactly one scoped publish allowed");
      assert.equal(deleteCount, 1, "exactly one scoped delete allowed");
    }
  };
}
