import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";
import { installAuthenticatedDesignSystemCmsFixture } from "./fixtures/designSystemCmsFixture";
import { verifyOrganizationFullscreenDialog } from "./fixtures/organizationFullscreenDialog";

const units = [
  {
    content_id: "division-1",
    parent_content_id: null,
    unit_kind: "division",
    sort_order: 0,
    slug: "division-1",
    title: "ฝ่ายบริหาร",
    summary: "",
    status: "published",
    publish_at: "",
    unpublish_at: "",
    content_revision: 0,
    unit_revision: 0
  },
  {
    content_id: "work-1",
    parent_content_id: "division-1",
    unit_kind: "work",
    sort_order: 0,
    slug: "work-1",
    title: "งานการบัญชี",
    summary: "",
    status: "published",
    publish_at: "",
    unpublish_at: "",
    content_revision: 0,
    unit_revision: 0
  },
  {
    content_id: "work-2",
    parent_content_id: "division-1",
    unit_kind: "work",
    sort_order: 1,
    slug: "work-2",
    title: "งานการเงิน",
    summary: "",
    status: "published",
    publish_at: "",
    unpublish_at: "",
    content_revision: 0,
    unit_revision: 0
  }
];
const positions = [
  {
    id: "position-1",
    unit_content_id: "work-1",
    title: "เจ้าหน้าที่ประจำงาน",
    group_label: "",
    group_sort_order: 0,
    sort_order: 0,
    display_style: "default",
    occupant_limit: 1,
    revision: 5
  },
  {
    id: "position-2",
    unit_content_id: "work-2",
    title: "เจ้าหน้าที่งานการเงิน",
    group_label: "",
    group_sort_order: 0,
    sort_order: 0,
    display_style: "default",
    occupant_limit: 2,
    revision: 3
  }
];
const assignment = {
  id: "assignment-1",
  personnel_id: "person-1",
  position_id: "position-1",
  duty_detail: "",
  sort_order: 0,
  enabled: 1,
  revision: 7
};
const person = {
  id: "person-1",
  display_name: "บุคลากรหนึ่งคน",
  personnel_type: "staff",
  employment_position: "บุคลากรสนับสนุน",
  education_qualifications: "",
  photo_media_id: null,
  public_email: "",
  public_phone: "",
  show_public_email: 0,
  show_public_phone: 0,
  active: 1,
  revision: 3
};

async function installTransferFixture(
  page: Page,
  writeStatus: 200 | 409 | 428 = 200,
  view: "assignments" | "charts" = "assignments"
) {
  let persisted = assignment;
  const requests: Array<{ path: string; body: unknown; method: string; revision: string | undefined }> = [];
  await installAuthenticatedDesignSystemCmsFixture(page);
  await page.route("**/api/admin-proxy*", async (route: Route) => {
    const request = route.request();
    const externalUrl = new URL(request.url());
    const proxyPath = externalUrl.searchParams.get("path") ?? "";
    const target = new URL(proxyPath, "https://example.invalid");
    if (target.pathname === "/api/admin/capabilities") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          role: "admin",
          capabilities: ["dashboard.read", "organization.read", "organization.manage", "users.read-self"]
        })
      });
      return;
    }
    if (!target.pathname.startsWith("/api/admin/organization/")) {
      await route.fallback();
      return;
    }
    const method = request.method();
    if (method === "PATCH") {
      requests.push({
        path: target.pathname,
        method,
        body: request.postDataJSON(),
        revision: request.headers()["x-rcat-expected-revision"]
      });
      if (writeStatus === 200) persisted = { ...assignment, position_id: "position-2", revision: 8 };
      if (writeStatus === 409) persisted = { ...assignment, revision: 8 };
      await route.fulfill({
        status: writeStatus,
        json:
          writeStatus === 200
            ? { item: persisted }
            : { error: writeStatus === 409 ? "stale revision" : "expected revision required" }
      });
      return;
    }
    const collection = target.pathname.split("/").pop() ?? "";
    const unitId = target.searchParams.get("unitContentId");
    const currentUnitId = positions.find((position) => position.id === persisted.position_id)?.unit_content_id;
    const items =
      collection === "units"
        ? units
        : collection === "positions"
          ? unitId
            ? positions.filter((item) => item.unit_content_id === unitId)
            : positions
          : collection === "assignments"
            ? unitId === currentUnitId
              ? [persisted]
              : []
            : collection === "personnel"
              ? unitId === currentUnitId
                ? [person]
                : []
              : [];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items,
        total: items.length,
        nextOffset: null,
        maximumItems: 100,
        generatedAt: "2026-10-18T00:00:00.000Z"
      })
    });
  });
  await page.goto(`/admin/organization/${view}`);
  if (view === "charts") {
    await page.getByRole("button", { name: "เปิดรายการลำดับชั้น (สำหรับเลือกหน่วยงาน)" }).click();
  } else {
    await page.getByRole("heading", { name: "มอบหมายหน้าที่" }).first().waitFor();
  }
  await page.getByRole("treeitem", { name: /งานการบัญชี/ }).click();
  await expect(page.getByText("บุคลากรหนึ่งคน")).toBeVisible();
  return requests;
}

