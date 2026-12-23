import { useEffect, useId, useRef, useState, type Ref } from "react";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import OpenInNewOutlinedIcon from "@mui/icons-material/OpenInNewOutlined";
import type { ExternalServiceLink, MediaAsset } from "../../../types";
import { getExternalServiceIconMediaId } from "../../../features/cms-external-services";
import { getExternalServiceIconSurfaceStyle } from "../../../utils/externalServiceTheme";
import { normalizeSafeHref } from "../../../utils/safeUrl";
import PublicResponsiveImage from "../../../shared/media/PublicResponsiveImage";
import { resolvePublicImageSource } from "../../../shared/media/publicImageSources";
import { observeNearViewport } from "../../../shared/media/nearViewport";
import { focusVisibleSx, interactiveSurfaceSx } from "../../../design-system/componentStyles";
import { designTokens } from "../../../design-system/tokens";
import ExternalServiceIcon from "../../../design-system/icons/ExternalServiceIcon";
import SemanticStatusChip from "../../../design-system/components/SemanticStatusChip";
import {
  reviewedServiceOrigin,
  serviceReachability,
  type EServiceStatusSnapshot
} from "../../../../shared/eserviceReachability";

const MEDIA_ICON_SURFACE = getExternalServiceIconSurfaceStyle("media");
const LINK_ICON_SURFACE = getExternalServiceIconSurfaceStyle("link");

interface ExternalServicesProps {
  items: ExternalServiceLink[];
  mediaAssets?: MediaAsset[];
  snapshot?: EServiceStatusSnapshot;
  sectionRef?: Ref<HTMLElement>;
}

function getStatusPresentation(href: string, snapshot: EServiceStatusSnapshot | undefined) {
  const status = serviceReachability(href, snapshot, Date.now());
  if (status === "online") return { label: "Online", status: "active" as const };
  if (status === "offline") return { label: "Offline", status: "ended" as const };
  return { label: reviewedServiceOrigin(href) ? "ไม่ทราบ" : "ไม่ระบุ", status: "disabled" as const };
}

