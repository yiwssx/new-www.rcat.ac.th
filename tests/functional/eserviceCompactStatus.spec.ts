import { expect, test } from "@playwright/test";
import { ESERVICE_PROBE_ORIGINS, ESERVICE_STATUS_PATH } from "../../shared/eserviceReachability";
import { createPublicHomeSnapshot, installPublicHomeFixture } from "./fixtures/publicHomeCarouselFixture";

const radio = "https://radio.rcat.ac.th";
const pos = "https://pos.rcat.ac.th";
const services = ESERVICE_PROBE_ORIGINS.map((href, i) => ({
  id: `service-${i}`,
  title: i === 0 ? "ระบบบริหารสถานศึกษาและการติดตามประเมินผลนักเรียนนักศึกษาระดับสถานศึกษา" : `บริการ RCAT ${i + 1}`,
  description: "คำอธิบายบริการสำหรับนักเรียน นักศึกษา ผู้ปกครอง ครู และบุคลากร ไม่ตัดข้อความ",
  href,
  tone: "general",
  iconKey: "link",
  enabled: true,
  order: i,
  updatedAt: "2026-07-17T00:00:00.000Z"
}));

for (const width of [320, 390, 1199, 1200, 1363]) {
  test(`E-Service V3 preserves anchor and compact status at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await installPublicHomeFixture(page);
    const snapshot = { ...createPublicHomeSnapshot(), externalServices: services };
    await page.route("**/api/public/home", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(snapshot) })
    );
    const probes: string[] = [];
    // Intercept every reviewed origin, so this test cannot send live requests.
    await page.route(
      (url) => ESERVICE_PROBE_ORIGINS.some((origin) => origin === url.origin),
      async (route) => {
        const request = route.request();
        probes.push(new URL(request.url()).origin);
        expect(request.method()).toBe("HEAD");
        if (new URL(request.url()).origin === ESERVICE_PROBE_ORIGINS[2]) {
          expect(new URL(request.url()).pathname).toBe("/web/Login.htm");
          await route.fulfill({ status: 200 });
        } else if (new URL(request.url()).origin === pos) {
          expect(new URL(request.url()).pathname).toBe("/");
          await route.fulfill({ status: 200 });
        } else {
          await route.abort();
        }
      }
    );
    let reads = 0;
    await page.route(`**${ESERVICE_STATUS_PATH}`, async (route) => {
      reads++;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({
          checkedAt: Date.now(),
          statuses: {
            [ESERVICE_PROBE_ORIGINS[0]]: "online",
            [ESERVICE_PROBE_ORIGINS[1]]: "offline",
            [ESERVICE_PROBE_ORIGINS[2]]: "unknown",
            [ESERVICE_PROBE_ORIGINS[3]]: "unknown",
            [radio]: "online",
            [pos]: "unknown"
          }
        })
      });
    });

    await page.goto("/#e-service");
    const visible = page.locator("[data-e-service-anchor]:visible");
    await expect(visible).toHaveCount(1);
    const cards = visible.getByRole("link", { name: /เปิดลิงก์บริการ/ });
    await expect(cards).toHaveCount(19);
    await expect(cards.first().getByText("Online", { exact: true })).toBeVisible();
    await expect(cards.nth(1).getByText("Offline", { exact: true })).toBeVisible();
    await expect(cards.nth(2).getByText("Online", { exact: true })).toBeVisible();
    await expect(cards.nth(3).getByText("ไม่ทราบ", { exact: true })).toBeVisible();
    await expect(cards.nth(17)).toHaveAttribute("href", radio);
    await expect(cards.nth(17).getByText("Online", { exact: true })).toBeVisible();
    await expect(cards.nth(18)).toHaveAttribute("href", pos);
    await expect(cards.nth(18).getByText("Online", { exact: true })).toBeVisible();
    expect(probes.sort()).toEqual([ESERVICE_PROBE_ORIGINS[2], ESERVICE_PROBE_ORIGINS[3], pos].sort());
    await expect(visible.getByRole("heading", { level: 2 })).toHaveCount(1);
    expect(reads).toBe(1);
    const geometry = await cards.evaluateAll((links) => {
      const bounds = links.map((link) => {
        const card = link.getBoundingClientRect();
        const heading = link.querySelector("h3")!.getBoundingClientRect();
        const status = link.querySelector("[data-semantic-status]")!.getBoundingClientRect();
        return {
          x: card.left,
          overflow: link.scrollWidth - link.clientWidth,
          statusAtTop: Math.abs(heading.top - status.top) < 3,
          statusNotOverlapping: heading.right <= status.left + 1,
          statusWithinCard: status.right <= card.right + 1
        };
      });
      return { bounds, columns: new Set(bounds.map((bound) => Math.round(bound.x))).size };
    });
    expect(geometry.columns).toBe(width >= 1199 ? 2 : 1);
    for (const card of geometry.bounds) {
      expect(card.overflow).toBeLessThanOrEqual(1);
      expect(card.statusAtTop).toBe(true);
      expect(card.statusNotOverlapping).toBe(true);
      expect(card.statusWithinCard).toBe(true);
    }
    expect(new URL(page.url()).hash).toBe("#e-service");
  });
}
