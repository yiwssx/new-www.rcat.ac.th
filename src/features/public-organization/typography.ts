export const organizationTextFlow = {
  wordBreak: "normal",
  overflowWrap: "break-word"
} as const;

export const organizationTypography = {
  name: { ...organizationTextFlow, fontSize: "0.875rem", fontWeight: 600, lineHeight: 1.45 },
  position: { ...organizationTextFlow, fontSize: "0.8125rem", fontWeight: 500, lineHeight: 1.45 },
  secondary: { ...organizationTextFlow, fontSize: "0.75rem", fontWeight: 400, lineHeight: 1.45 },
  chartLabel: { ...organizationTextFlow, fontSize: "0.8125rem", fontWeight: 600, lineHeight: 1.45 },
  sectionHeading: { ...organizationTextFlow, fontSize: "1.125rem", fontWeight: 600, lineHeight: 1.45 },
  adminPrimary: { ...organizationTextFlow, fontSize: "0.875rem", fontWeight: 500, lineHeight: 1.45 },
  adminSecondary: { ...organizationTextFlow, fontSize: "0.8125rem", fontWeight: 400, lineHeight: 1.45 }
} as const;

export const organizationChipSx = {
  height: "auto",
  minHeight: 24,
  maxWidth: "100%",
  "& .MuiChip-label": { ...organizationTextFlow, whiteSpace: "normal", textOverflow: "clip" }
} as const;

export const organizationSelectSx = {
  "& .MuiSelect-select.MuiSelect-select": { ...organizationTextFlow, whiteSpace: "normal", textOverflow: "clip" }
} as const;

// Keep the label above the outline when enlarged Thai text cannot fit inside it.
export const organizationSearchSx = {
  containerType: "inline-size",
  "@container (width < 17rem)": {
    "& .MuiInputLabel-root": {
      ...organizationTextFlow,
      position: "static",
      transform: "none",
      maxWidth: "100%",
      whiteSpace: "normal",
      textOverflow: "clip",
      mb: 0.5
    },
    "& .MuiOutlinedInput-notchedOutline legend": { maxWidth: 0 }
  }
} as const;
