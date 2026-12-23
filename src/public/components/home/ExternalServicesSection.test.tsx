import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ExternalServiceLink, MediaAsset } from "../../../types";
import { ExternalServicesSection } from "./ExternalServicesSection";

const mediaIcon: MediaAsset = {
  id: "media-icon-1",
  name: "Service icon",
  type: "image",
  size: "12 KB",
  owner: "Admin",
  driveUrl: "https://example.edu/service-icon.png",
  thumbnailUrl: "https://example.edu/service-icon-thumbnail.png",
  updatedAt: "2026-08-08T00:00:00.000Z"
};

const services: ExternalServiceLink[] = [
  {
    id: "service-media",
    title: "บริการรูปภาพ",
    description: "ใช้รูปจากคลังสื่อ",
    href: "https://example.edu/media-service",
    tone: "student",
    iconKey: "media:media-icon-1",
    enabled: true,
    order: 1,
    updatedAt: "2026-08-08T00:00:00.000Z"
  },
  {
    id: "service-link",
    title: "บริการค่าเริ่มต้น",
    description: "ใช้ Link icon",
    href: "https://example.edu/link-service",
    tone: "general",
    iconKey: "apps",
    enabled: true,
    order: 2,
    updatedAt: "2026-08-08T00:00:00.000Z"
  }
];

describe("ExternalServicesSection media icons", () => {
  it("renders an uploaded media image and falls back to Link for legacy or unselected icons", () => {
    const { container } = render(<ExternalServicesSection items={services} mediaAssets={[mediaIcon]} />);

    const mediaSlot = container.querySelector('[data-external-service-icon-source="media"]');
    const linkSlot = container.querySelector('[data-external-service-icon-source="link"]');

    expect(mediaSlot).not.toBeNull();
    expect(mediaSlot?.querySelector("img")).toHaveAttribute("src", "https://example.edu/service-icon-thumbnail.png");
    expect(linkSlot).not.toBeNull();
    expect(linkSlot?.querySelector("img")).toBeNull();
  });

  it("falls back to Link when the referenced media image is missing", () => {
    const { container } = render(<ExternalServicesSection items={[services[0]!]} mediaAssets={[]} />);

    expect(container.querySelector('[data-external-service-icon-source="media"]')).toBeNull();
    expect(container.querySelector('[data-external-service-icon-source="link"]')).not.toBeNull();
  });
});

describe("ExternalServicesSection V3 status", () => {
  const onlineService = { ...services[0]!, href: "https://rms.rcat.ac.th" };
  const offlineService = { ...services[1]!, href: "https://pdf.rcat.ac.th" };

  it("keeps heading singular and uses the shared calendar status for current probe results", () => {
    const { container, getByRole, getByText } = render(
      <ExternalServicesSection
        items={[onlineService, offlineService]}
        mediaAssets={[mediaIcon]}
        snapshot={{
          checkedAt: Date.now(),
          statuses: { "https://rms.rcat.ac.th": "online", "https://pdf.rcat.ac.th": "offline" }
        }}
      />
    );
    expect(getByRole("heading", { name: "บริการออนไลน์และลิงก์ที่เกี่ยวข้อง", level: 2 })).toBeInTheDocument();
    expect(container.querySelectorAll("h2")).toHaveLength(1);
    expect(getByText("Online").closest("[data-semantic-status]")).toHaveAttribute("data-semantic-status", "active");
    expect(getByText("Offline").closest("[data-semantic-status]")).toHaveAttribute("data-semantic-status", "ended");
    expect(getByRole("link", { name: "เปิดลิงก์บริการ บริการรูปภาพ" })).toHaveAccessibleDescription("Online");
    expect(getByRole("link", { name: "เปิดลิงก์บริการ บริการรูปภาพ" })).toHaveAttribute("href", onlineService.href);
    expect(getByText("ใช้รูปจากคลังสื่อ")).toBeInTheDocument();
  });

  it("never marks a stale snapshot or homepage placeholder as online/offline", () => {
    const { getByText, queryByText } = render(
      <ExternalServicesSection
        items={[onlineService, { ...offlineService, href: "https://www.rcat.ac.th" }]}
        snapshot={{ checkedAt: Date.now() - 60 * 60 * 1000, statuses: { "https://rms.rcat.ac.th": "online" } }}
      />
    );
    expect(getByText("ไม่ทราบ")).toBeInTheDocument();
    expect(getByText("ไม่ระบุ")).toBeInTheDocument();
    expect(queryByText("Online")).not.toBeInTheDocument();
    expect(queryByText("Offline")).not.toBeInTheDocument();
  });
});
