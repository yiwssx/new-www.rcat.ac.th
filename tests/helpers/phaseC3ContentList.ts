import { expect, type Locator, type Page, type Response } from "@playwright/test";

function isFilteredContentListResponse(response: Response, origin: string, title: string) {
  if (response.request().method() !== "GET") {
    return false;
  }
  const responseUrl = new URL(response.url());
  if (responseUrl.origin !== origin || responseUrl.pathname !== "/api/admin-proxy") {
    return false;
  }
  const upstreamPath = responseUrl.searchParams.get("path");
  if (!upstreamPath?.startsWith("/api/admin/content?")) {
    return false;
  }
  const upstreamUrl = new URL(upstreamPath, "https://phase-c3.invalid");
  return upstreamUrl.searchParams.get("q") === title;
}

// Start from a fresh authenticated document after each mutation. Do not rely on
// an editor/success-modal accessibility tree or the previous list's cache.
export async function openPhaseC3ContentRow(
  page: Page,
  origin: string,
  title: string,
  expectedCount: 0 | 1 = 1
): Promise<Locator> {
  await page.goto("/admin/content");
  await expect(page.getByRole("heading", { name: "เนื้อหา", exact: true })).toBeVisible();
  await expect(page.getByRole("table", { name: "ตารางเนื้อหา" })).toBeVisible();

  const search = page.getByPlaceholder("ค้นหาเนื้อหา");
  const filteredResponsePromise = page.waitForResponse(
    (response) => isFilteredContentListResponse(response, origin, title),
    { timeout: 30_000 }
  );
  await search.fill(title);
  const filteredResponse = await filteredResponsePromise;
  expect(filteredResponse.ok(), `filtered content list request returned ${filteredResponse.status()}`).toBeTruthy();
  await expect(page.locator(".table-scroll")).toHaveAttribute("aria-busy", "false");

  const row = page.locator("tbody tr").filter({ hasText: title });
  await expect(row, "filtered content row renders after the successful server response settles").toHaveCount(
    expectedCount,
    {
      timeout: 30_000
    }
  );
  if (expectedCount === 1) {
    await expect(row).toBeVisible();
  }
  return row;
}

export async function clickPhaseC3ContentAction(
  row: Locator,
  label: "เผยแพร่" | "ลบ",
  status: "ฉบับร่าง" | "เผยแพร่แล้ว"
) {
  await expect(row.locator('[data-column-id="status"]')).toHaveText(status);
  // Require the actual accessible action, not just a DOM presence or a hidden button.
  const button = row.getByRole("button", { name: label, exact: true });
  await expect(button).toHaveCount(1);
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  await button.click();
}

export async function confirmPhaseC3Swal(page: Page, title: string, button: string) {
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await page.getByRole("button", { name: button, exact: true }).last().click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeHidden();
}
