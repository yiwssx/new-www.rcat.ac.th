import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

export async function verifyOrganizationFullscreenDialog(page: Page, chart: Locator, name: string) {
  const fullscreen = chart.locator("..").getByRole("button", { name: "เต็มหน้าจอ", exact: true });
  const trigger = chart.getByRole("button", { name: "ดูรายละเอียด " + name, exact: true });
  const dialog = page.getByRole("dialog", { name, exact: true });
  const close = dialog.getByRole("button", { name: "ปิด", exact: true });

  await chart.locator("..").getByText("มุมมองผัง", { exact: true }).click();
  await fullscreen.click();
  await expect(fullscreen).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => chart.evaluate((node) => document.fullscreenElement?.contains(node))).toBe(true);
  await trigger.click();
  await expect(dialog).toBeVisible();

  const visibleDetails = () =>
    close.evaluate((button) => {
      const bounds = button.getBoundingClientRect();
      const top = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      const details = button.closest('[role="dialog"]');
      return {
        insideFullscreen: Boolean(document.fullscreenElement?.contains(details)),
        receivesPointer: button.contains(top)
      };
    });

  await test.info().attach("fullscreen-dialog", { body: await page.screenshot(), contentType: "image/png" });
  await test.info().attach("fullscreen-hit-test", {
    body: JSON.stringify(await visibleDetails()),
    contentType: "application/json"
  });
  await expect.poll(visibleDetails).toEqual({ insideFullscreen: true, receivesPointer: true });

  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect.poll(() => dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  for (const key of ["Tab", "Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    await expect(close).toBeFocused();
  }
  const audit = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(audit.violations.map(({ id }) => id)).toEqual([]);

  await close.click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(fullscreen).toHaveAttribute("aria-pressed", "true");

  await trigger.click();
  await expect(dialog).toBeVisible();
  // Chromium's native fullscreen transition can occur while the details dialog is open.
  await page.evaluate(() => document.exitFullscreen());
  await expect(dialog).toHaveCount(0);
  await expect(fullscreen).toHaveAttribute("aria-pressed", "false");
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(close).toBeVisible();
  await expect.poll(visibleDetails).toEqual({ insideFullscreen: false, receivesPointer: true });
  await close.click();
  await expect(trigger).toBeFocused();

  await fullscreen.click();
  await expect(fullscreen).toHaveAttribute("aria-pressed", "true");
  await fullscreen.click();
  await expect(fullscreen).toHaveAttribute("aria-pressed", "false");
  await expect(fullscreen).toBeFocused();
}
