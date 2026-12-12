import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { installPublicAuthIsolationFixture } from "./fixtures/publicAuthIsolationFixture";
import { verifyOrganizationFullscreenDialog } from "./fixtures/organizationFullscreenDialog";

const slug = "ฝ่ายวิชาการ";
const sampleUnit = {
  contentId: "division-1",
  parentContentId: null,
  unitKind: "division",
  sortOrder: 0,
  slug,
  title: "ฝ่ายวิชาการ",
  summary: "โครงสร้างฝ่ายวิชาการ",
  depth: 0
};

const longThaiName = "นางสาว เกื้อกูล ปัญญาวัฒน์รุ่งเรือง";
const longThaiPosition = "ผู้ประสานงานวิชาการอาชีวศึกษาด้านการวิจัยและพัฒนาท้องถิ่น";

async function installOrganizationFixture(
  page: Page,
  mode: "cards" | "rows" | "tree" = "cards",
  mixed = false,
  extraSiblings = 0,
  twoCardPositions = false,
  multiOccupants = false,
  vacantPosition = false,
  longThaiText = false
) {
  const chartUnit = {
    ...sampleUnit,
    chartMode: mode,
    chartLayout: {
      "position-1": { level: 1, row: 1, order: 0, parentPositionId: null },
      "position-2": { level: 2, row: 1, order: 0, parentPositionId: "position-1" }
    }
  };
  await installPublicAuthIsolationFixture(page);
  await page.route("**/api/public/organization/**", async (route) => {
    const requestedSlug = decodeURIComponent(new URL(route.request().url()).pathname.split("/").pop() ?? "");
    if (requestedSlug !== slug) {
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "not found" })
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        unit: chartUnit,
        ancestors: [],
        units: [
          chartUnit,
          {
            contentId: "work-1",
            parentContentId: "division-1",
            chartMode: mixed ? "cards" : undefined,
            unitKind: "work",
            sortOrder: 0,
            slug: "งานทะเบียน",
            title: "งานทะเบียน",
            summary: "",
            depth: 1
          },
          {
            contentId: "work-2",
            parentContentId: "division-1",
            chartMode: mixed ? "tree" : undefined,
            chartLayout: mixed
              ? {
                  "work2-lead": { level: 1, row: 1, order: 0, parentPositionId: null },
                  "work2-member": { level: 2, row: 1, order: 0, parentPositionId: "work2-lead" }
                }
              : undefined,
            unitKind: "work",
            sortOrder: 1,
            slug: "work-2",
            title: "งานพัฒนาหลักสูตรและการเรียนรู้",
            summary: "หน่วยงานรับผิดชอบงานวางแผนด้านวิชาการ".repeat(4),
            depth: 1
          },
          {
            contentId: "work-3",
            parentContentId: "division-1",
            unitKind: "work",
            sortOrder: 2,
            slug: "work-3",
            title: "งานสื่อสารองค์กร",
            summary: "",
            depth: 1
          },
          {
            contentId: "work-2-child",
            parentContentId: "work-2",
            unitKind: "subunit",
            sortOrder: 0,
            slug: "work-2-child",
            title: "งานย่อยด้านหลักสูตร",
            summary: "",
            depth: 2
          },
          ...Array.from({ length: extraSiblings }, (_, index) => ({
            contentId: "extra-" + index,
            parentContentId: "division-1",
            unitKind: "work",
            sortOrder: 10 + index,
            slug: "extra-" + index,
            title: "หน่วยงานพิเศษ " + index,
            summary: "",
            depth: 1
          }))
        ],
        positions: [
          {
            id: "position-1",
            unitContentId: "division-1",
            title: longThaiText ? longThaiPosition : "หัวหน้าฝ่าย",
            groupLabel: "",
            groupSortOrder: 0,
            sortOrder: 0,
            displayStyle: "default",
            assignments: [
              {
                id: "assignment-1",
                dutyDetail: "กำกับดูแลงาน",
                sortOrder: 0,
                person: {
                  id: "person-1",
                  displayName: longThaiText ? longThaiName : "บุคลากรทดสอบ",
                  personnelType: "teacher",
                  employmentPosition: longThaiText ? "ครูชำนาญการพิเศษ" : "ครู",
                  photoMediaId: null,
                  publicEmail: "",
                  publicPhone: ""
                }
              },
              ...(multiOccupants
                ? [
                    {
                      id: "assignment-3",
                      dutyDetail: "ร่วมดำรงตำแหน่งเดียวกัน",
                      sortOrder: 1,
                      person: {
                        id: "person-3",
                        displayName: "บุคลากรร่วมตำแหน่ง",
                        personnelType: "teacher",
                        employmentPosition: "ครู",
                        photoMediaId: null,
                        publicEmail: "",
                        publicPhone: ""
                      }
                    }
                  ]
                : [])
            ]
          },
          ...(mode === "cards" && !twoCardPositions
            ? []
            : [
                {
                  id: "position-2",
                  unitContentId: "division-1",
                  title: "รองหัวหน้าฝ่าย",
                  groupLabel: "",
                  groupSortOrder: 1,
                  sortOrder: 0,
                  displayStyle: "default",
                  assignments: [
                    {
                      id: "assignment-2",
                      dutyDetail: "ประสานงานแผนก",
                      sortOrder: 0,
                      person: {
                        id: "person-2",
                        displayName: "บุคลากรคนที่สอง",
                        personnelType: "teacher",
                        employmentPosition: "ครู",
                        photoMediaId: null,
                        publicEmail: "",
                        publicPhone: ""
                      }
                    }
                  ]
                }
              ]),
          ...(vacantPosition
            ? [
                {
                  id: "vacant-position",
                  unitContentId: "division-1",
                  title: "ตำแหน่งประสานงานหลักสูตรที่ว่าง",
                  groupLabel: "",
                  groupSortOrder: 2,
                  sortOrder: 0,
                  displayStyle: "default",
                  assignments: []
                }
              ]
            : []),
          ...(mixed
            ? [
                {
                  id: "work1-role",
                  unitContentId: "work-1",
                  title: "งานประสานทะเบียน",
                  groupLabel: "",
                  groupSortOrder: 0,
                  sortOrder: 0,
                  displayStyle: "default",
                  assignments: [
                    {
                      id: "work1-duty",
                      dutyDetail: "งานทะเบียนควบคู่",
                      sortOrder: 0,
                      person: {
                        id: "person-1",
                        displayName: "บุคลากรทดสอบ",
                        personnelType: "teacher",
                        employmentPosition: "ครู",
                        photoMediaId: null,
                        publicEmail: "",
                        publicPhone: ""
                      }
                    }
                  ]
                },
                {
                  id: "work2-lead",
                  unitContentId: "work-2",
                  title: "หัวหน้างานหลักสูตร",
                  groupLabel: "",
                  groupSortOrder: 0,
                  sortOrder: 0,
                  displayStyle: "default",
                  assignments: [
                    {
                      id: "work2-duty-1",
                      dutyDetail: "กำกับงานหลักสูตร",
                      sortOrder: 0,
                      person: {
                        id: "person-3",
                        displayName: "บุคลากรหลักสูตร",
                        personnelType: "teacher",
                        employmentPosition: "ครู",
                        photoMediaId: null,
                        publicEmail: "",
                        publicPhone: ""
                      }
                    }
                  ]
                },
                {
                  id: "work2-member",
                  unitContentId: "work-2",
                  title: "ผู้ช่วยงานหลักสูตร",
                  groupLabel: "",
                  groupSortOrder: 1,
                  sortOrder: 0,
                  displayStyle: "default",
                  assignments: []
                }
              ]
            : [])
        ],
        media: []
      })
    });
  });
}

