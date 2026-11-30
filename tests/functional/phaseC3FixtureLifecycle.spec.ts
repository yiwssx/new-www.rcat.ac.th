import { expect, test, type Route } from "@playwright/test";
import { buildPhaseC3FacebookFixtureUrl } from "../../scripts/ci/phase-c3-fixture-source.mjs";
import { installAuthenticatedDesignSystemCmsFixture } from "./fixtures/designSystemCmsFixture";
import { preparePhaseC3ContentConfirmation } from "../helpers/phaseC3ContentEditor";
import { installPhaseC3ThumbnailIsolation, isPhaseC3ContentCreate } from "../helpers/phaseC3ThumbnailIsolation";
import { openPhaseC3ContentRow, clickPhaseC3ContentAction, confirmPhaseC3Swal } from "../helpers/phaseC3ContentList";

async function respond(route: Route, body: unknown) {
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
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
        const q = new URL(path, origin).searchParams.get("q");
        const matches = item && (!q || q === title) ? [item] : [];
        await respond(route, {
          items: matches,
          pagination: { page: 1, pageSize: 25, totalItems: matches.length, totalPages: matches.length ? 1 : 0 }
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
  await confirmPhaseC3Swal(page, "บันทึกเนื้อหาสำเร็จ แต่ยังไม่มี Thumbnail", "ตกลง");
  isolation.assertSaveIsolation();

  let row = await openPhaseC3ContentRow(page, origin, title);
  await clickPhaseC3ContentAction(row, "เผยแพร่", "ฉบับร่าง");
  await confirmPhaseC3Swal(page, "เผยแพร่เนื้อหา?", "เผยแพร่");
  await confirmPhaseC3Swal(page, "เผยแพร่เนื้อหาสำเร็จ", "ตกลง");

  row = await openPhaseC3ContentRow(page, origin, title);
  await clickPhaseC3ContentAction(row, "ลบ", "เผยแพร่แล้ว");
  await confirmPhaseC3Swal(page, "ลบเนื้อหา?", "ลบ");
  await confirmPhaseC3Swal(page, "ลบเนื้อหาสำเร็จ", "ตกลง");
  await openPhaseC3ContentRow(page, origin, title, 0);
  expect(operations).toEqual(["create", "publish", "delete"]);
  isolation.assertLifecycleIsolation(0);
});
