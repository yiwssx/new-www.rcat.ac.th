import type { Theme } from "@mui/material/styles";

/** Draw one parent stem, a continuous sibling rail, and one stem per child. */
export function organizationBranchConnectors(theme: Theme, gap: number) {
  const halfGap = theme.spacing(gap / 2);
  const halfHeight = theme.spacing(1.5);
  const arm = {
    content: '""',
    position: "absolute",
    top: theme.spacing(-1.5),
    width: `calc(50% + ${halfGap})`,
    height: halfHeight,
    borderTop: "2px solid",
    borderColor: "var(--rcat-color-border-strong)",
    boxSizing: "border-box",
    pointerEvents: "none"
  } as const;

  return {
    "&::before": {
      content: '""',
      position: "absolute",
      top: 0,
      left: "50%",
      height: halfHeight,
      borderLeft: "2px solid",
      borderColor: "var(--rcat-color-border-strong)",
      pointerEvents: "none"
    },
    "& > li::before": {
      ...arm,
      right: "50%"
    },
    "& > li::after": {
      ...arm,
      left: "50%",
      borderLeft: "2px solid"
    },
    "& > li:first-of-type::before": {
      display: "none"
    },
    "& > li:last-of-type::after": {
      borderTop: 0
    }
  } as const;
}