test("single-occupant drag opens transfer dialog and cancel does not write", async ({ page }) => {
  const requests = await installTransferFixture(page);
  const handle = page.getByRole("button", { name: "ลากจัดลำดับ บุคลากรหนึ่งคน", exact: true });
  const destination = page.getByLabel("วางบุคลากรเพื่อย้ายข้ามตำแหน่งหรือหน่วยงาน");
  await expect(handle).toBeVisible();
  await expect(handle).toBeEnabled();
  await expect(destination).toBeVisible();
  await handle.dragTo(destination, { steps: 15 });
  await expect(page.getByRole("dialog", { name: "ย้ายบุคลากรข้ามตำแหน่งหรือหน่วยงาน" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "ยกเลิก" }).click();
  await expect(page.getByRole("dialog", { name: "ย้ายบุคลากรข้ามตำแหน่งหรือหน่วยงาน" })).toHaveCount(0);
  const audit = await new AxeBuilder({ page })
    .include("main")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(audit.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
  expect(requests).toHaveLength(0);
});

test("assignment transfer chooser selects another work unit, requires confirmation and keeps revision", async ({
  page
}) => {
  const requests = await installTransferFixture(page);
  await test.step("open cross-unit destination dialog", async () => {
    const handle = page.getByRole("button", { name: "ลากจัดลำดับ บุคลากรหนึ่งคน", exact: true });
    await expect(handle).toBeEnabled();
    await handle.dragTo(page.getByLabel("วางบุคลากรเพื่อย้ายข้ามตำแหน่งหรือหน่วยงาน"), { steps: 15 });
    await expect(page.getByRole("dialog", { name: "ย้ายบุคลากรข้ามตำแหน่งหรือหน่วยงาน" })).toBeVisible();
  });
  const dialog = page.getByRole("dialog", { name: "ย้ายบุคลากรข้ามตำแหน่งหรือหน่วยงาน" });
  await test.step("choose different organizational unit", async () => {
    await dialog.getByRole("combobox", { name: "หน่วยงานปลายทาง" }).click({ timeout: 8000 });
    await page.getByRole("option", { name: "งานการเงิน" }).click({ timeout: 8000 });
    await expect(dialog.getByRole("combobox", { name: "หน่วยงานปลายทาง" })).toContainText("งานการเงิน");
  });
  await test.step("choose an existing destination position", async () => {
    await expect(dialog.getByRole("combobox", { name: "ตำแหน่งปลายทาง" })).toBeEnabled();
    await dialog.getByRole("combobox", { name: "ตำแหน่งปลายทาง" }).click({ timeout: 8000 });
    await page.getByRole("option", { name: "เจ้าหน้าที่งานการเงิน" }).click({ timeout: 8000 });
    await expect(dialog.getByText(/ปลายทาง: งานการเงิน/)).toBeVisible();
    expect(requests).toHaveLength(0);
  });
  await test.step("open second confirmation without writing", async () => {
    await dialog.getByRole("button", { name: "ตรวจสอบและยืนยันการย้าย" }).click({ timeout: 8000 });
    await expect(dialog.getByText("ยืนยันย้ายการมอบหมาย?")).toBeVisible({ timeout: 8000 });
    expect(requests).toHaveLength(0);
  });
  await test.step("confirm and send exactly one revision-guarded transfer", async () => {
    await dialog.getByRole("button", { name: "ยืนยันย้าย", exact: true }).click({ timeout: 8000 });
    await expect.poll(() => requests.length, { timeout: 8000 }).toBe(1);
    expect(requests[0]).toMatchObject({
      method: "PATCH",
      path: "/api/admin/organization/assignments/assignment-1",
      revision: "7",
      body: { positionId: "position-2", autoSortOrder: true }
    });
  });

  const result = page.getByRole("dialog", { name: "ย้ายการมอบหมายสำเร็จ" });
  await expect(result).toBeVisible();
  await result.getByRole("button", { name: "ตกลง", exact: true }).click();
  await expect(page.getByRole("main")).toBeVisible();
  await page.reload();
  await page.getByRole("treeitem", { name: "งานการเงิน" }).click();
  await expect(page.getByText("บุคลากรหนึ่งคน", { exact: true })).toHaveCount(1);
  await page.getByRole("treeitem", { name: "งานการบัญชี" }).click();
  await expect(page.getByText("เจ้าหน้าที่ประจำงาน", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("บุคลากรหนึ่งคน", { exact: true })).toHaveCount(0);
  expect(requests).toHaveLength(1);
});

for (const status of [409, 428] as const) {
  test(`assignment transfer closes rejected revision ${status} without replay or moving the person`, async ({
    page
  }) => {
    const requests = await installTransferFixture(page, status);
    await page.getByRole("button", { name: "ย้ายตำแหน่งหรือหน่วยงาน", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "ย้ายบุคลากรข้ามตำแหน่งหรือหน่วยงาน" });
    await dialog.getByRole("combobox", { name: "หน่วยงานปลายทาง" }).click();
    await page.getByRole("option", { name: "งานการเงิน" }).click();
    await dialog.getByRole("combobox", { name: "ตำแหน่งปลายทาง" }).click();
    await page.getByRole("option", { name: "เจ้าหน้าที่งานการเงิน" }).click();
    await dialog.getByRole("button", { name: "ตรวจสอบและยืนยันการย้าย" }).click();
    await dialog.getByRole("button", { name: "ยืนยันย้าย", exact: true }).click();

    const result = page.getByRole("dialog", { name: "ย้ายการมอบหมายไม่สำเร็จ" });
    await expect(result).toBeVisible();
    await result.getByRole("button", { name: "ตกลง", exact: true }).click();
    await expect(page.getByRole("main")).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("บุคลากรหนึ่งคน", { exact: true })).toHaveCount(1);
    await expect(
      page.getByRole("main").getByText(status === 409 ? /ตรวจสอบรายการล่าสุด/ : /ระบบไม่สามารถตรวจสอบ Revision ได้/)
    ).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.revision).toBe("7");
  });
}

test.describe("Organization assignment transfer touch controls", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 900 } });

  test("opens and cancels the cross-unit chooser without a drag or write", async ({ page }) => {
    const requests = await installTransferFixture(page);
    const open = page.getByRole("button", { name: "ย้ายตำแหน่งหรือหน่วยงาน", exact: true });
    await open.tap();
    const dialog = page.getByRole("dialog", { name: "ย้ายบุคลากรข้ามตำแหน่งหรือหน่วยงาน" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "ยกเลิก", exact: true }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(requests).toHaveLength(0);
  });
});

