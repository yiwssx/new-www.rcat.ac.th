import type { ContentItem } from "../../types";
import { isFacebookEmbedContent } from "../../utils/facebookContent";
import { contentTypeLabels } from "../../utils/thaiLabels";

// A public classification is editorial metadata, not the content transport.
// Keep stored categories and source metadata unchanged; this is presentation only.
export function publicContentCategoryBadges(
  item: Pick<ContentItem, "type" | "category" | "template" | "canonicalUrl">
) {
  const categories = [
    ...new Set(
      String(item.category || "")
        .split(",")
        .map((category) => category.trim())
        .filter(Boolean)
    )
  ];
  const importedNews = item.type === "news" && isFacebookEmbedContent(item);
  const editorial = importedNews ? categories.filter((category) => category.toLowerCase() !== "facebook") : categories;
  if (importedNews && editorial.length === 0) return ["ข่าวอื่นๆ"];
  // The content type is already rendered separately in both public layouts.
  return editorial.filter((category) => category !== contentTypeLabels[item.type]);
}

// Historical thumbnail importers name assets "Facebook - <title>". Avoid
// exposing that generated transport prefix as the public image label.
export function publicContentImageLabel(name: string | undefined, title: string) {
  return name === `Facebook - ${title}`.slice(0, 160) ? title : name || title;
}
