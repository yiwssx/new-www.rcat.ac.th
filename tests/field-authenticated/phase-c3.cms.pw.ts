import { expect, test, type Page } from "@playwright/test";
import { preparePhaseC3ContentConfirmation } from "../helpers/phaseC3ContentEditor";
import { installPhaseC3ThumbnailIsolation, isPhaseC3ContentCreate } from "../helpers/phaseC3ThumbnailIsolation";
import { openPhaseC3ContentRow, clickPhaseC3ContentAction, confirmPhaseC3Swal } from "../helpers/phaseC3ContentList";

function requireFieldValue(name: string) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required for Phase C3 field verification.`);
  }
  return value;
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
    await confirmPhaseC3Swal(page, "บันทึกเนื้อหาสำเร็จ แต่ยังไม่มี Thumbnail", "ตกลง");
    isolation.assertSaveIsolation();

    let row = await openPhaseC3ContentRow(page, origin, title);
    await clickPhaseC3ContentAction(row, "เผยแพร่", "ฉบับร่าง");
    await confirmPhaseC3Swal(page, "เผยแพร่เนื้อหา?", "เผยแพร่");
    await confirmPhaseC3Swal(page, "เผยแพร่เนื้อหาสำเร็จ", "ตกลง");

    await expect
      .poll(async () => getPublicContentPageState(page, slug, title), {
        message: "published disposable content becomes readable through the production public SSR path",
        timeout: 20_000
      })
      .toEqual({ status: 200, titleVisible: true });

    row = await openPhaseC3ContentRow(page, origin, title);
    await clickPhaseC3ContentAction(row, "ลบ", "เผยแพร่แล้ว");
    await confirmPhaseC3Swal(page, "ลบเนื้อหา?", "ลบ");
    await confirmPhaseC3Swal(page, "ลบเนื้อหาสำเร็จ", "ตกลง");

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
