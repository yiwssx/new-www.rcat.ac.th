import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { ReactNode, Ref } from "react";

export function OrganizationDropBand({
  targetRef,
  active,
  over,
  height,
  children,
  ...labels
}: {
  targetRef: Ref<HTMLDivElement>;
  active: boolean;
  over: boolean;
  height: 56 | 58;
  children: ReactNode;
  "aria-label": string;
  "data-organization-position-group-target"?: string;
  "data-organization-assignment-transfer-target"?: string;
}) {
  return (
    <Box sx={{ position: "relative", minHeight: 28 }}>
      <Box
        ref={targetRef}
        {...labels}
        sx={{
          // Expand around the same center; changing list flow during a drag moves the destination.
          position: active ? "absolute" : "relative",
          insetInline: active ? 0 : undefined,
          top: active ? "50%" : undefined,
          transform: active ? "translateY(-50%)" : undefined,
          zIndex: active ? 1 : undefined,
          boxSizing: "border-box",
          minHeight: active ? height : 28,
          display: "grid",
          placeItems: "center",
          border: active ? "2px dashed" : "1px dashed",
          borderColor: over ? "primary.main" : "var(--rcat-color-border-strong)",
          bgcolor: over ? "action.selected" : active ? "background.paper" : "transparent",
          borderRadius: 1,
          px: 0.75,
          py: 0.25
        }}
      >
        <Typography variant="body2" color={over ? "primary.main" : "text.secondary"} sx={{ textAlign: "center" }}>
          {children}
        </Typography>
      </Box>
    </Box>
  );
}
