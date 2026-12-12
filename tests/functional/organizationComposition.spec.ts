import { expect, test, type Page } from "@playwright/test";
import { installPublicAuthIsolationFixture } from "./fixtures/publicAuthIsolationFixture";
import { createPublicHomeSnapshot } from "./fixtures/publicHomeCarouselFixture";
import { compositionCase, shellMenu, learningTitle } from "./fixtures/organizationComposition";

async function openFixture(page: Page, business: boolean) {
  const detail = compositionCase(business);
  await installPublicAuthIsolationFixture(page);
  await page.route("**/api/public/shell*", (route) =>
    route.fulfill({ json: { ...createPublicHomeSnapshot(), menu: shellMenu() } })
  );
  await page.route("**/api/public/organization/**", (route) => route.fulfill({ json: detail }));
  await page.route("**/fixture-portrait.png", (route) =>
    route.fulfill({ contentType: "image/png", path: "public/rcat-logo-128.png" })
  );
  await page.goto("/organization/" + detail.unit.slug);
  await expect(page.locator("[data-org-assignment]")).toHaveCount(18);
  await page.evaluate(() => document.fonts.ready);
}
async function checkPage(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const root = document.documentElement;
        window.scrollTo({ left: 10000, behavior: "instant" });
        const nav = document.querySelector('nav[aria-label="เมนูหลัก"]')!.getBoundingClientRect();
        return [
          root.scrollWidth - root.clientWidth,
          document.body.scrollWidth - root.clientWidth,
          window.scrollX,
          nav.left,
          nav.right - root.clientWidth
        ];
      })
    )
    .toEqual([0, 0, 0, 0, 0]);
}
for (const business of [true, false]) {
  const mode = business ? "tree" : "rows";
  test("F8-C04 balances the Thai ending and aligns actions in " + mode, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 850 });
    await openFixture(page, business);
    const card = page.locator('[data-org-assignment="a1-0"]');
    const name = card.getByText("นางสาว ตัวอย่าง พัฒนาการ", { exact: true });
    const title = card.getByText(learningTitle, { exact: true });
    await card.scrollIntoViewIfNeeded();
    await expect
      .poll(() => card.locator("img").evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    for (const percent of [100, 200]) {
      await page.evaluate((n) => {
        document.documentElement.style.fontSize = n + "%";
      }, percent);
      const lines = await title.evaluate((node) => {
        const text = node.firstChild!;
        const range = document.createRange();
        const tops = new Set<number>();
        for (const { index, segment } of new Intl.Segmenter("th", { granularity: "grapheme" }).segment(
          node.textContent!
        )) {
          if (!segment.trim()) continue;
          range.setStart(text, index);
          range.setEnd(text, index + segment.length);
          tops.add(range.getBoundingClientRect().top);
        }
        range.setStart(text, node.textContent!.indexOf("เรียนรู้"));
        range.setEnd(text, node.textContent!.length);
        return { count: tops.size, ending: range.getClientRects().length };
      });
      expect(lines).toEqual({ count: percent === 100 ? 2 : 4, ending: 1 });
      if (percent === 100)
        expect(
          await name.evaluate((node) => node.clientHeight / parseFloat(getComputedStyle(node).lineHeight))
        ).toBeLessThan(1.1);
      const actions = page.locator('[data-org-position-cards="p2"] button');
      const bottoms = await actions.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().bottom));
      expect(bottoms).toHaveLength(2);
      expect(bottoms[0]).toBeCloseTo(bottoms[1]!, 0);
    }
  });
  test("F8-C05 keeps the document stationary with nested menus and a wide " + mode, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 850 });
    await openFixture(page, business);
    const chart = page.locator('[data-org-chart-viewport="position"]');
    await checkPage(page);
    const desktop = page.getByTestId("public-main-menu-desktop");
    const trigger = desktop.getByRole("link", { name: "ข้อมูลหน่วยงาน", exact: true });
    await trigger.hover();
    await desktop.getByRole("link", { name: "หน่วยงานและฝ่ายงานที่เกี่ยวข้อง", exact: true }).hover();
    const nestedLink = desktop.locator('a[href="/topic8"]');
    await expect(nestedLink).toBeInViewport({ ratio: 1 });
    await nestedLink.hover();
    await checkPage(page);
    await page.mouse.move(0, 0);
    await trigger.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const leaf = desktop.getByRole("link", { name: learningTitle.replace("หลักสูตร", "แผนกวิชา"), exact: true });
    await expect(leaf).toBeFocused();
    await expect(leaf).toBeInViewport({ ratio: 1 });
    await checkPage(page);
    await page.setViewportSize({ width: 1280, height: 850 });
    await expect(leaf).toBeInViewport({ ratio: 1 });
    await checkPage(page);
    await chart.focus();
    await expect.poll(() => chart.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
    await chart.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    expect(await chart.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await checkPage(page);
  });
}

test("F8-C04 keeps the Thai ending together in the academic heading at 430px", async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 850 });
  await openFixture(page, false);
  const heading = page.getByRole("heading", { name: "งานพัฒนาหลักสูตรและการจัดการเรียนรู้", exact: true, level: 1 });
  const endingLines = await heading.evaluate((element) => {
    const text = element.firstChild!;
    const range = document.createRange();
    range.setStart(text, element.textContent!.indexOf("เรียนรู้"));
    range.setEnd(text, element.textContent!.length);
    return range.getClientRects().length;
  });
  expect(endingLines).toBe(1);
});