async function dismissGateIfVisible(page: Page) {
  const dialog = page.getByRole("dialog", { name: "หน้าแนะนำก่อนเข้าสู่เว็บไซต์" });
  if (await dialog.isVisible().catch(() => false)) await dialog.getByRole("button").first().click();
}

test.describe("Organization public accessibility and responsive regression", () => {
  for (const width of [390, 768, 1280, 1440]) {
    test(`published Thai organization at ${width}px is accessible and does not overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height: 840 });
      await installOrganizationFixture(page);
      await page.goto(`/organization/${encodeURIComponent(slug)}`);
      await dismissGateIfVisible(page);
      await expect(page.getByRole("heading", { name: "ฝ่ายวิชาการ", level: 1 })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "ลำดับหน่วยงาน" })).toBeVisible();
      await expect(page.getByRole("link", { name: "งานทะเบียน" })).toHaveAttribute(
        "href",
        `/organization/${encodeURIComponent("งานทะเบียน")}`
      );
      await expect(page.getByText("บุคลากรทดสอบ")).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
        .toBe(true);

      const audit = await new AxeBuilder({ page })
        .include("main")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(
        audit.violations.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          nodes: violation.nodes.map((node) => node.target)
        }))
      ).toEqual([]);
    });
  }

  for (const mode of ["rows", "tree"] as const) {
    for (const width of [390, 768, 1280, 1440]) {
      test(`chart ${mode} at ${width}px keeps text accessible within a scrollable chart region`, async ({ page }) => {
        await page.setViewportSize({ width, height: 840 });
        await installOrganizationFixture(page, mode);
        await page.goto(`/organization/${encodeURIComponent(slug)}`);
        await dismissGateIfVisible(page);
        await expect(page.getByText("บุคลากรทดสอบ")).toBeVisible();
        await expect(page.getByText("บุคลากรคนที่สอง")).toBeVisible();
        if (mode === "tree") {
          await expect(page.getByRole("region", { name: /ผังสายบังคับบัญชา/ })).toBeVisible();
        } else {
          await expect(page.getByRole("region", { name: "ระดับ 1 แถว 1", exact: true })).toBeVisible();
          await expect(page.getByRole("region", { name: "ระดับ 2 แถว 1", exact: true })).toBeVisible();
        }
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
          .toBe(true);
        const audit = await new AxeBuilder({ page })
          .include("main")
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        expect(audit.violations.map((violation) => ({ id: violation.id, impact: violation.impact }))).toEqual([]);
      });
    }
  }

  test("an unpublished organization permalink returns a user-safe missing state", async ({ page }) => {
    await installOrganizationFixture(page);
    await page.goto("/organization/unpublished");
    await expect(page.getByRole("heading", { name: "ไม่พบหน้าที่ต้องการ" })).toBeVisible();
    await expect(page.getByRole("link", { name: "กลับหน้าแรก" })).toBeVisible();
  });
});

test.describe("Organization hierarchy: managers above horizontal sibling units", () => {
  for (const width of [390, 768, 1280, 1440]) {
    test("sibling branches remain horizontal and page-bounded at " + width + "px", async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await installOrganizationFixture(page);
      await page.goto("/organization/" + encodeURIComponent(slug));
      await dismissGateIfVisible(page);

      const region = page.getByRole("region", { name: "ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้" });
      await expect(region).toBeVisible();
      await expect(region.getByRole("link", { name: "งานย่อยด้านหลักสูตร" })).toBeAttached();
      await expect(page.getByText("ผังแสดงหน่วยงานแม่ด้านบนและหน่วยงานลูกด้านล่าง หน่วยงานระดับเดียวกันอยู่ข้างกัน")).toHaveCount(0);
      await expect(region.getByText(/หน่วยงานรับผิดชอบงานวางแผนด้านวิชาการ/)).toHaveCount(0);

      const rootCard = region.locator('[data-org-unit-id="division-1"] > [data-org-unit-navigation-card="true"]');
      const workCard = region.locator('[data-org-unit-id="work-1"] > [data-org-unit-navigation-card="true"]');
      const rootSize = await rootCard.boundingBox();
      const workSize = await workCard.boundingBox();
      expect(rootSize).not.toBeNull();
      expect(workSize).not.toBeNull();
      expect(rootSize!.width).toBeLessThanOrEqual(208);
      expect(rootSize!.height).toBeLessThanOrEqual(98);
      expect(workSize!.width).toBeLessThanOrEqual(196);
      expect(workSize!.height).toBeLessThanOrEqual(94);

      const rootLink = region.getByRole("link", { name: "ฝ่ายวิชาการ" });
      const grandchild = region.getByRole("link", { name: "งานย่อยด้านหลักสูตร" });
      const chain = await Promise.all(
        [rootLink, region.getByRole("link", { name: "งานพัฒนาหลักสูตรและการเรียนรู้" }), grandchild].map((link) =>
          link.boundingBox()
        )
      );
      expect(chain.every(Boolean)).toBe(true);
      expect(chain[0]!.y).toBeLessThan(chain[1]!.y);
      expect(chain[1]!.y).toBeLessThan(chain[2]!.y);
      await expect(region).toHaveAttribute("data-org-direction", "top-down");
      const first = region.getByRole("link", { name: "งานทะเบียน" });
      const second = region.getByRole("link", { name: "งานพัฒนาหลักสูตรและการเรียนรู้" });
      const third = region.getByRole("link", { name: "งานสื่อสารองค์กร" });
      const branch = await region.getByRole("link", { name: "ฝ่ายวิชาการ" }).evaluate((link) => {
        const root = link.closest("li");
        return root?.querySelectorAll(":scope > ul > li").length ?? 0;
      });
      expect(branch).toBe(3);

      const locations = await Promise.all([first, second, third].map((link) => link.boundingBox()));
      expect(locations.every(Boolean)).toBe(true);
      expect(locations[0]!.x).toBeLessThan(locations[1]!.x);
      expect(locations[1]!.x).toBeLessThan(locations[2]!.x);
      expect(Math.abs(locations[0]!.y - locations[1]!.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(locations[1]!.y - locations[2]!.y)).toBeLessThanOrEqual(2);

      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
        .toBe(true);
      if (width === 390) {
        expect(await region.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(358);
        await region.focus();
        await expect(region).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(region.getByRole("link", { name: slug, exact: true })).toBeFocused();
      }
    });
  }
});

async function showAllDivisionPersonnel(page: Page) {
  await page.getByRole("combobox", { name: "ขอบเขตบุคลากร" }).click();
  await page.getByRole("option", { name: "ทั้งหมดในฝ่ายและหน่วยงานย่อย" }).click();
}

test.describe("Organization V2.2 Phase 3 mixed position charts", () => {
  for (const width of [390, 768, 1280, 1440]) {
    test(
      "shows rows/tree/cards inside corresponding units without duplicate assignments at " + width + "px",
      async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await installOrganizationFixture(page, "rows", true);
        await page.goto("/organization/" + encodeURIComponent(slug));
        await dismissGateIfVisible(page);
        await showAllDivisionPersonnel(page);

        const hierarchy = page.getByRole("region", { name: "ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้" });
        await expect(hierarchy).toBeVisible();
        await expect(page.getByRole("region", { name: "แถวระดับ 1 แถว 1 เลื่อนแนวนอนได้" })).toBeAttached();
        await expect(page.getByRole("region", { name: /ผังสายบังคับบัญชา/ })).toBeAttached();
        await expect(page.getByRole("region", { name: /ผังสายบังคับบัญชา/ }).getByText("หัวหน้างานหลักสูตร")).toBeAttached();
        await expect(
          page.getByRole("region", { name: "ผังบุคลากรตามหน่วยงาน" }).getByText("งานประสานทะเบียน")
        ).toBeAttached();
        await expect(
          page.getByRole("region", { name: "ผังบุคลากรตามหน่วยงาน" }).getByText("ยังไม่มีผู้ดำรงตำแหน่ง")
        ).toBeAttached();
        await expect(page.getByRole("region", { name: "ผังบุคลากรตามหน่วยงาน" }).getByText("บุคลากรทดสอบ")).toHaveCount(2);
        // Duty details are now intentionally behind the person-details dialog.
        await expect(page.getByRole("region", { name: "ผังบุคลากรตามหน่วยงาน" }).getByText("งานทะเบียนควบคู่")).toHaveCount(
          0
        );
        await page.getByRole("button", { name: "ดูรายละเอียด บุคลากรทดสอบ" }).last().click();
        await expect(page.getByRole("dialog").getByText("งานทะเบียนควบคู่")).toBeVisible();
        await page.getByRole("dialog").getByRole("button", { name: "ปิด" }).click();
        await expect(page.getByRole("region", { name: "ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้" })).toHaveCount(1);
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
          .toBe(true);
      }
    );
  }
});

test.describe("Organization V2.2 Phase 5 final browser regression", () => {
  for (const width of [390, 768, 1280, 1440]) {
    test("mixed A/B/Cards chart, connectors, WCAG and keyboard at " + width + "px", async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      let detailCalls = 0;
      await installOrganizationFixture(page, "rows", true);
      page.on("request", (request) => {
        if (request.url().includes("/api/public/organization/")) detailCalls += 1;
      });
      await page.goto("/organization/" + encodeURIComponent(slug));
      await dismissGateIfVisible(page);
      await showAllDivisionPersonnel(page);

      const hierarchy = page.getByRole("region", { name: "ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้" });
      await expect(hierarchy).toBeVisible();
      await expect(hierarchy.getByRole("link", { name: "งานทะเบียน" })).toHaveAttribute(
        "href",
        "/organization/" + encodeURIComponent("งานทะเบียน")
      );
      await expect(hierarchy.getByRole("link", { name: "งานย่อยด้านหลักสูตร" })).toBeAttached();
      const rows = page.getByRole("region", { name: "แถวระดับ 1 แถว 1 เลื่อนแนวนอนได้" });
      const tree = page.getByRole("region", { name: /ผังสายบังคับบัญชา/ });
      await expect(rows).toBeAttached();
      await expect(tree).toBeAttached();
      await expect(rows).toHaveClass(/rcat-focus-ring/);
      await expect(tree).toHaveClass(/rcat-focus-ring/);
      await expect(page.getByRole("region", { name: "ผังบุคลากรตามหน่วยงาน" }).getByText("งานประสานทะเบียน")).toHaveCount(
        1
      );
      await expect(page.getByRole("region", { name: "ผังบุคลากรตามหน่วยงาน" }).getByText("บุคลากรทดสอบ")).toHaveCount(2);
      await expect(page.getByRole("region", { name: "ผังบุคลากรตามหน่วยงาน" }).getByText("งานทะเบียนควบคู่")).toHaveCount(0);
      await page.getByRole("button", { name: "ดูรายละเอียด บุคลากรทดสอบ" }).last().click();
      await expect(page.getByRole("dialog").getByText("งานทะเบียนควบคู่")).toBeVisible();
      await page.getByRole("dialog").getByRole("button", { name: "ปิด" }).click();
      await expect(tree.getByText("หัวหน้างานหลักสูตร")).toBeAttached();
      await expect(tree.getByText("ผู้ช่วยงานหลักสูตร")).toBeAttached();

      const connectors = await hierarchy.getByRole("link", { name: "ฝ่ายวิชาการ" }).evaluate((link) => {
        const children = link.closest("li")?.querySelector(":scope > ul");
        return children
          ? {
              branchCount: children.querySelectorAll(":scope > li").length,
              line: getComputedStyle(children, "::before").borderLeftWidth
            }
          : null;
      });
      expect(connectors).toEqual({ branchCount: 3, line: "2px" });
      const siblingRail = await hierarchy.getByRole("link", { name: "ฝ่ายวิชาการ" }).evaluate((link) => {
        const children = link.closest("li")?.querySelectorAll(":scope > ul > li");
        if (!children || children.length !== 3) return null;
        const [first, middle, last] = Array.from(children);
        return {
          firstLeft: getComputedStyle(first, "::before").display,
          firstRight: getComputedStyle(first, "::after").borderTopWidth,
          middleLeft: getComputedStyle(middle, "::before").borderTopWidth,
          middleRight: getComputedStyle(middle, "::after").borderTopWidth,
          lastLeft: getComputedStyle(last, "::before").borderTopWidth,
          lastRight: getComputedStyle(last, "::after").borderTopWidth,
          stems: Array.from(children).map((child) => getComputedStyle(child, "::after").borderLeftWidth)
        };
      });
      expect(siblingRail).toEqual({
        firstLeft: "none",
        firstRight: "2px",
        middleLeft: "2px",
        middleRight: "2px",
        lastLeft: "2px",
        lastRight: "0px",
        stems: ["2px", "2px", "2px"]
      });
      const childStem = await tree.locator('[data-org-position-id="work2-member"]').evaluate((child) => ({
        line: getComputedStyle(child, "::after").borderLeftWidth,
        rail: getComputedStyle(child, "::after").borderTopWidth
      }));
      expect(childStem).toEqual({ line: "2px", rail: "0px" });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
        .toBe(true);

      await hierarchy.focus();
      await expect(hierarchy).toBeFocused();
      if (width === 390) {
        expect(await hierarchy.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(358);
        await page.keyboard.press("Tab");
        await expect(hierarchy.getByRole("link", { name: slug, exact: true })).toBeFocused();
      }

      const audit = await new AxeBuilder({ page })
        .include("main")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(
        audit.violations.map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.map((n) => n.target) }))
      ).toEqual([]);
      expect(detailCalls).toBeLessThanOrEqual(2);
    });
  }
});

test("wide unit hierarchy opens at its root and supports local pan and reset on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await installOrganizationFixture(page, "rows", false, 8);
  let detailCalls = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/public/organization/")) detailCalls += 1;
  });
  await page.goto("/organization/" + encodeURIComponent(slug));
  await dismissGateIfVisible(page);
  const region = page.getByRole("region", { name: "ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้" });
  const controls = region.locator("..");
  const root = region.getByRole("link", { name: "ฝ่ายวิชาการ" });
  const rootOffset = () =>
    root.evaluate((element) => {
      const viewport = element.closest('[role="region"]')!;
      const anchor = element.getBoundingClientRect();
      const bounds = viewport.getBoundingClientRect();
      return Math.abs(anchor.left + anchor.width / 2 - bounds.left - bounds.width / 2);
    });
  await expect.poll(rootOffset).toBeLessThanOrEqual(2);
  const requestsBeforePan = detailCalls;
  await controls.getByText("มุมมองผัง", { exact: true }).click();
  await controls.getByRole("button", { name: "เลื่อนซ้าย", exact: true }).click();
  await expect.poll(rootOffset).toBeGreaterThan(20);
  await controls.getByRole("button", { name: "กลับตำแหน่งหลัก", exact: true }).click();
  await expect.poll(rootOffset).toBeLessThanOrEqual(2);
  await controls.getByRole("button", { name: "เลื่อนขวา", exact: true }).click();
  await expect.poll(rootOffset).toBeGreaterThan(20);
  expect(detailCalls).toBe(requestsBeforePan);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    .toBe(true);
});

test.describe("Organization V2.2 Phase 5 high-cardinality browser regression", () => {
  for (const width of [390, 1440]) {
    test(
      "more than 100 siblings remain in the diagram rather than expanding the document at " + width + "px",
      async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await installOrganizationFixture(page, "cards", false, 128);
        await page.goto("/organization/" + encodeURIComponent(slug));
        await dismissGateIfVisible(page);
        const region = page.getByRole("region", { name: "ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้" });
        await expect(region).toBeVisible();
        await expect(region.getByRole("link")).toHaveCount(133);
        await expect(region.getByRole("link", { name: "หน่วยงานพิเศษ 127" })).toBeAttached();
        const count = await region
          .getByRole("link", { name: "ฝ่ายวิชาการ" })
          .evaluate((link) => link.closest("li")?.querySelectorAll(":scope > ul > li").length ?? 0);
        expect(count).toBe(131);
        expect(await region.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
          .toBe(true);
        await region.focus();
        await expect(region).toBeFocused();
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
      }
    );
  }
});

test.describe("Organization field regression: Cards positions should not be a vertical list", () => {
  for (const width of [390, 1440]) {
    test("shows two Cards-mode positions beside each other at " + width + "px", async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await installOrganizationFixture(page, "cards", false, 0, true);
      await page.goto("/organization/" + encodeURIComponent(slug));
      await dismissGateIfVisible(page);

      const rail = page.getByRole("region", { name: "ตำแหน่งของฝ่ายวิชาการ เลื่อนแนวนอนได้" });
      const left = await rail.getByText("หัวหน้าฝ่าย", { exact: true }).boundingBox();
      const right = await rail.getByText("รองหัวหน้าฝ่าย").boundingBox();
      expect(left).not.toBeNull();
      expect(right).not.toBeNull();
      expect(right!.x).toBeGreaterThan(left!.x);
      expect(Math.abs(right!.y - left!.y)).toBeLessThanOrEqual(2);
      await expect(rail).toHaveClass(/rcat-focus-ring/);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
        .toBe(true);
    });
  }
});

test.describe("Organization field regression: no phantom header or narrow vertical personnel", () => {
  for (const width of [390, 630, 1440]) {
    for (const mode of ["rows", "tree"] as const) {
      test(`renders ${mode} root over deputy, not level-columns, at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await installOrganizationFixture(page, mode);
        await page.goto("/organization/" + encodeURIComponent(slug));
        await dismissGateIfVisible(page);

        const personnel = page.getByRole("region", { name: "ผังบุคลากรตามหน่วยงาน" });
        const diagram = page.getByRole("region", { name: "ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้" });
        await expect(personnel).toBeVisible();
        await expect(diagram).toBeVisible();
        await expect(diagram.getByText("บุคลากรทดสอบ")).toHaveCount(0);
        const first = await personnel.getByText("หัวหน้าฝ่าย", { exact: true }).boundingBox();
        const second = await personnel.getByText("รองหัวหน้าฝ่าย", { exact: true }).boundingBox();
        expect(first).not.toBeNull();
        expect(second).not.toBeNull();
        expect(second!.y).toBeGreaterThan(first!.y);
        expect(Math.abs(second!.x + second!.width / 2 - (first!.x + first!.width / 2))).toBeLessThanOrEqual(12);
        await expect(
          personnel.getByRole("region", {
            name: mode === "rows" ? "ผังบุคลากรแบบระดับและแถว เลื่อนแนวนอนได้" : "ผังสายบังคับบัญชา เลื่อนแนวนอนเพื่อดูตำแหน่งทั้งหมด"
          })
        ).toHaveAttribute("data-org-position-flow", "top-down");
        await expect(page.locator('main [aria-hidden="true"].MuiSkeleton-root')).toHaveCount(0);
        await expect(page.locator('main svg[data-testid="AccountTreeOutlinedIcon"]')).toHaveCount(0);
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
          .toBe(true);
      });
    }
  }
});