// Pure layout, shared by both responsive homepage positions. Status is optional
// so a missing snapshot/old Worker release never prevents ordinary link use.
export function ExternalServicesSection({ items, mediaAssets = [], snapshot, sectionRef }: ExternalServicesProps) {
  const statusIdPrefix = useId();
  if (items.length === 0) return null;

  const mediaById = new Map(mediaAssets.map((asset) => [asset.id, asset]));

  return (
    <Box component="section" ref={sectionRef} sx={{ mt: { xs: 4, md: 5.5 }, containerType: "inline-size" }}>
      <Box
        sx={{
          overflow: "hidden",
          position: "relative",
          borderRadius: `${designTokens.radius.large}px`,
          borderBottom: "3px solid",
          borderColor: "secondary.main",
          mb: 1.5,
          px: { xs: 2, md: 2.75 },
          py: { xs: 1.75, md: 2.25 },
          background:
            "linear-gradient(120deg, var(--rcat-primary-hover) 0%, var(--rcat-primary) 84%, var(--rcat-secondary) 125%)",
          color: "var(--rcat-surface)"
        }}
      >
        <Box
          aria-hidden="true"
          sx={{
            position: "absolute",
            right: -32,
            top: -40,
            width: 144,
            height: 144,
            borderRadius: "50%",
            border: "20px solid",
            borderColor: "var(--rcat-accent-soft)",
            opacity: 0.15,
            pointerEvents: "none"
          }}
        />
        <Stack spacing={0.5} sx={{ position: "relative" }}>
          <Typography component="p" variant="caption" sx={{ color: "var(--rcat-accent-soft)", fontWeight: 800 }}>
            E-Service
          </Typography>
          <Typography
            component="h2"
            sx={{
              fontSize: designTokens.typography.sectionTitle.fontSize,
              fontWeight: 800,
              lineHeight: 1.3,
              color: "inherit"
            }}
          >
            บริการออนไลน์และลิงก์ที่เกี่ยวข้อง
          </Typography>
          <Typography variant="body2" sx={{ color: "inherit", lineHeight: 1.55 }}>
            รวมระบบบริการออนไลน์และลิงก์สำคัญสำหรับนักเรียน นักศึกษา ผู้ปกครอง บุคลากร และผู้สนใจ
          </Typography>
        </Stack>
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr)",
          gap: 1.25,
          "@container (min-width: 610px)": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }
        }}
      >
        {items.map((item, index) => {
          const iconMediaId = getExternalServiceIconMediaId(item.iconKey);
          const iconMediaAsset = iconMediaId ? mediaById.get(iconMediaId) : undefined;
          const iconImage = resolvePublicImageSource(iconMediaAsset, "tiny-thumbnail");
          const hasMediaIcon = Boolean(iconMediaAsset?.type === "image" && iconImage.src);
          const iconSurface = hasMediaIcon ? MEDIA_ICON_SURFACE : LINK_ICON_SURFACE;
          const status = getStatusPresentation(item.href, snapshot);
          const statusId = `${statusIdPrefix}-${index}`;

          return (
            <Card
              key={item.id}
              component="a"
              href={normalizeSafeHref(item.href)}
              target="_blank"
              rel="noreferrer"
              aria-label={`เปิดลิงก์บริการ ${item.title}`}
              aria-describedby={statusId}
              sx={{
                ...interactiveSurfaceSx,
                height: "100%",
                minWidth: 0,
                minHeight: 72,
                position: "relative",
                display: "block",
                textDecoration: "none",
                ...focusVisibleSx,
                "&:hover": { borderColor: "primary.main", ...interactiveSurfaceSx["&:hover"] }
              }}
            >
              <CardContent
                sx={{
                  display: "grid",
                  gridTemplateColumns: "44px minmax(0, 1fr)",
                  gap: 1.25,
                  height: "100%",
                  p: 1.4,
                  "&:last-child": { pb: 1.4 },
                  "@container (max-width: 320px)": {
                    gridTemplateColumns: "36px minmax(0, 1fr)",
                    gap: 0.9,
                    p: 1.1,
                    "&:last-child": { pb: 1.1 }
                  }
                }}
              >
                <Box
                  data-external-service-icon-source={hasMediaIcon ? "media" : "link"}
                  sx={{
                    width: "100%",
                    aspectRatio: "1",
                    border: "1px solid",
                    borderColor: iconSurface.borderColor,
                    borderRadius: `${designTokens.radius.medium}px`,
                    display: "grid",
                    placeItems: "center",
                    color: iconSurface.color,
                    bgcolor: iconSurface.backgroundColor,
                    boxShadow: iconSurface.boxShadow,
                    overflow: "hidden",
                    "& svg": { fontSize: 24 }
                  }}
                >
                  {hasMediaIcon ? (
                    <PublicResponsiveImage
                      source={iconMediaAsset}
                      intent="tiny-thumbnail"
                      alt=""
                      loadMode="near-viewport"
                      intrinsic
                      width={40}
                      height={40}
                      sizes="44px"
                      fallback={
                        <Box
                          sx={{
                            width: "100%",
                            height: "100%",
                            display: "grid",
                            placeItems: "center",
                            color: LINK_ICON_SURFACE.color,
                            bgcolor: LINK_ICON_SURFACE.backgroundColor
                          }}
                        >
                          <ExternalServiceIcon iconKey="link" />
                        </Box>
                      }
                      sx={{ width: "100%", height: "100%" }}
                      imageSx={{ width: "100%", height: "100%", objectFit: "contain" }}
                    />
                  ) : (
                    <ExternalServiceIcon iconKey="link" />
                  )}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Box
                    sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "start", gap: 0.75 }}
                  >
                    <Typography
                      variant="h3"
                      sx={{ fontSize: "1rem", lineHeight: 1.4, overflowWrap: "anywhere", minWidth: 0 }}
                    >
                      {item.title}
                    </Typography>
                    <Box id={statusId} sx={{ justifySelf: "end", flexShrink: 0 }}>
                      <SemanticStatusChip label={status.label} status={status.status} />
                    </Box>
                  </Box>
                  {item.description ? (
                    <Typography
                      variant="body2"
                      sx={{ mt: 0.25, color: "text.secondary", lineHeight: 1.55, pr: 2.5, overflowWrap: "anywhere" }}
                    >
                      {item.description}
                    </Typography>
                  ) : null}
                </Box>
                <OpenInNewOutlinedIcon
                  aria-hidden="true"
                  sx={{ position: "absolute", bottom: 10, right: 10, color: "text.secondary", fontSize: 16 }}
                />
              </CardContent>
            </Card>
          );
        })}
      </Box>
    </Box>
  );
}

export function LiveExternalServicesSection({
  onNearViewport,
  ...props
}: Omit<ExternalServicesProps, "sectionRef"> & { onNearViewport: (visible: true) => void }) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [nearViewport, setNearViewport] = useState(false);

  useEffect(() => {
    if (!sectionRef.current || nearViewport) return undefined;
    return observeNearViewport(
      sectionRef.current,
      () => {
        setNearViewport(true);
        onNearViewport(true);
      },
      "360px 0px"
    );
  }, [nearViewport, props.items.length, onNearViewport]);

  return <ExternalServicesSection {...props} sectionRef={sectionRef} />;
}
