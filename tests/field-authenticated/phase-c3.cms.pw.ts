import { expect, test, type Locator, type Page, type Response } from "@playwright/test";
import { preparePhaseC3ContentConfirmation } from "../helpers/phaseC3ContentEditor";
import { installPhaseC3ThumbnailIsolation, isPhaseC3ContentCreate } from "../helpers/phaseC3ThumbnailIsolation";

function requireFieldValue(name: string) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required for Phase C3 field verification.`);
  }
  return value;
}

async function confirmSwal(page: Page, title: string, button: string) {
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await page.getByRole("button", { name: button, exact: true }).last().click();
}

function isFilteredContentListResponse(response: Response, title: string) {
  if (response.request().method() !== "GET") {
    return false;
  }

  const responseUrl = new URL(response.url());
  if (responseUrl.pathname !== "/api/admin-proxy") {
    return false;
  }

  const upstreamPath = responseUrl.searchParams.get("path");
  if (!upstreamPath?.startsWith("/api/admin/content?")) {
    return false;
  }

  const upstreamUrl = new URL(upstreamPath, "https://phase-c3.invalid");
  return upstreamUrl.searchParams.get("q") === title;
}

async function findContentRow(page: Page, title: string): Promise<Locator> {
  const search = page.getByPlaceholder("ค้นหาเนื้อหา");
  const filteredResponsePromise = page.waitForResponse((response) => isFilteredContentListResponse(response, title), {
    timeout: 30_000
  });

  await search.fill(title);
  const filteredResponse = await filteredResponsePromise;
  expect(filteredResponse.ok(), `filtered content list request returned ${filteredResponse.status()}`).toBeTruthy();

  const tableScroll = page.locator(".table-scroll");
  await expect(tableScroll).toHaveAttribute("aria-busy", "false");

  const row = page.locator("tbody tr").filter({ hasText: title });
  await expect(row, "filtered content row renders after the successful server response settles").toHaveCount(1, {
    timeout: 30_000
  });
  await expect(row).toBeVisible();
  return row;
}

function getActionButton(row: Locator, ariaLabel: string) {
  return row.locator(`button[aria-label="${ariaLabel}"]`);
}

async function getPublicContentPageState(page: Page, slug: string, title: string) {
  const response = await page.goto(`/content/${encodeURIComponent(slug)}`);
  const status = response?.status() ?? 0;
  const titleVisible =
    status === 200 &&
    (await page
      .getByRole("heading", { name: title, exact: true })
      .isVisible()
      .catch(() => false));

  return { status, titleVisible };
}

test.describe("Phase C3 authenticated disposable CMS field", () => {
  test("isolated editor proves save fallback, publish, public read, delete, and browser-session cleanup", async ({
    page,
    baseURL
  }) => {
    test.setTimeout(240_000);

    const username = requireFieldValue("PHASE_C3_QA_USERNAME");
    const password = requireFieldValue("PHASE_C3_QA_PASSWORD");
    const slug = requireFieldValue("PHASE_C3_CONTENT_SLUG");
    const title = requireFieldValue("PHASE_C3_CONTENT_TITLE");
    const facebookUrl = requireFieldValue("PHASE_C3_FACEBOOK_URL");

    if (!baseURL) throw new Error("Phase C3 production base URL is required");
    const origin = new URL(baseURL).origin;
    const isolation = await installPhaseC3ThumbnailIsolation(page, { origin, slug, title, facebookUrl });

    await page.goto("/login");
    await page.getByLabel("อีเมลหรือชื่อผู้ใช้").fill(username);
    await page.getByLabel("รหัสผ่าน").fill(password);
    await Promise.all([
      page.waitForURL((url) => url.pathname === "/admin" || url.pathname.startsWith("/admin/")),
      page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click()
    ]);

    await page.goto("/admin/content");
    const editor = await preparePhaseC3ContentConfirmation(page, { title, slug, facebookUrl });
    // ASVS 2.3.1: submit exactly once, only after the normal UI confirmation.
    const createResponse = page.waitForResponse((response) => isPhaseC3ContentCreate(response, origin), {
      timeout: 45_000
    });
    await editor.getByRole("button", { name: "สร้าง", exact: true }).click();
    await isolation.acceptCreatedResponse(await createResponse);
    await confirmSwal(page, "บันทึกเนื้อหาสำเร็จ แต่ยังไม่มี Thumbnail", "ตกลง");
    isolation.assertSaveIsolation();

    let row = await findContentRow(page, title);
    const publishButton = getActionButton(row, "เผยแพร่");
    await expect(publishButton).toHaveCount(1);
    await expect(publishButton).toBeEnabled();
    await publishButton.click();
    await confirmSwal(page, "เผยแพร่เนื้อหา?", "เผยแพร่");
    await confirmSwal(page, "เผยแพร่เนื้อหาสำเร็จ", "ตกลง");

    await expect
      .poll(async () => getPublicContentPageState(page, slug, title), {
        message: "published disposable content becomes readable through the production public SSR path",
        timeout: 20_000
      })
      .toEqual({ status: 200, titleVisible: true });

    await page.goto("/admin/content");
    row = await findContentRow(page, title);
    const deleteButton = getActionButton(row, "ลบ");
    await expect(deleteButton).toHaveCount(1);
    await expect(deleteButton).toBeEnabled();
    await deleteButton.click();
    await confirmSwal(page, "ลบเนื้อหา?", "ลบ");
    await confirmSwal(page, "ลบเนื้อหาสำเร็จ", "ตกลง");

    await expect
      .poll(async () => (await getPublicContentPageState(page, slug, title)).status, {
        message: "deleted disposable content is removed from the production public SSR path",
        timeout: 20_000
      })
      .toBe(404);

    await page.context().clearCookies();
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login(?:\?|$)/);

    isolation.assertLifecycleIsolation();
    console.info("[Phase C3] controlled thumbnail failure; zero live thumbnail requests; real CMS lifecycle passed");
    console.info(`[Phase C3] authenticated disposable CMS flow passed for slug ${slug}`);
  });
});
