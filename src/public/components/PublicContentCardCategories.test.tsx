import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PublicContentCardItem } from "../../types";
import PublicContentCard from "./PublicContentCard";
import { publicContentImageLabel } from "../utils/publicContentCategoryBadges";
function content(overrides: Partial<PublicContentCardItem> = {}): PublicContentCardItem {
  return {
    id: "content-1",
    title: "ข่าวทดสอบ",
    slug: "test-news",
    type: "news",
    status: "published",
    owner: "Admin",
    summary: "สรุป",
    category: "ข่าว",
    tags: [],
    canonicalUrl: "",
    featured: false,
    readingMinutes: 1,
    template: "standard",
    featuredMediaId: "",
    mediaIds: [],
    publishAt: "2026-08-30T00:00:00.000Z",
    ...overrides
  };
}
describe("public news cards use editorial classifications", () => {
  it.each(["default", "home-news"] as const)(
    "preserves original title and source href but omits transport badge (%s)",
    (presentation) => {
      const item = content({
        template: "facebook-embed",
        canonicalUrl: "https://www.facebook.com/reel/1234567890123456",
        category: "ข่าวประชาสัมพันธ์, Facebook, ข่าวประชาสัมพันธ์",
        title: "ข่าวต้นฉบับ Facebook"
      });
      const tree = <PublicContentCard item={item} presentation={presentation} />;
      const markup = renderToStaticMarkup(tree);
      expect(markup).toContain("ข่าวประชาสัมพันธ์");
      expect(markup).not.toContain(">Facebook<");
      render(tree);
      expect(screen.getAllByText("ข่าวประชาสัมพันธ์", { exact: true })).toHaveLength(1);
      expect(screen.queryByText("Facebook", { exact: true })).not.toBeInTheDocument();
      expect(screen.getByRole("link")).toHaveAttribute("href", "/content/test-news");
      expect(screen.getByText(item.title)).toBeInTheDocument();
    }
  );
  it.each(["", "Facebook"])("shows other news for blank or source-only category", (category) => {
    render(<PublicContentCard item={content({ template: "facebook-embed", category })} />);
    expect(screen.getByText("ข่าวอื่นๆ", { exact: true })).toBeInTheDocument();
    expect(screen.queryByText("Facebook", { exact: true })).not.toBeInTheDocument();
  });
  it("omits only a proven generated thumbnail name from the public image label", () => {
    expect(publicContentImageLabel("Facebook - ข่าวทดสอบ", "ข่าวทดสอบ")).toBe("ข่าวทดสอบ");
    expect(publicContentImageLabel("Facebook - ชื่ออื่น", "ข่าวทดสอบ")).toBe("Facebook - ชื่ออื่น");
  });
  it("retains ordinary content's editorial classification", () => {
    render(<PublicContentCard item={content({ category: "กิจกรรม" })} />);
    expect(screen.getByText("กิจกรรม", { exact: true })).toBeInTheDocument();
  });
});
