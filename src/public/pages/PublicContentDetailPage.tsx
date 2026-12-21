import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Grid from "@mui/material/Grid";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import ArticleOutlinedIcon from "@mui/icons-material/ArticleOutlined";
import InsertDriveFileOutlinedIcon from "@mui/icons-material/InsertDriveFileOutlined";
import OndemandVideoOutlinedIcon from "@mui/icons-material/OndemandVideoOutlined";
import FacebookPostEmbed from "../../components/embeds/FacebookPostEmbed";
import ContentBlocksRenderer from "../../shared/components/ContentBlocksRenderer";
import EmptyState from "../../shared/components/EmptyState";
import FlagEmojiText from "../../shared/components/FlagEmojiText";
import PublicDeferredEmbed from "../../shared/media/PublicDeferredEmbed";
import PublicResponsiveImage from "../../shared/media/PublicResponsiveImage";
import PublicPdfViewer from "../../shared/media/PublicPdfViewer";
import { isPdfMediaAsset } from "../../shared/media/pdfMedia";
import { resolvePublicImageSource } from "../../shared/media/publicImageSources";
import { recordContentView } from "../../features/site-view";
import PublicContentCard from "../components/PublicContentCard";
import PublicSiteShell from "../components/PublicSiteShell";
import PublicLoadingState from "../components/PublicLoadingState";
import { usePublicContentDetail } from "../hooks/usePublicContentDetail";
import { PUBLIC_CONTENT_VIEW_STORAGE_PREFIX, readPublicCookieConsent } from "../cookies/publicCookieConsent";
import { usePublicCookieConsent } from "../cookies/usePublicCookieConsent";
import { MediaContentBlock, parseContentBodyToBlocks } from "../../utils/contentBlocks";
import { normalizeFacebookPostUrl } from "../../utils/facebookEmbed";
import { normalizeSafeHref, normalizeSafeResourceUrl } from "../../utils/safeUrl";
import { CONTENT_TEMPLATE_LABELS, resolveContentTemplate } from "../../utils/contentTemplate";
import { contentTypeLabels } from "../../utils/thaiLabels";
import { getPublicAuthorLabel } from "../utils/publicAuthor";
import { ContentItem, MediaAsset } from "../../types";
import { focusVisibleSx } from "../../design-system/componentStyles";
import { formatDisplayDate } from "../../utils/dateDisplay";

interface PublicContentDetailPageProps {
  slug?: string;
}

const viewCountDebounceTtlMs = 6 * 60 * 60 * 1000;

// Four confirmed Meta embed failures. Use stable CMS IDs so existing redirects and slugs remain independent.
// Confirmed photo imports and the Reel verified to play on the college website.
// This affects the article only; featuredMediaId still serves thumbnails.
const facebookImportsWithoutArticleCover = new Set([
  "facebook-post-100063746585360-pfbid02lvexqo9i5fp93xsdum6cozxeub5irwm8vwxrfbwqcmv4qukdbcavu23hrpgkekwrl",
  "facebook-post-100063746585360-pfbid0zsn25nu6chugmdxavoodkgbmftejb4ktjsqnx9uyazotwinh4qnz3dhlizkn1uwvl",
  "facebook-post-100063746585360-pfbid0frmwgxjshrxdeicsjosv7eueybx9jeedhnvzbw4pdyuakusgslgwlswebstgfranl",
  "facebook-post-100063746585360-pfbid02byn1mn2tpyuu1zablbpiqwwgxmwc9apkmxkepgtwvbxatgyszpfb9cvstt5ywepel",
  "facebook-post-100063746585360-pfbid021k9gud1grgjwkyc2grpua3cdbpn8no6jlk3hu8hmtmtbmcunuj16obadexdq6huzl",
  "facebook-post-100063746585360-pfbid02c4d8ueo2urmaexmomp59u4mu6cad6fbkkuha4fgcgtwz69voep89bh3jjnxguh42l",
  "facebook-post-100063746585360-pfbid02wpelcu6ubnkknkrttfv1q9yxj1pfpjvzuxapzjlen88cyihchpgmva4nztedg3sll",
  "facebook-post-100063746585360-pfbid02hlqnpccgjrd85elegcryr4dgih5tsida4f2pfkfnwuafrc4owmsxaidwcscyen7ql",
  "facebook-post-100063746585360-pfbid02i9ouzljmwuxump1k8fsxs5twzgn31oe7acnhgufbbs7htpvf7vrkvn7s6xg6tpgfl",
  "facebook-post-100063746585360-pfbid02dndhzjaftw1qowzxreawtyw2n3g1c9b7jhiouqhhymhirgfifo3lkdvlivnqqx5nl",
  "facebook-post-100063746585360-pfbid0jeyd1efgqv3kpgfrtsgxbbh6yzmqouucmyesruahayt6kpkubfqjaa2uvafe7j9al",
  "facebook-post-100063746585360-pfbid02mnmo35sfqlmu9i9isbshdmlb5peajemwqpdvwsmcmmvc3swgexgevdxehik7ucazl",
  "facebook-post-100063746585360-pfbid0dwasejhtpmznhcuuxbrgvmtghzivhkhg7fqslhduqowlotbzmewrxdjsbgggtmdal"
]);

