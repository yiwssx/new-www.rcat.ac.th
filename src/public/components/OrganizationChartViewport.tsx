import { useEffect, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";

interface Props {
  label: string;
  kind: "unit" | "position" | "cards";
  anchorSelector?: string;
  resetKey?: string;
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
export default function OrganizationChartViewport({ label, kind, anchorSelector, resetKey, children }: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let initialized = false;
    const measure = () => {
      if (viewport.clientWidth === 0) return;
      setOverflow(viewport.scrollWidth > viewport.clientWidth + 1);
      if (!initialized) {
        resetViewport(viewport, anchorSelector);
        initialized = true;
      }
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

  return (
    <Stack spacing={1} sx={{ width: "100%", minWidth: 0, maxWidth: "100%" }}>
      {overflow && (
        <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap" }}>
          <Button size="small" variant="outlined" sx={{ minHeight: 44 }} onClick={() => pan(-1)}>
            เลื่อนซ้าย
          </Button>
          <Button
            size="small"
            variant="outlined"
            sx={{ minHeight: 44 }}
            onClick={() => {
              if (viewportRef.current) resetViewport(viewportRef.current, anchorSelector);
            }}
          >
            {anchorSelector ? "กลับตำแหน่งหลัก" : "กลับจุดเริ่มต้น"}
          </Button>
          <Button size="small" variant="outlined" sx={{ minHeight: 44 }} onClick={() => pan(1)}>
            เลื่อนขวา
          </Button>
        </Stack>
      )}
      <Box
        ref={viewportRef}
        role="region"
        tabIndex={0}
        className="rcat-focus-ring"
        aria-label={label}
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
          pt: 1
        }}
      >
        {children}
      </Box>
    </Stack>
  );
}