test("organization route has no React 418 hydration error or phantom shell skeleton", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const hydrationErrors: string[] = [];
  const recordHydrationError = (text: string) => {
    if (
      /react\.dev\/errors\/418|Minified React error #418|hydration (failed|mismatch)|server rendered HTML/i.test(text)
    ) {
      hydrationErrors.push(text);
    }
  };
  page.on("console", (message) => {
    if (message.type() === "error") recordHydrationError(message.text());
  });
  page.on("pageerror", (error) => recordHydrationError(error.message));

  await installOrganizationFixture(page, "rows");
  await page.goto("/organization/" + encodeURIComponent(slug));
  await dismissGateIfVisible(page);
  await expect(page.getByRole("region", { name: "ผังบุคลากรตามหน่วยงาน" })).toBeVisible();
  await expect(page.locator('main svg[data-testid="AccountTreeOutlinedIcon"]')).toHaveCount(0);
  await expect(page.locator('[data-cls-region="public-shell"] .MuiSkeleton-root')).toHaveCount(0);
  expect(hydrationErrors).toEqual([]);
});

test.describe("Organization field regression: multiple people holding one position", () => {
  for (const width of [390, 1440]) {
    for (const mode of ["rows", "tree"] as const) {
      test(`keeps all occupants side-by-side in the same ${mode} position at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await installOrganizationFixture(page, mode, false, 0, false, true);
        await page.goto("/organization/" + encodeURIComponent(slug));
        await dismissGateIfVisible(page);

        const personnel = page.getByRole("region", { name: "ผังบุคลากรตามหน่วยงาน" });
        const occupants = personnel.locator('[data-org-position-cards="position-1"]');
        const first = await occupants.getByText("บุคลากรทดสอบ").boundingBox();
        const second = await occupants.getByText("บุคลากรร่วมตำแหน่ง").boundingBox();
        expect(first).not.toBeNull();
        expect(second).not.toBeNull();
        expect(second!.x).toBeGreaterThan(first!.x);
        expect(Math.abs(second!.y - first!.y)).toBeLessThanOrEqual(3);
        await expect(occupants.locator(".MuiCard-root")).toHaveCount(2);
        const deputy = await personnel.getByText("บุคลากรคนที่สอง").boundingBox();
        expect(deputy!.y).toBeGreaterThan(first!.y);
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
          .toBe(true);
      });
    }
  }
});

test("unit chart zoom and fullscreen retain focus, hierarchy and request scope", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await installOrganizationFixture(page, "rows", false, 8);
  const organizationRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/public/organization")) organizationRequests.push(request.url());
  });
  await page.goto("/organization/" + encodeURIComponent(slug));
  await dismissGateIfVisible(page);
  const region = page.getByRole("region", { name: "ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้" });
  const controls = region.locator("..").getByRole("group", { name: "ปรับมุมมองผัง" });
  const root = region.getByRole("link", { name: "ฝ่ายวิชาการ" });
  const width = () => root.evaluate((node) => node.getBoundingClientRect().width);
  const normalWidth = await width();
  const requests = organizationRequests.length;
  await region.locator("..").getByText("มุมมองผัง", { exact: true }).click();
  const zoomIn = controls.getByRole("button", { name: "ขยายผัง" });
  const zoomOut = controls.getByRole("button", { name: "ย่อผัง" });
  await zoomIn.focus();
  await page.keyboard.press("Enter");
  await expect.poll(width).toBeGreaterThan(normalWidth);
  await expect(zoomIn).toBeFocused();
  await expect(controls.getByRole("button", { name: /ขนาดปัจจุบัน 125%/ })).toBeVisible();
  await zoomOut.click();
  await zoomOut.click();
  await expect.poll(width).toBeLessThan(normalWidth);
  await controls.getByRole("button", { name: /ขนาดปัจจุบัน 75%/ }).click();
  await expect.poll(width).toBe(normalWidth);

  const fullscreen = controls.getByRole("button", { name: "เต็มหน้าจอ" });
  await fullscreen.focus();
  await page.keyboard.press("Enter");
  await expect(fullscreen).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => region.evaluate((node) => document.fullscreenElement?.contains(node))).toBe(true);
  await fullscreen.click();
  await expect(fullscreen).toHaveAttribute("aria-pressed", "false");
  await expect(fullscreen).toBeFocused();
  await expect(root).toBeAttached();
  expect(organizationRequests).toHaveLength(requests);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

test.describe("Organization mobile touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 900 } });

  test("a touch pan scrolls the hierarchy without widening the page", async ({ page }) => {
    await installOrganizationFixture(page, "rows", false, 8);
    await page.goto("/organization/" + encodeURIComponent(slug));
    await dismissGateIfVisible(page);
    const region = page.getByRole("region", { name: "ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้" });
    await region.scrollIntoViewIfNeeded();
    const scroll = () => region.evaluate((element) => element.scrollLeft);
    await expect.poll(scroll).toBeGreaterThan(0);
    const initial = await scroll();
    const bounds = (await region.boundingBox())!;
    const client = await page.context().newCDPSession(page);
    const start = {
      x: Math.round(bounds.x + bounds.width - 28),
      y: Math.round(Math.min(870, bounds.y + bounds.height / 2))
    };
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
    for (let step = 1; step <= 6; step++) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: start.x - step * 24, y: start.y }]
      });
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(scroll).toBeGreaterThan(initial + 30);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  });
});

const personnelChartRegions = {
  rows: "ผังบุคลากรแบบระดับและแถว เลื่อนแนวนอนได้",
  tree: "ผังสายบังคับบัญชา เลื่อนแนวนอนเพื่อดูตำแหน่งทั้งหมด",
  cards: "ตำแหน่งของฝ่ายวิชาการ เลื่อนแนวนอนได้"
} as const;

for (const mode of ["rows", "tree", "cards"] as const) {
  test(`fullscreen personnel details remain visible and accessible in Public ${mode}`, async ({ page }) => {
    await installOrganizationFixture(page, mode);
    await page.goto("/organization/" + encodeURIComponent(slug));
    await dismissGateIfVisible(page);
    const chart = page.getByRole("region", { name: personnelChartRegions[mode], exact: true });
    await verifyOrganizationFullscreenDialog(page, chart, "บุคลากรทดสอบ");
  });
}

for (const width of [360, 390, 430, 630, 768, 1280, 1440]) {
  test(`keeps the dense organization reachable at ${width}px without changing its composition on zoom`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await installOrganizationFixture(page, "cards", false, 8, true);
    await page.goto("/organization/" + encodeURIComponent(slug));
    await dismissGateIfVisible(page);
    const layout = page.locator("[data-org-composition]");
    const hierarchy = page.getByRole("region", { name: "ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้" });
    await expect(layout).toHaveAttribute("data-org-composition", "stacked");
    await hierarchy.scrollIntoViewIfNeeded();
    const end = hierarchy.getByRole("link", { name: "หน่วยงานพิเศษ 7" });
    await end.focus();
    await expect(end).toBeFocused();
    await expect
      .poll(() =>
        end.evaluate((link) => {
          const frame = link.closest("[data-org-chart-viewport]")!.getBoundingClientRect();
          const bounds = link.getBoundingClientRect();
          return bounds.left >= frame.left - 1 && bounds.right <= frame.right + 1;
        })
      )
      .toBe(true);

    const chart = page.getByRole("region", { name: "ตำแหน่งของฝ่ายวิชาการ เลื่อนแนวนอนได้" });
    await expect(chart.locator("[data-org-photo-ratio]")).toHaveCount(2);
    const dimensions = await chart.locator("[data-org-photo-ratio]").evaluateAll((nodes) =>
      nodes.map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
      })
    );
    expect(dimensions.map(({ width, height }) => [width, height])).toEqual([
      [120, 160],
      [120, 160]
    ]);
    expect(dimensions[0]!.y).toBe(dimensions[1]!.y);
    expect(dimensions[1]!.x).toBeGreaterThan(dimensions[0]!.x);
    expect(await chart.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);

    const controls = hierarchy.locator("..");
    const summary = controls.getByText("มุมมองผัง", { exact: true });
    await summary.click();
    const expand = controls.getByRole("button", { name: "ขยายผัง" });
    await expand.click();
    await expect(layout).toHaveAttribute("data-org-composition", "stacked");
    await expect(controls.getByRole("button", { name: /ขนาดปัจจุบัน 125%/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(summary).toBeFocused();
    await expect(expand).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("F6-C03 Public chart disclosures identify their own chart and restore keyboard focus", async ({ page }) => {
  await installOrganizationFixture(page, "rows", true);
  await page.goto("/organization/" + encodeURIComponent(slug));
  await dismissGateIfVisible(page);
  await showAllDivisionPersonnel(page);

  const charts = [
    ["ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้", "ผังโครงสร้างหน่วยงาน ฝ่ายวิชาการ"],
    ["ผังบุคลากรแบบระดับและแถว เลื่อนแนวนอนได้", "ผังบุคลากร ฝ่ายวิชาการ"],
    ["ตำแหน่งของงานทะเบียน เลื่อนแนวนอนได้", "ผังบุคลากร งานทะเบียน"],
    ["ผังสายบังคับบัญชา เลื่อนแนวนอนเพื่อดูตำแหน่งทั้งหมด", "ผังบุคลากร งานพัฒนาหลักสูตรและการเรียนรู้"]
  ];
  const viewportIds = [];
  for (const [regionName, context] of charts) {
    const chart = page.getByRole("region", { name: regionName, exact: true });
    const panel = chart.locator("..");
    const summary = panel.locator("summary");
    const id = await chart.getAttribute("id");
    expect(id).toBeTruthy();
    viewportIds.push(id);
    await expect(summary).toHaveAccessibleName(`มุมมองผัง: ${context}`);
    await expect(summary).toHaveText("มุมมองผัง");
    await expect(summary).toHaveAttribute("aria-controls", id!);
    const zoom = panel.getByRole("button", { name: "ขยายผัง", exact: true });
    for (const key of ["Enter", "Space"]) {
      await summary.press(key);
      await expect(zoom).toBeVisible();
      await expect(zoom).toHaveAttribute("aria-controls", id!);
      await zoom.press("Escape");
      await expect(summary).toBeFocused();
      await expect(zoom).toBeHidden();
    }
  }
  expect(new Set(viewportIds).size).toBe(charts.length);
});

for (const width of [360, 390, 430, 630, 768, 1280, 1440]) {
  test(`F6-C01 Cards keep the vacant position compact at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installOrganizationFixture(page, "cards", false, 0, true, true, true);
    await page.goto("/organization/" + encodeURIComponent(slug));
    await dismissGateIfVisible(page);
    const chart = page.getByRole("region", { name: "ตำแหน่งของฝ่ายวิชาการ เลื่อนแนวนอนได้" });
    const occupied = chart.locator("[data-org-assignment]");
    const vacant = chart.locator(".MuiCard-root").filter({ hasText: "ตำแหน่งประสานงานหลักสูตรที่ว่าง" });
    await expect(occupied).toHaveCount(3);
    await expect(occupied.first().locator("p").nth(0)).toHaveCSS("font-size", "14px");
    await expect(occupied.first().locator("p").nth(1)).toHaveCSS("font-size", "13px");
    await expect(vacant.getByText("ยังไม่มีผู้ดำรงตำแหน่ง")).toBeVisible();
    const vacancy = (await vacant.boundingBox())!;
    const cards = await occupied.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { width, height, x, y } = node.getBoundingClientRect();
        const photo = node.querySelector("[data-org-photo-ratio]")!.getBoundingClientRect();
        return { width, height, x, y, photo: [photo.width, photo.height] };
      })
    );
    for (const [index, card] of cards.entries()) {
      expect(card.photo).toEqual([120, 160]);
      expect(card.height).toBe(cards[0]!.height);
      expect(card.width).toBe(vacancy.width);
      expect(card.y).toBeCloseTo(vacancy.y, 0);
      expect(card.x).toBeLessThan(cards[index + 1]?.x ?? vacancy.x);
    }
    expect(vacancy.height).toBeLessThan(cards[0]!.height);
    expect(await vacant.evaluate((node) => node.scrollWidth)).toBeLessThanOrEqual(vacancy.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

for (const width of [360, 1440]) {
  test(`F8 Thai names and titles remain legible at ${width}px and 200% text size`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installOrganizationFixture(page, "cards", false, 0, true, true, true, true);
    await page.goto("/organization/" + encodeURIComponent(slug));
    await dismissGateIfVisible(page);

    const card = page.locator('[data-org-assignment="assignment-1"]');
    const name = card.getByText(longThaiName, { exact: true });
    const title = card.getByText(longThaiPosition, { exact: true });
    const details = card.getByRole("button", { name: `ดูรายละเอียด ${longThaiName}` });
    await expect(name).toHaveCSS("font-size", "14px");
    await expect(name).toHaveCSS("font-weight", "600");
    await expect(name).toHaveCSS("font-family", /Sarabun/);
    await expect(name).toHaveCSS("word-break", "normal");
    await expect(name).toHaveCSS("overflow-wrap", "break-word");
    await expect(title).toHaveCSS("font-size", "13px");
    await expect(card.getByText("ครูชำนาญการพิเศษ")).toHaveCSS("font-size", "12px");
    await expect(details).toHaveCSS("font-size", "12px");
    await expect(page.locator("html")).toHaveAttribute("lang", "th");
    await expect
      .poll(() => page.evaluate(async () => (await document.fonts.load("600 14px Sarabun", "เกื้อกูล")).length))
      .toBeGreaterThan(0);

    const checkThaiLines = async (text: typeof name) => {
      const lines = await text.evaluate((element) => {
        const source = element.firstChild!;
        const text = source.textContent!;
        const graphemes = new Intl.Segmenter("th", { granularity: "grapheme" });
        const words = new Intl.Segmenter("th", { granularity: "word" });
        const boundaries = new Set([...words.segment(text)].map(({ index }) => index));
        const range = document.createRange();
        const lines = new Map<number, number>();
        for (const { segment, index } of graphemes.segment(text)) {
          if (!segment.trim()) continue;
          range.setStart(source, index);
          range.setEnd(source, index + segment.length);
          const { y } = range.getBoundingClientRect();
          if (!lines.has(y)) lines.set(y, index);
        }
        return [...lines.values()].map((start) => ({ start, atWordBoundary: boundaries.has(start) }));
      });
      expect(lines.length).toBeGreaterThan(1);
      expect(lines.every(({ atWordBoundary }) => atWordBoundary)).toBe(true);
    };
    await checkThaiLines(name);
    await checkThaiLines(title);

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await expect(name).toHaveCSS("font-size", "28px");
    await expect(title).toHaveCSS("font-size", "26px");
    const scope = page.getByRole("combobox", { name: "ขอบเขตบุคลากร" });
    await expect(scope).toHaveCSS("white-space", "normal");
    await expect(scope).toHaveCSS("text-overflow", "clip");
    expect(await scope.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await expect(name).toHaveText(longThaiName);
    await expect(title).toHaveText(longThaiPosition);
    for (const text of [name, title]) {
      await checkThaiLines(text);
      const visible = await text.evaluate((element) => {
        const style = getComputedStyle(element);
        return (
          element.scrollWidth <= element.clientWidth + 1 &&
          element.scrollHeight <= element.clientHeight + 1 &&
          style.textOverflow === "clip" &&
          style.webkitLineClamp === "none"
        );
      });
      expect(visible).toBe(true);
    }
    const portrait = await card.locator("[data-org-photo-ratio]").boundingBox();
    expect([portrait?.width, portrait?.height]).toEqual([120, 160]);
    expect((await details.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    const chart = page.getByRole("region", { name: "ตำแหน่งของฝ่ายวิชาการ เลื่อนแนวนอนได้" });
    const summary = chart.locator("..").locator("summary");
    await summary.press("Enter");
    const zoom = chart.locator("..").getByRole("button", { name: "ขยายผัง" });
    await expect(zoom).toBeInViewport();
    expect((await zoom.boundingBox())?.width).toBeGreaterThanOrEqual(44);
    await zoom.press("Escape");
    await expect(summary).toBeFocused();
    await details.press("Enter");
    await expect(page.getByRole("dialog", { name: longThaiName })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(details).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
