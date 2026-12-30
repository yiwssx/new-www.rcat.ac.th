import { ReactNode } from "react";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import ArticleOutlinedIcon from "@mui/icons-material/ArticleOutlined";
import { MediaAsset, PublicContentCardItem } from "../../types";
import { formatDisplayDate } from "../../utils/dateDisplay";
import PublicResponsiveImage from "../../shared/media/PublicResponsiveImage";
import FlagEmojiText from "../../shared/components/FlagEmojiText";
import { normalizeSafeHref } from "../../utils/safeUrl";
import { contentTypeLabels } from "../../utils/thaiLabels";
import { getPublicAuthorLabel } from "../utils/publicAuthor";
import { publicContentCategoryBadges, publicContentImageLabel } from "../utils/publicContentCategoryBadges";
import { interactiveSurfaceSx } from "../../design-system/componentStyles";
import { resolveCardThumbnail } from "./publicContentCardThumbnail";

interface PublicContentCardProps {
  item: PublicContentCardItem;
  mediaAssets?: MediaAsset[];
  icon?: ReactNode;
  featured?: boolean;
  presentation?: "default" | "home-news";
  thumbnailSource?: MediaAsset | string | null;
  thumbnailAlt?: string;
}

// These badges are labels inside the card link, not interactive controls.
function ContentCardBadge({
  label,
  variant = "default"
}: {
  label: string;
  variant?: "default" | "outlined" | "featured";
}) {
  return (
    <span className={`rcat-content-card-badge rcat-content-card-badge-${variant}`}>
      <span className="rcat-content-card-badge-label">{label}</span>
    </span>
  );
}

export default function PublicContentCard({
  item,
  mediaAssets = [],
  icon = <ArticleOutlinedIcon />,
  featured = false,
  presentation = "default",
  thumbnailSource,
  thumbnailAlt
}: PublicContentCardProps) {
  const thumbnailMedia = thumbnailSource === undefined ? resolveCardThumbnail(item, mediaAssets) : thumbnailSource;
  const thumbnailLabel =
    thumbnailAlt ||
    (typeof thumbnailMedia === "string" ? item.title : publicContentImageLabel(thumbnailMedia?.name, item.title));
  const categories = publicContentCategoryBadges(item);
  const isHomeNews = presentation === "home-news" && !featured;
  const publicAuthor = getPublicAuthorLabel(item.owner);

  return (
    <Card
      component="a"
      href={normalizeSafeHref(`/content/${item.slug}`)}
      className="block h-full"
      data-public-content-card-presentation={presentation}
      sx={{
        ...interactiveSurfaceSx,
        "&:hover": {
          transform: "translateY(-2px)",
          ...interactiveSurfaceSx["&:hover"]
        }
      }}
    >
      <CardContent sx={{ p: featured ? 3 : isHomeNews ? 2.25 : 2.4 }}>
        <div
          className={`rcat-content-card-layout${featured ? " rcat-content-card-layout-featured" : isHomeNews ? " rcat-content-card-layout-home" : ""}`}
        >
          <Box
            className="rcat-image-frame grid place-items-center"
            data-public-content-card-media-slot={featured ? "featured" : "regular"}
            sx={{
              width: featured ? { xs: "100%", md: 180 } : isHomeNews ? 120 : 70,
              minWidth: featured ? { md: 180 } : isHomeNews ? 120 : 70,
              height: featured ? 150 : isHomeNews ? 90 : 70
            }}
          >
            {thumbnailMedia ? (
              <PublicResponsiveImage
                imageClassName="h-full w-full object-cover"
                source={thumbnailMedia}
                intent={featured ? "featured-card" : "content-card"}
                alt={thumbnailLabel}
                sizes={featured ? "(max-width: 899px) calc(100vw - 64px), 180px" : isHomeNews ? "120px" : "70px"}
                loadMode="near-viewport"
                nearViewportMargin="240px 0px"
                fill
                fallback={icon}
                imageSx={{ objectFit: "cover" }}
              />
            ) : (
              icon
            )}
          </Box>
          <div className="min-w-0 flex-1">
            <div className={`rcat-content-card-badges${isHomeNews ? " rcat-content-card-badges-home" : ""}`}>
              <ContentCardBadge label={contentTypeLabels[item.type]} />
              {item.featured && <ContentCardBadge label="แนะนำ" variant="featured" />}
              {categories.slice(0, 2).map((category) => (
                <ContentCardBadge key={category} label={category} variant="outlined" />
              ))}
              {!isHomeNews && !!item.readingMinutes && (
                <ContentCardBadge label={`อ่าน ${item.readingMinutes} นาที`} variant="outlined" />
              )}
            </div>
            <h3
              className={`rcat-content-card-title${featured ? " rcat-content-card-title-featured" : isHomeNews ? " rcat-content-card-title-home" : ""}`}
            >
              <FlagEmojiText text={item.title} />
            </h3>
            <p
              className={`rcat-content-card-summary content-summary mt-2${isHomeNews ? " rcat-content-card-summary-home" : ""}`}
            >
              <FlagEmojiText text={item.summary} />
            </p>
            {!!item.tags?.length && (
              <span className={`rcat-content-card-tags mt-2 block${isHomeNews ? " rcat-content-card-tags-home" : ""}`}>
                {item.tags
                  .slice(0, 4)
                  .map((tag) => `#${tag}`)
                  .join(" ")}
              </span>
            )}
            <div className={`rcat-content-card-meta${isHomeNews ? " rcat-content-card-meta-home" : ""}`}>
              {(publicAuthor || (isHomeNews && !!item.readingMinutes)) && (
                <p className="rcat-content-card-meta-text">
                  {publicAuthor}
                  {isHomeNews && !!item.readingMinutes
                    ? `${publicAuthor ? " · " : ""}อ่าน ${item.readingMinutes} นาที`
                    : ""}
                </p>
              )}
              <p className="rcat-content-card-meta-text">{formatDisplayDate(item.publishAt)}</p>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
