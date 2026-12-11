import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import IconButton from "@mui/material/IconButton";
import FullscreenIcon from "@mui/icons-material/Fullscreen";
import FullscreenExitIcon from "@mui/icons-material/FullscreenExit";
import ZoomInIcon from "@mui/icons-material/ZoomIn";
import ZoomOutIcon from "@mui/icons-material/ZoomOut";
import { organizationTypography } from "../../features/public-organization/typography";

interface Props {
  label: string;
  controlsContext?: string;
  kind: "unit" | "position" | "cards";
  anchorSelector?: string;
  resetKey?: string;
  heading?: ReactNode;
  children: ReactNode;
}

function resetViewport(viewport: HTMLDivElement, anchorSelector?: string) {
  const anchor = anchorSelector ? viewport.querySelector(anchorSelector) : null;
  const bounds = viewport.getBoundingClientRect();
  const target = anchor?.getBoundingClientRect();
  viewport.scrollLeft = target
    ? viewport.scrollLeft + target.left - bounds.left + (target.width - bounds.width) / 2
    : 0;
}

/** Native scrolling stays available to touch, keyboard and assistive technology. */
export default function OrganizationChartViewport({
  label,
  controlsContext = label,
  kind,
  anchorSelector,
  resetKey,
  heading,
  children
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const viewportId = useId();
  const [overflow, setOverflow] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);

  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === panelRef.current);
    const frame = window.requestAnimationFrame(() => setFullscreenAvailable(document.fullscreenEnabled === true));
    document.addEventListener("fullscreenchange", update);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("fullscreenchange", update);
    };
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let initialized = false;
    let hadOverflow = false;
    const measure = () => {
      if (viewport.clientWidth === 0) return;
      const canScroll = viewport.scrollWidth > viewport.clientWidth + 1;
      setOverflow(canScroll);
      if (!initialized || (!hadOverflow && canScroll)) resetViewport(viewport, anchorSelector);
      initialized = true;
      hadOverflow = canScroll;
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild);
    return () => observer.disconnect();
  }, [anchorSelector, resetKey]);

  const pan = (direction: -1 | 1) => {
    const viewport = viewportRef.current;
    if (viewport) viewport.scrollLeft += direction * Math.max(1, Math.round(viewport.clientWidth * 0.75));
  };

  async function toggleFullscreen() {
    const panel = panelRef.current;
    if (!panel) return;
    setFullscreenError(false);
    try {
      if (document.fullscreenElement === panel) await document.exitFullscreen();
      else await panel.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  }

  return (
    <Stack
      ref={panelRef}
      spacing={1}
      sx={{
        width: "100%",
        minWidth: 0,
        maxWidth: "100%",
        "&:fullscreen": { bgcolor: "background.paper", color: "text.primary", p: 2, overflow: "auto" }
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        {heading}
        <Box
          component="details"
          sx={{ position: "relative", ml: "auto", flexShrink: 0, zIndex: 1 }}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !event.currentTarget.open || document.fullscreenElement) return;
            event.stopPropagation();
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }}
        >
          <Box
            component="summary"
            aria-label={`มุมมองผัง: ${controlsContext}`}
            aria-controls={viewportId}
            className="rcat-focus-ring"
            sx={{
              display: "list-item",
              minHeight: 44,
              alignContent: "center",
              px: 1.25,
              border: 1,
              borderColor: "divider",
              borderRadius: 1,
              cursor: "pointer",
              color: "primary.main",
              ...organizationTypography.chartLabel
            }}
          >
            มุมมองผัง
          </Box>
          <Stack
            spacing={1}
            sx={{
              position: "absolute",
              insetInlineEnd: 0,
              top: "calc(100% + 4px)",
              width: "max-content",
              maxWidth: "calc(100vw - 40px)",
              p: 1,
              bgcolor: "background.paper",
              border: 1,
              borderColor: "divider",
              borderRadius: 1,
              boxShadow: 2
            }}
          >
            <Stack
              direction="row"
              spacing={0.5}
              useFlexGap
              sx={{ flexWrap: "wrap" }}
              role="group"
              aria-label="ปรับมุมมองผัง"
            >
              <IconButton
                aria-label="ย่อผัง"
                title="ย่อผัง"
                aria-controls={viewportId}
                aria-disabled={zoom === 75}
                sx={{ width: 44, height: 44 }}
                onClick={() => setZoom(Math.max(75, zoom - 25))}
              >
                <ZoomOutIcon />
              </IconButton>
              <Button
                variant="text"
                aria-label={`คืนขนาดผังเป็น 100% (ขนาดปัจจุบัน ${zoom}%)`}
                aria-controls={viewportId}
                sx={{ ...organizationTypography.chartLabel, minWidth: 56, minHeight: 44 }}
                onClick={() => setZoom(100)}
              >
                {zoom}%
              </Button>
              <IconButton
                aria-label="ขยายผัง"
                title="ขยายผัง"
                aria-controls={viewportId}
                aria-disabled={zoom === 150}
                sx={{ width: 44, height: 44 }}
                onClick={() => setZoom(Math.min(150, zoom + 25))}
              >
                <ZoomInIcon />
              </IconButton>
              {fullscreenAvailable && (
                <IconButton
                  aria-label="เต็มหน้าจอ"
                  title={fullscreen ? "ออกจากเต็มหน้าจอ" : "เต็มหน้าจอ"}
                  aria-pressed={fullscreen}
                  aria-controls={viewportId}
                  sx={{ width: 44, height: 44 }}
                  onClick={() => void toggleFullscreen()}
                >
                  {fullscreen ? <FullscreenExitIcon /> : <FullscreenIcon />}
                </IconButton>
              )}
            </Stack>
            {overflow && (
              <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap" }}>
                <Button
                  size="small"
                  variant="outlined"
                  aria-controls={viewportId}
                  sx={{ ...organizationTypography.chartLabel, minHeight: 44 }}
                  onClick={() => pan(-1)}
                >
                  เลื่อนซ้าย
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  aria-controls={viewportId}
                  sx={{ ...organizationTypography.chartLabel, minHeight: 44 }}
                  onClick={() => {
                    if (viewportRef.current) resetViewport(viewportRef.current, anchorSelector);
                  }}
                >
                  {anchorSelector ? "กลับตำแหน่งหลัก" : "กลับจุดเริ่มต้น"}
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  aria-controls={viewportId}
                  sx={{ ...organizationTypography.chartLabel, minHeight: 44 }}
                  onClick={() => pan(1)}
                >
                  เลื่อนขวา
                </Button>
              </Stack>
            )}
          </Stack>
        </Box>
      </Box>
      {fullscreenError && <Box role="status">เปิดหรือปิดมุมมองเต็มหน้าจอไม่สำเร็จ</Box>}
      {overflow && (
        <Box
          component="p"
          sx={{ ...organizationTypography.chartLabel, fontWeight: 400, m: 0, color: "text.secondary" }}
        >
          <span aria-hidden="true">↔ </span>เลื่อนดูผัง
        </Box>
      )}
      <Box
        ref={viewportRef}
        id={viewportId}
        role="region"
        tabIndex={0}
        className="rcat-focus-ring"
        aria-label={label}
        data-org-chart-viewport={kind}
        data-org-direction={kind === "unit" ? "top-down" : undefined}
        data-org-position-flow={kind === "position" ? "top-down" : undefined}
        sx={{
          width: "100%",
          minWidth: 0,
          maxWidth: "100%",
          overflowX: "auto",
          scrollbarWidth: "thin",
          touchAction: "pan-x pan-y",
          overscrollBehaviorX: "contain",
          outlineOffset: 2,
          pb: 2,
          pt: 1,
          bgcolor: kind === "unit" ? "action.hover" : undefined,
          borderRadius: kind === "unit" ? 1 : undefined
        }}
      >
        <Box data-org-chart-content sx={{ width: "max-content", mx: "auto", zoom: zoom / 100 }}>
          {children}
        </Box>
      </Box>
    </Stack>
  );
}