test("fullscreen personnel details remain visible and accessible in Admin Chart Preview", async ({ page }) => {
  const requests = await installTransferFixture(page, 200, "charts");
  const preview = page.getByRole("region", { name: "ตัวอย่างผังสายบังคับบัญชาก่อนบันทึก", exact: true });
  const chart = preview.getByRole("region", { name: "ตำแหน่งของงานการบัญชี เลื่อนแนวนอนได้", exact: true });
  await verifyOrganizationFullscreenDialog(page, chart, "บุคลากรหนึ่งคน");
  expect(requests).toHaveLength(0);
});

test("F6-C02 and C03 Admin Charts expose one save revision and separate preview controls", async ({ page }) => {
  const requests = await installTransferFixture(page, 200, "charts");
  const revision = page.getByText("ฉบับข้อมูล: 0", { exact: true });
  const save = page.getByRole("button", { name: "บันทึกโครงสร้างผัง", exact: true });
  await expect(revision).toHaveCount(1);
  await expect(save.locator("..").getByText("ฉบับข้อมูล: 0", { exact: true })).toBeVisible();
  await expect(page.getByText("สถานะ: เผยแพร่แล้ว", { exact: true })).toBeVisible();
  await expect(page.getByText("ข้อมูลตำแหน่งครบ", { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();

  const context = page.getByRole("region", { name: /ตัวอย่างผังหน่วยงานจากบนลงล่าง/ });
  const hierarchyControl = context.locator("..").locator("summary");
  await expect(hierarchyControl).toHaveAccessibleName("มุมมองผัง: ตัวอย่างลำดับหน่วยงาน งานการบัญชี");
  await expect(hierarchyControl).toHaveAttribute("aria-controls", (await context.getAttribute("id"))!);
  const preview = page.getByRole("region", { name: "ตัวอย่างผังสายบังคับบัญชาก่อนบันทึก", exact: true });
  for (const [mode, regionName] of [
    ["", "ตำแหน่งของงานการบัญชี เลื่อนแนวนอนได้"],
    ["แบบ A — แบ่งตามระดับและแถว", "ผังบุคลากรแบบระดับและแถว เลื่อนแนวนอนได้"],
    ["แบบ B — สายบังคับบัญชา", "ผังสายบังคับบัญชา เลื่อนแนวนอนเพื่อดูตำแหน่งทั้งหมด"]
  ]) {
    if (mode) {
      await page.getByRole("combobox", { name: "รูปแบบผัง" }).click();
      await page.getByRole("option", { name: mode, exact: true }).click();
      await expect(save).toBeEnabled();
      await expect(page.getByText("มีการแก้ไขที่ยังไม่บันทึก", { exact: true })).toBeVisible();
    }
    const chart = preview.getByRole("region", { name: regionName, exact: true });
    const summary = chart.locator("..").locator("summary");
    await expect(chart.getByText("บุคลากรหนึ่งคน", { exact: true })).toHaveCSS("font-size", "14px");
    await expect(chart.getByText("เจ้าหน้าที่ประจำงาน", { exact: true })).toHaveCSS("font-size", "13px");
    await expect(summary).toHaveCSS("font-size", "13px");
    await expect(summary).toHaveAccessibleName("มุมมองผัง: ตัวอย่างผังบุคลากร งานการบัญชี");
    await expect(summary).toHaveAttribute("aria-controls", (await chart.getAttribute("id"))!);
    await expect(revision).toHaveCount(1);
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const mode = page.getByRole("combobox", { name: "รูปแบบผัง" });
  const levelLabel = page.locator("label").filter({ hasText: "ระดับชั้น" }).first();
  await expect(levelLabel).toBeVisible();
  expect(await levelLabel.evaluate((label) => label.scrollWidth <= label.clientWidth + 1)).toBe(true);
  const parent = page.getByRole("combobox", { name: "ขึ้นตรงต่อตำแหน่ง" }).first();
  await expect(parent).toHaveCSS("white-space", "normal");
  await expect(parent).toHaveCSS("text-overflow", "clip");
  await expect(mode).toHaveCSS("white-space", "normal");
  await expect(mode).toHaveCSS("text-overflow", "clip");
  expect(await mode.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(save).toBeEnabled();
  expect(requests).toHaveLength(0);
});

test("keyboard drag reaches the assignment transfer band without writing on cancel", async ({ page }) => {
  const requests = await installTransferFixture(page);
  const handle = page.getByRole("button", { name: "ลากจัดลำดับ บุคลากรหนึ่งคน", exact: true });
  const target = page.getByLabel("วางบุคลากรเพื่อย้ายข้ามตำแหน่งหรือหน่วยงาน");
  await handle.focus();
  await page.keyboard.press("Space");
  await expect.poll(() => target.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(58);
  const release = target.getByText("ปล่อยเพื่อเลือกตำแหน่งปลายทาง");
  for (let step = 0; step < 16 && !(await release.isVisible()); step += 1) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(release).toBeVisible();
  await page.keyboard.press("Space");
  const dialog = page.getByRole("dialog", { name: "ย้ายบุคลากรข้ามตำแหน่งหรือหน่วยงาน" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "ยกเลิก" }).click();
  await expect(dialog).toHaveCount(0);
  expect(requests).toHaveLength(0);
});

test.describe("touch drag to the compact assignment band", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 900 } });

  test("expands the target and opens a transfer review without writing", async ({ page }) => {
    const requests = await installTransferFixture(page);
    const handle = page.getByRole("button", { name: "ลากจัดลำดับ บุคลากรหนึ่งคน", exact: true });
    const target = page.getByLabel("วางบุคลากรเพื่อย้ายข้ามตำแหน่งหรือหน่วยงาน");
    await handle.scrollIntoViewIfNeeded();
    await target.scrollIntoViewIfNeeded();
    const [source, destination] = await Promise.all([handle.boundingBox(), target.boundingBox()]);
    expect(source).not.toBeNull();
    expect(destination).not.toBeNull();
    const start = { x: source!.x + source!.width / 2, y: source!.y + source!.height / 2 };
    const end = { x: destination!.x + destination!.width / 2, y: destination!.y + destination!.height / 2 };
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
    await expect.poll(() => target.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(58);
    for (let step = 1; step <= 12; step += 1) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: start.x + (end.x - start.x) * (step / 12), y: start.y + (end.y - start.y) * (step / 12) }]
      });
    }
    await expect(target.getByText("ปล่อยเพื่อเลือกตำแหน่งปลายทาง")).toBeVisible();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const dialog = page.getByRole("dialog", { name: "ย้ายบุคลากรข้ามตำแหน่งหรือหน่วยงาน" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "ยกเลิก" }).tap();
    await expect(dialog).toHaveCount(0);
    expect(requests).toHaveLength(0);
  });
});

test("F8 enlarged assignment names have room for Thai words next to transfer controls", async ({ page }) => {
  const requests = await installTransferFixture(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const name = page.getByText("บุคลากรหนึ่งคน", { exact: true });
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(name).toHaveCSS("font-size", "28px");
    expect((await name.boundingBox())!.width).toBeGreaterThan(150);
    await expect(page.getByRole("button", { name: "ย้ายตำแหน่งหรือหน่วยงาน", exact: true })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  expect(requests).toHaveLength(0);
});