const facebookImportsWithoutEmbed = new Set([
  "facebook-post-100063746585360-pfbid02egrtnplthfvkkjmgndkqlfcnjh6fpoygqyzcg3u3jjtmcw5ljzn72tmsauo1cylyl",
  "facebook-post-100063746585360-pfbid0qmsweymvlhh5w5bhxues975dvsjcx82rssx1sbkhwuzircvbz7gy1ygyptfjzkuol",
  "facebook-post-100063746585360-pfbid0vcntze1m43rw7j2xgyb9y9v4b48y29kjk6akvslg8i5y4f3jncujjfkmvou2kydrl",
  "facebook-post-100063746585360-pfbid02wpelcu6ubnkknkrttfv1q9yxj1pfpjvzuxapzjlen88cyihchpgmva4nztedg3sll"
]);

function normalizeTags(tags: string[] | undefined) {
  // Imported content can repeat identical tags. Preserve the original filter value and order.
  return Array.isArray(tags) ? [...new Set(tags.filter(Boolean))] : [];
}

function normalizeCategoryList(category: string | undefined) {
  return String(category || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function getReturnPath(type: string) {
  if (type === "announcement") {
    return "/announcements";
  }

  if (type === "program") {
    return "/departments";
  }

  if (type === "blog") {
    return "/blog";
  }

  return "/news";
}

function getFilterHref(type: string, key: "tag" | "category", value: string) {
  return `${getReturnPath(type)}?${key}=${encodeURIComponent(value)}`;
}

function getViewCountStorageKey(item: { id?: string; slug?: string }) {
  const lookupKey = item.id || item.slug || "";
  return lookupKey ? `${PUBLIC_CONTENT_VIEW_STORAGE_PREFIX}${lookupKey}` : "";
}

function shouldRecordContentView(storageKey: string) {
  if (!storageKey || typeof window === "undefined") {
    return false;
  }

  try {
    const savedAt = Number(window.localStorage.getItem(storageKey) || 0);
    return !savedAt || savedAt + viewCountDebounceTtlMs <= Date.now();
  } catch {
    return false;
  }
}

function markContentViewRecorded(storageKey: string) {
  if (!storageKey || typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(storageKey, String(Date.now()));
  } catch {
    // Ignore storage failures; view counting must not affect article rendering.
  }
}

function formatViewCount(value: number | undefined) {
  return Math.max(0, Number(value) || 0).toLocaleString("th-TH");
}

function getSafeMediaHref(asset: { driveUrl?: string; previewUrl?: string; embedUrl?: string }) {
  const candidates = [asset.driveUrl, asset.previewUrl, asset.embedUrl];

  for (const candidate of candidates) {
    const safeHref = normalizeSafeHref(candidate || "");

    if (safeHref !== "#") {
      return safeHref;
    }
  }

  return "#";
}

function ContentDetailMetadata({
  item,
  tagList,
  displayedViewCount
}: {
  item: ContentItem;
  tagList: string[];
  displayedViewCount: number;
}) {
  const publicAuthor = getPublicAuthorLabel(item.owner);

  return (
    <Stack spacing={1}>
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{
          flexWrap: "wrap"
        }}
      >
        <Chip label={contentTypeLabels[item.type]} color="primary" />
        <Chip label={formatDisplayDate(item.publishAt)} variant="outlined" />
        {publicAuthor && <Chip label={`ผู้เผยแพร่: ${publicAuthor}`} variant="outlined" />}
        <Chip label={`ผู้เข้าดู ${formatViewCount(displayedViewCount)} ครั้ง`} variant="outlined" />
      </Stack>
      {!!tagList.length && (
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{
            flexWrap: "wrap"
          }}
        >
          {tagList.map((tag) => (
            <Chip
              key={tag}
              component="a"
              clickable
              href={normalizeSafeHref(getFilterHref(item.type, "tag", tag))}
              label={`#${tag}`}
              variant="outlined"
              sx={focusVisibleSx}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function AttachedMediaSection({ attachedMedia, title = "สื่อแนบ" }: { attachedMedia: MediaAsset[]; title?: string }) {
  if (!attachedMedia.length) {
    return null;
  }

  const pdfMedia = attachedMedia.filter((asset) => isPdfMediaAsset(asset));
  const linkedMedia = attachedMedia.filter((asset) => !isPdfMediaAsset(asset));

  return (
    <Box className="rcat-card-muted" sx={{ p: { xs: 2, md: 2.5 } }}>
      <Typography variant="h3">{title}</Typography>
      <Divider sx={{ my: 1.5 }} />

      {!!pdfMedia.length && (
        <Stack spacing={2}>
          {pdfMedia.map((asset) => (
            <PublicPdfViewer key={asset.id} asset={asset} />
          ))}
        </Stack>
      )}

      {!!linkedMedia.length && (
        <Grid container spacing={1.2} sx={{ mt: pdfMedia.length ? 1.5 : 0 }}>
          {linkedMedia.map((asset) => (
            <Grid size={{ xs: 12, sm: 6 }} key={asset.id}>
              <Button
                component="a"
                href={getSafeMediaHref(asset)}
                target="_blank"
                rel="noreferrer"
                variant="outlined"
                fullWidth
                startIcon={asset.type === "video" ? <OndemandVideoOutlinedIcon /> : <InsertDriveFileOutlinedIcon />}
                sx={{ justifyContent: "flex-start", ...focusVisibleSx }}
              >
                {asset.name}
              </Button>
            </Grid>
          ))}
        </Grid>
      )}
    </Box>
  );
}

function FeaturedContentMedia({
  featuredMedia,
  embedUrl,
  layout
}: {
  featuredMedia: MediaAsset | undefined;
  embedUrl: string;
  layout: "feature" | "update";
}) {
  const imageUrl = resolvePublicImageSource(featuredMedia, "content-featured").src;

  if (featuredMedia?.type === "image" && imageUrl) {
    return (
      <PublicResponsiveImage
        className="rcat-image-frame"
        source={featuredMedia}
        intent="content-featured"
        alt={featuredMedia.name}
        loadMode={layout === "feature" ? "critical" : "near-viewport"}
        nearViewportMargin="360px 0px"
        sizes="(max-width: 600px) 100vw, (max-width: 1200px) 85vw, 960px"
        reservedMinHeight={{ xs: 220, md: layout === "feature" ? 420 : 300 }}
        imageSx={{ objectFit: "contain" }}
        sx={{
          borderRadius: 2,
          bgcolor: "background.default"
        }}
      />
    );
  }

  if (featuredMedia?.type === "video" && embedUrl) {
    return (
      <PublicDeferredEmbed
        title={featuredMedia.name}
        src={embedUrl}
        loadMode={layout === "feature" ? "eager" : "near-viewport"}
        nearViewportMargin="480px 0px"
        sx={{
          width: "100%",
          height: layout === "feature" ? { xs: 240, md: 500 } : { xs: 230, md: 340 },
          borderRadius: 2
        }}
        allow="autoplay"
      />
    );
  }

  return null;
}

export default function PublicContentDetailPage({ slug }: PublicContentDetailPageProps) {
  const contentDetailQuery = usePublicContentDetail({ slug });
  const { consent } = usePublicCookieConsent();
  const analyticsAllowed = consent?.analytics === true;
  const [recordedViewCountState, setRecordedViewCountState] = useState<{
    count: number | null;
    storageKey: string;
  }>({
    count: null,
    storageKey: ""
  });

  const item = contentDetailQuery.data;
  const mediaAssets = contentDetailQuery.media ?? [];
  const relatedItems = contentDetailQuery.relatedItems ?? [];
  const contentTemplate = item ? resolveContentTemplate(item) : "standard";
  const rendersArticleBody = item?.status === "published" && contentTemplate !== "facebook-embed";
  const rendersFeaturedMedia =
    rendersArticleBody &&
    (contentTemplate === "feature" || contentTemplate === "update" || item.type === "announcement");
  // Facebook embeds use the summary and canonical post, not the stored article body or attachments.
  // Keep the hook unconditional so a client-side transition between templates remains safe.
  const contentBlocks = useMemo(
    () => (rendersArticleBody ? parseContentBodyToBlocks(item?.body) : []),
    [rendersArticleBody, item?.body]
  );
  const featuredMedia = rendersFeaturedMedia
    ? mediaAssets.find((asset) => asset.id === item?.featuredMediaId)
    : undefined;
  const featuredMediaImageUrl =
    contentTemplate === "standard" && featuredMedia?.type === "image"
      ? resolvePublicImageSource(featuredMedia, "content-featured").src
      : "";
  const featuredMediaEmbedUrl = featuredMedia?.type === "video" ? normalizeSafeResourceUrl(featuredMedia.embedUrl) : "";
  const embeddedPdfMediaIds = useMemo(
    () =>
      new Set(
        contentBlocks
          .filter((block): block is MediaContentBlock => block.type === "pdf")
          .map((block) => block.mediaId)
          .filter(Boolean)
      ),
    [contentBlocks]
  );
  const attachedMedia = rendersArticleBody
    ? mediaAssets.filter((asset) => item?.mediaIds?.includes(asset.id) && !embeddedPdfMediaIds.has(asset.id))
    : [];
  const isInitialContentLoading = !item && (contentDetailQuery.isLoading || contentDetailQuery.isFetching);

  useEffect(() => {
    // Aggregate content counting also uses optional browser storage. Never dispatch without explicit consent.
    if (!item || item.status !== "published" || !analyticsAllowed || readPublicCookieConsent()?.analytics !== true) {
      return;
    }

    const storageKey = getViewCountStorageKey(item);

    if (!shouldRecordContentView(storageKey)) {
      return;
    }

    void recordContentView({ id: item.id, slug: item.slug })
      .then((response) => {
        // Consent may have been withdrawn while the request was in flight; do not recreate its storage.
        if (readPublicCookieConsent()?.analytics !== true) return;
        markContentViewRecorded(storageKey);
        setRecordedViewCountState({
          count: response.viewCount,
          storageKey
        });
      })
      .catch(() => {
        // Public content should render even when view tracking is unavailable.
      });
  }, [analyticsAllowed, item]);

  if (isInitialContentLoading) {
    return (
      <PublicSiteShell hidePageHeader seoTitle="" seoDescription="" canonicalPath={`/content/${slug || ""}`}>
        <PublicLoadingState variant="content-detail" />
      </PublicSiteShell>
    );
  }

  if (!item || item.status !== "published") {
    return (
      <PublicSiteShell title="ไม่พบเนื้อหา" description="ไม่พบข้อมูลที่ต้องการ หรือข้อมูลนี้ยังไม่เปิดให้เข้าชม">
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Typography
              sx={{
                color: "text.secondary"
              }}
            >
              เนื้อหาอาจยังไม่เผยแพร่ ถูกย้าย หรือไม่พร้อมให้แสดงต่อสาธารณะ
            </Typography>
            <Button href="/news" sx={{ mt: 2 }} startIcon={<ArrowBackOutlinedIcon />}>
              กลับไปหน้าข่าว
            </Button>
          </CardContent>
        </Card>
      </PublicSiteShell>
    );
  }

  const viewCountStorageKey = getViewCountStorageKey(item);
  const recordedViewCount =
    recordedViewCountState.storageKey === viewCountStorageKey ? recordedViewCountState.count : null;
  const displayedViewCount = recordedViewCount ?? item.viewCount ?? 0;
  const tagList = normalizeTags(item.tags);
  const categoryList = normalizeCategoryList(item.category);

  if (contentTemplate === "facebook-embed") {
    const cover = mediaAssets.find((asset) => asset.id === item.featuredMediaId && asset.type === "image");
    const hideArticleCover =
      item.type === "news" && item.owner === "facebook-import" && facebookImportsWithoutArticleCover.has(item.id);
    const hasCover = Boolean(!hideArticleCover && cover && resolvePublicImageSource(cover, "content-featured").src);
    const summary = item.summary || item.seoDescription;
    const renderSourceOnly =
      item.type === "news" && item.owner === "facebook-import" && facebookImportsWithoutEmbed.has(item.id);
    const sourceUrl = renderSourceOnly ? normalizeFacebookPostUrl(item.canonicalUrl || "") : "";
    const sourceHref = sourceUrl ? normalizeSafeHref(sourceUrl) : "#";

    return (
      <PublicSiteShell
        hidePageHeader
        title={item.title}
        description={item.summary}
        seoTitle={item.seoTitle || item.title}
        seoDescription={item.seoDescription || item.summary}
        canonicalUrl={item.canonicalUrl}
        canonicalPath={`/content/${item.slug || slug || ""}`}
      >
        <Box className="rcat-content-detail-shell">
          <Card component="article" className="rcat-card" data-content-template={contentTemplate}>
            <CardContent sx={{ p: { xs: 2.5, md: 3.5 } }}>
              <Stack spacing={2.5}>
                <ContentDetailMetadata item={item} tagList={tagList} displayedViewCount={displayedViewCount} />
                <Box>
                  <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    sx={{
                      flexWrap: "wrap",
                      mb: 1.5
                    }}
                  >
                    <Chip label="Facebook" color="primary" variant="outlined" />
                    {categoryList.map((category) => (
                      <Chip key={category} label={category} variant="outlined" />
                    ))}
                  </Stack>
                  <Typography variant="h2" sx={{ fontSize: { xs: "1.55rem", md: "2rem" } }}>
                    <FlagEmojiText text={item.seoTitle || item.title} />
                  </Typography>
                  {summary && (
                    <Typography
                      sx={{
                        color: "text.secondary",
                        mt: 1.5,
                        fontSize: "1.05rem"
                      }}
                    >
                      <FlagEmojiText text={summary} />
                    </Typography>
                  )}
                </Box>
                {hasCover && cover && (
                  <PublicResponsiveImage
                    source={cover}
                    intent="content-featured"
                    alt={cover.name || `ภาพปก: ${item.title}`}
                    loadMode="near-viewport"
                    aspectRatio={renderSourceOnly ? undefined : 16 / 9}
                    fill={!renderSourceOnly}
                    sizes="(max-width: 600px) 100vw, 560px"
                    imageSx={{ objectFit: "contain" }}
                    sx={{ alignSelf: "center", maxWidth: 560, borderRadius: 2, bgcolor: "background.default" }}
                  />
                )}
                {renderSourceOnly ? (
                  sourceHref !== "#" && (
                    <Button
                      component="a"
                      href={sourceHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      variant="outlined"
                      sx={{ alignSelf: "center", ...focusVisibleSx }}
                    >
                      เปิดโพสต์ต้นทางบน Facebook
                    </Button>
                  )
                ) : (
                  <>
                    <Divider />
                    <FacebookPostEmbed postUrl={item.canonicalUrl || ""} title={`โพสต์ Facebook: ${item.title}`} />
                  </>
                )}
              </Stack>
            </CardContent>
          </Card>

          <Box sx={{ mt: 2.5 }}>
            <Button
              href={getReturnPath(item.type)}
              startIcon={<ArrowBackOutlinedIcon />}
              sx={{ width: { xs: "100%", sm: "auto" }, ...focusVisibleSx }}
            >
              กลับไปหน้ารายการ
            </Button>
          </Box>

          {relatedItems.length > 0 && (
            <Box sx={{ mt: 4 }}>
              <Typography variant="h2" sx={{ fontSize: "1.65rem", mb: 2 }}>
                เนื้อหาที่เกี่ยวข้อง
              </Typography>
              <Grid container spacing={2.5}>
                {relatedItems.map((relatedItem) => (
                  <Grid size={{ xs: 12, md: 4 }} key={relatedItem.id}>
                    <PublicContentCard item={relatedItem} mediaAssets={mediaAssets} />
                  </Grid>
                ))}
              </Grid>
            </Box>
          )}
        </Box>
      </PublicSiteShell>
    );
  }

  if (contentTemplate === "feature") {
    return (
      <PublicSiteShell
        hidePageHeader
        title={item.title}
        description={item.summary}
        seoTitle={item.seoTitle || item.title}
        seoDescription={item.seoDescription || item.summary}
        canonicalUrl={item.canonicalUrl}
        canonicalPath={`/content/${item.slug || slug || ""}`}
      >
        <Box className="rcat-content-detail-shell">
          <Card component="article" className="rcat-card" data-content-template={contentTemplate}>
            <CardContent sx={{ p: { xs: 2.5, md: 4.5 } }}>
              <Stack spacing={2.75}>
                <Box>
                  <Typography variant="h1" sx={{ fontSize: { xs: "2.15rem", md: "3.8rem" }, lineHeight: 1.08 }}>
                    <FlagEmojiText text={item.title} />
                  </Typography>
                  {item.summary && (
                    <Typography
                      sx={{
                        color: "text.secondary",
                        mt: 1.75,
                        fontSize: { xs: "1.05rem", md: "1.3rem" },
                        maxWidth: 900
                      }}
                    >
                      <FlagEmojiText text={item.summary} />
                    </Typography>
                  )}
                </Box>

                <FeaturedContentMedia featuredMedia={featuredMedia} embedUrl={featuredMediaEmbedUrl} layout="feature" />

                <ContentDetailMetadata item={item} tagList={tagList} displayedViewCount={displayedViewCount} />
                <Divider />

                {contentBlocks.length ? (
                  <ContentBlocksRenderer blocks={contentBlocks} mediaAssets={mediaAssets} />
                ) : (
                  <EmptyState title="ยังไม่มีเนื้อหาที่เผยแพร่" icon={<ArticleOutlinedIcon />} />
                )}

                <AttachedMediaSection attachedMedia={attachedMedia} />
              </Stack>
            </CardContent>
          </Card>

          <Box sx={{ mt: 2.5 }}>
            <Button
              href={getReturnPath(item.type)}
              startIcon={<ArrowBackOutlinedIcon />}
              sx={{ width: { xs: "100%", sm: "auto" }, ...focusVisibleSx }}
            >
              กลับไปหน้ารายการ
            </Button>
          </Box>

          {relatedItems.length > 0 && (
            <Box sx={{ mt: 4 }}>
              <Typography variant="h2" sx={{ fontSize: "1.65rem", mb: 2 }}>
                เนื้อหาที่เกี่ยวข้อง
              </Typography>
              <Grid container spacing={2.5}>
                {relatedItems.map((relatedItem) => (
                  <Grid size={{ xs: 12, md: 4 }} key={relatedItem.id}>
                    <PublicContentCard item={relatedItem} mediaAssets={mediaAssets} />
                  </Grid>
                ))}
              </Grid>
            </Box>
          )}
        </Box>
      </PublicSiteShell>
    );
  }

  if (contentTemplate === "update") {
    return (
      <PublicSiteShell
        hidePageHeader
        title={item.title}
        description={item.summary}
        seoTitle={item.seoTitle || item.title}
        seoDescription={item.seoDescription || item.summary}
        canonicalUrl={item.canonicalUrl}
        canonicalPath={`/content/${item.slug || slug || ""}`}
      >
        <Box className="rcat-content-detail-shell" sx={{ maxWidth: 820, mx: "auto" }}>
          <Card component="article" className="rcat-card" data-content-template={contentTemplate}>
            <CardContent sx={{ p: { xs: 2.5, md: 4 } }}>
              <Stack spacing={2.4}>
                <Chip
                  label={CONTENT_TEMPLATE_LABELS.update}
                  color="secondary"
                  sx={{ alignSelf: "flex-start", fontWeight: 800 }}
                />
                <ContentDetailMetadata item={item} tagList={tagList} displayedViewCount={displayedViewCount} />

                <Box>
                  <Typography variant="h1" sx={{ fontSize: { xs: "2rem", md: "3rem" }, lineHeight: 1.12 }}>
                    <FlagEmojiText text={item.title} />
                  </Typography>
                  {item.summary && (
                    <Typography
                      sx={{
                        color: "text.secondary",
                        mt: 1.5,
                        fontSize: { xs: "1rem", md: "1.12rem" }
                      }}
                    >
                      <FlagEmojiText text={item.summary} />
                    </Typography>
                  )}
                </Box>

                <Divider />
                {contentBlocks.length ? (
                  <ContentBlocksRenderer blocks={contentBlocks} mediaAssets={mediaAssets} />
                ) : (
                  <EmptyState title="ยังไม่มีเนื้อหาที่เผยแพร่" icon={<ArticleOutlinedIcon />} />
                )}

                <FeaturedContentMedia featuredMedia={featuredMedia} embedUrl={featuredMediaEmbedUrl} layout="update" />
                <AttachedMediaSection attachedMedia={attachedMedia} />
              </Stack>
            </CardContent>
          </Card>

          <Box sx={{ mt: 2.5 }}>
            <Button
              href={getReturnPath(item.type)}
              startIcon={<ArrowBackOutlinedIcon />}
              sx={{ width: { xs: "100%", sm: "auto" }, ...focusVisibleSx }}
            >
              กลับไปหน้ารายการ
            </Button>
          </Box>

          {relatedItems.length > 0 && (
            <Box sx={{ mt: 4 }}>
              <Typography variant="h2" sx={{ fontSize: "1.65rem", mb: 2 }}>
                เนื้อหาที่เกี่ยวข้อง
              </Typography>
              <Grid container spacing={2.5}>
                {relatedItems.map((relatedItem) => (
                  <Grid size={{ xs: 12, md: 4 }} key={relatedItem.id}>
                    <PublicContentCard item={relatedItem} mediaAssets={mediaAssets} />
                  </Grid>
                ))}
              </Grid>
            </Box>
          )}
        </Box>
      </PublicSiteShell>
    );
  }

  if (item.type === "announcement") {
    return (
      <PublicSiteShell
        title={item.title}
        description={item.summary}
        seoTitle={item.seoTitle || item.title}
        seoDescription={item.seoDescription || item.summary}
        canonicalUrl={item.canonicalUrl}
        canonicalPath={`/content/${item.slug || slug || ""}`}
      >
        <Box className="rcat-content-detail-shell max-w-[960px]">
          <Button href={normalizeSafeHref("/announcements")} startIcon={<ArrowBackOutlinedIcon />} sx={{ mb: 2 }}>
            กลับไปหน้าประกาศ
          </Button>
          <Card component="article" className="rcat-card" data-content-template={contentTemplate}>
            <CardContent sx={{ p: { xs: 2.5, md: 4 } }}>
              <Stack spacing={2.4}>
                <ContentDetailMetadata item={item} tagList={tagList} displayedViewCount={displayedViewCount} />

                <Box>
                  <Typography variant="h1" sx={{ fontSize: { xs: "2rem", md: "3.2rem" }, lineHeight: 1.12 }}>
                    <FlagEmojiText text={item.seoTitle || item.title} />
                  </Typography>
                  {(item.seoDescription || item.summary) && (
                    <Typography
                      sx={{
                        color: "text.secondary",
                        mt: 1.5,
                        fontSize: { xs: "1rem", md: "1.12rem" }
                      }}
                    >
                      <FlagEmojiText text={item.seoDescription || item.summary} />
                    </Typography>
                  )}
                </Box>

                {featuredMedia?.type === "image" && featuredMediaImageUrl && (
                  <PublicResponsiveImage
                    className="rcat-image-frame"
                    source={featuredMedia}
                    intent="content-featured"
                    alt={featuredMedia.name}
                    loadMode="critical"
                    sizes="(max-width: 600px) 100vw, (max-width: 1200px) 85vw, 960px"
                    reservedMinHeight={{ xs: 220, md: 400 }}
                    imageSx={{ objectFit: "contain" }}
                    sx={{
                      borderRadius: 2,
                      bgcolor: "background.default"
                    }}
                  />
                )}
                {featuredMedia?.type === "video" && featuredMediaEmbedUrl && (
                  <PublicDeferredEmbed
                    title={featuredMedia.name}
                    src={featuredMediaEmbedUrl}
                    loadMode="eager"
                    sx={{ width: "100%", height: { xs: 240, md: 430 }, borderRadius: 2 }}
                    allow="autoplay"
                  />
                )}

                <Divider />

                {contentBlocks.length ? (
                  <ContentBlocksRenderer blocks={contentBlocks} mediaAssets={mediaAssets} />
                ) : (
                  <EmptyState title="ยังไม่มีรายละเอียดประกาศที่เผยแพร่" icon={<ArticleOutlinedIcon />} />
                )}

                <AttachedMediaSection attachedMedia={attachedMedia} title="เอกสารแนบ" />
              </Stack>
            </CardContent>
          </Card>

          <Button href={normalizeSafeHref("/announcements")} startIcon={<ArrowBackOutlinedIcon />} sx={{ mt: 2.5 }}>
            กลับไปหน้าประกาศ
          </Button>

          {relatedItems.length > 0 && (
            <Box sx={{ mt: 4 }}>
              <Typography variant="h2" sx={{ fontSize: "1.65rem", mb: 2 }}>
                ประกาศที่เกี่ยวข้อง
              </Typography>
              <Grid container spacing={2.5}>
                {relatedItems.map((relatedItem) => (
                  <Grid size={{ xs: 12, md: 4 }} key={relatedItem.id}>
                    <PublicContentCard item={relatedItem} mediaAssets={mediaAssets} />
                  </Grid>
                ))}
              </Grid>
            </Box>
          )}
        </Box>
      </PublicSiteShell>
    );
  }

  return (
    <PublicSiteShell
      title={item.title}
      description={item.summary}
      seoTitle={item.seoTitle || item.title}
      seoDescription={item.seoDescription || item.summary}
      canonicalUrl={item.canonicalUrl}
      canonicalPath={`/content/${item.slug || slug || ""}`}
    >
      <Box className="rcat-content-detail-shell">
        <Card component="article" className="rcat-card" data-content-template={contentTemplate}>
          <CardContent sx={{ p: { xs: 2.5, md: 3.5 } }}>
            <Stack spacing={2.5}>
              <ContentDetailMetadata item={item} tagList={tagList} displayedViewCount={displayedViewCount} />
              <Box>
                <Typography variant="h2" sx={{ fontSize: { xs: "1.55rem", md: "2rem" } }}>
                  {item.seoTitle || item.title}
                </Typography>
                <Typography
                  sx={{
                    color: "text.secondary",
                    mt: 1.5,
                    fontSize: "1.05rem"
                  }}
                >
                  {item.seoDescription || item.summary}
                </Typography>
              </Box>
              <Divider />
              <Stack spacing={2}>
                {contentBlocks.length ? (
                  <ContentBlocksRenderer blocks={contentBlocks} mediaAssets={mediaAssets} />
                ) : (
                  <EmptyState title="ยังไม่มีเนื้อหาที่เผยแพร่" icon={<ArticleOutlinedIcon />} />
                )}
              </Stack>
              <AttachedMediaSection attachedMedia={attachedMedia} />
            </Stack>
          </CardContent>
        </Card>

        <Box sx={{ mt: 2.5 }}>
          <Button
            href={getReturnPath(item.type)}
            startIcon={<ArrowBackOutlinedIcon />}
            sx={{ width: { xs: "100%", sm: "auto" }, ...focusVisibleSx }}
          >
            กลับไปหน้ารายการ
          </Button>
        </Box>

        {relatedItems.length > 0 && (
          <Box sx={{ mt: 4 }}>
            <Typography variant="h2" sx={{ fontSize: "1.65rem", mb: 2 }}>
              เนื้อหาที่เกี่ยวข้อง
            </Typography>
            <Grid container spacing={2.5}>
              {relatedItems.map((relatedItem) => (
                <Grid size={{ xs: 12, md: 4 }} key={relatedItem.id}>
                  <PublicContentCard item={relatedItem} mediaAssets={mediaAssets} />
                </Grid>
              ))}
            </Grid>
          </Box>
        )}
      </Box>
    </PublicSiteShell>
  );
}
