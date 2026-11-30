import { expect, test, type Page, type Route } from "@playwright/test";
import { buildPhaseC3FacebookFixtureUrl } from "../../scripts/ci/phase-c3-fixture-source.mjs";
import { installAuthenticatedDesignSystemCmsFixture } from "./fixtures/designSystemCmsFixture";
import { preparePhaseC3ContentConfirmation } from "../helpers/phaseC3ContentEditor";
import { installPhaseC3ThumbnailIsolation, isPhaseC3ContentCreate } from "../helpers/phaseC3ThumbnailIsolation";

async function respond(route: Route, body: unknown) {
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

async function confirm(page: Page, title: string, button: string) {
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await page.getByRole("button", { name: button, exact: true }).last().click();
}

test("C3 local fixture exercises thumbnail fallback and the complete content mutation UI lifecycle", async ({
  page,
  baseURL
}) => {
  if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1") {
    throw new Error("C3 functional fixture must stay on the local browser test server");
  }
  const slug = "phase-c3-qa-1-2";
  const title = "Phase C3 fixture lifecycle";
  const facebookUrl = buildPhaseC3FacebookFixtureUrl(slug);
  const origin = new URL(baseURL).origin;
  const id = "phase-c3-local-fixture-record";
  let item: Record<string, unknown> | null = null;
  const operations: string[] = [];

  await installAuthenticatedDesignSystemCmsFixture(page);
  await page.route(
    (url) => url.origin === origin && url.pathname === "/api/admin-proxy",
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).searchParams.get("path");
      const method = request.method();

      if (method === "POST" && path === "/api/admin/content") {
        const body = request.postDataJSON() as Record<string, unknown>;
        expect(body.slug).toBe(slug);
        expect(body.canonicalUrl).toBe(facebookUrl);
        expect(body.featuredMediaId || "").toBe("");
        expect(item).toBeNull();
        operations.push("create");
        item = { ...body, id, status: "draft", revision: 1, updatedAt: "2026-11-30T00:00:00Z" };
        await respond(route, { item });
        return;
      }
      if (method === "POST" && path === `/api/admin/content/${id}/publish`) {
        if (!item || item.status !== "draft") throw new Error("Local fixture publish order mismatch");
        operations.push("publish");
        item = { ...item, status: "published", revision: 2 };
        await respond(route, { id, published: true });
        return;
      }
      if (method === "DELETE" && path === `/api/admin/content/${id}`) {
        if (!item || item.status !== "published") throw new Error("Local fixture delete order mismatch");
        operations.push("delete");
        item = null;
        await respond(route, { id, deleted: true });
        return;
      }
      if (method === "GET" && path?.startsWith("/api/admin/content?")) {
        await respond(route, {
          items: item ? [item] : [],
          pagination: { page: 1, pageSize: 25, totalItems: item ? 1 : 0, totalPages: item ? 1 : 0 }
        });
        return;
      }
      await route.fallback();
    }
  );

  const isolation = await installPhaseC3ThumbnailIsolation(page, { origin, slug, title, facebookUrl });
  await page.goto("/admin/content");
  const editor = await preparePhaseC3ContentConfirmation(page, { title, slug, facebookUrl });
  const createResponse = page.waitForResponse((response) => isPhaseC3ContentCreate(response, origin));
  await editor.getByRole("button", { name: "สร้าง", exact: true }).click();
  await isolation.acceptCreatedResponse(await createResponse);
  await confirm(page, "บันทึกเนื้อหาสำเร็จ แต่ยังไม่มี Thumbnail", "ตกลง");
  isolation.assertSaveIsolation();

  const row = page.locator("tbody tr").filter({ hasText: title });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "เผยแพร่", exact: true }).click();
  await confirm(page, "เผยแพร่เนื้อหา?", "เผยแพร่");
  await confirm(page, "เผยแพร่เนื้อหาสำเร็จ", "ตกลง");

  await row.getByRole("button", { name: "ลบ", exact: true }).click();
  await confirm(page, "ลบเนื้อหา?", "ลบ");
  await confirm(page, "ลบเนื้อหาสำเร็จ", "ตกลง");
  await expect(row).toHaveCount(0);
  expect(operations).toEqual(["create", "publish", "delete"]);
  isolation.assertLifecycleIsolation(0);
});
