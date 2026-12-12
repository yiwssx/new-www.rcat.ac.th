import { useId, useMemo, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import { chartPlacement, type OrganizationChartLayout } from "../../../shared/organizationChartLayout";
import type { MediaAsset } from "../../types";
import type { PublicOrganizationPosition } from "../../features/public-organization";
import { organizationTypography } from "../../features/public-organization/typography";
import OrganizationPersonCard from "./OrganizationPersonCard";
import { organizationBranchConnectors } from "./organizationBranchConnectors";
import OrganizationChartViewport from "./OrganizationChartViewport";

interface Props {
  positions: PublicOrganizationPosition[];
  layout?: OrganizationChartLayout;
  media: Map<string, MediaAsset>;
  showEducationQualifications: boolean;
  mode: "rows" | "tree";
  controlsContext?: string;
}

/**
 * One position may have several personnel assignments. Render them as adjacent
 * portrait cards; otherwise a single "teacher" slot becomes an endless vertical
 * column even when the hierarchy itself is correctly top-down.
 */
function PositionCards({
  position,
  media,
  showEducationQualifications,
  groupOccupants = false
}: Pick<Props, "media" | "showEducationQualifications"> & {
  position: PublicOrganizationPosition;
  groupOccupants?: boolean;
}) {
  const labelId = useId();
  const grouped = groupOccupants && position.assignments.length > 1;
  const cards = position.assignments.length ? position.assignments : [null];

  return (
    <Box
      data-org-position-cards={position.id}
      data-org-occupant-group={grouped ? position.id : undefined}
      role={grouped ? "group" : undefined}
      aria-labelledby={grouped ? labelId : undefined}
      sx={{
        width: "max-content",
        display: "flex",
        flexDirection: "column",
        border: grouped ? "1px solid var(--rcat-color-border-strong)" : undefined,
        borderRadius: grouped ? 1 : undefined,
        bgcolor: grouped ? "action.hover" : undefined,
        p: grouped ? { xs: 0.75, sm: 1 } : undefined
      }}
    >
      {grouped && (
        <Box
          id={labelId}
          sx={{
            mx: "auto",
            mb: 1,
            maxWidth: 310,
            textWrap: "balance",
            textAlign: "center",
            ...organizationTypography.chartLabel
          }}
        >
          {position.title}
        </Box>
      )}
      <Stack direction="row" useFlexGap spacing={grouped ? 1 : 1.5} sx={{ alignItems: "stretch", flexGrow: 1 }}>
        {cards.map((assignment) => (
          <OrganizationPersonCard
            key={assignment?.id ?? position.id}
            position={position}
            assignment={assignment}
            media={media}
            showEducationQualifications={showEducationQualifications}
            positionTitleInGroup={grouped}
          />
        ))}
      </Stack>
    </Box>
  );
}

export default function OrganizationChartView({
  positions,
  layout,
  media,
  showEducationQualifications,
  mode,
  controlsContext
}: Props) {
  const sorted = useMemo(
    () =>
      [...positions].sort((a, b) => {
        const aa = chartPlacement(layout, a);
        const bb = chartPlacement(layout, b);
        return aa.level - bb.level || aa.row - bb.row || aa.order - bb.order || a.id.localeCompare(b.id);
      }),
    [layout, positions]
  );

  const rows = useMemo(() => {
    const result: { key: string; level: number; row: number; positions: PublicOrganizationPosition[] }[] = [];
    for (const position of sorted) {
      const placement = chartPlacement(layout, position);
      const key = `${placement.level}:${placement.row}`;
      const current = result[result.length - 1];
      if (current?.key === key) current.positions.push(position);
      else result.push({ key, level: placement.level, row: placement.row, positions: [position] });
    }
    return result;
  }, [layout, sorted]);

  if (mode === "rows") {
    return (
      <OrganizationChartViewport
        kind="position"
        label="ผังบุคลากรแบบระดับและแถว เลื่อนแนวนอนได้"
        controlsContext={controlsContext}
        anchorSelector="[data-org-position-cards]"
        resetKey={sorted[0]?.id}
      >
        <Stack spacing={2} sx={{ alignItems: "center", width: "max-content" }}>
          {rows.map((group) => (
            <Box
              key={group.key}
              component="section"
              aria-label={`ระดับ ${group.level} แถว ${group.row}`}
              data-org-level={group.level}
              sx={{ display: "flex", flexDirection: "column", alignItems: "center" }}
            >
              <Box
                role="region"
                tabIndex={0}
                className="rcat-focus-ring"
                aria-label={`แถวระดับ ${group.level} แถว ${group.row} เลื่อนแนวนอนได้`}
                sx={{ maxWidth: "100%", minWidth: 0, pb: 1 }}
              >
                <Box
                  sx={{
                    display: "flex",
                    flexDirection: "row",
                    justifyContent: "center",
                    gap: 1.5,
                    alignItems: "stretch",
                    width: "max-content"
                  }}
                >
                  {group.positions.map((position) => (
                    <PositionCards
                      key={position.id}
                      position={position}
                      media={media}
                      showEducationQualifications={showEducationQualifications}
                    />
                  ))}
                </Box>
              </Box>
            </Box>
          ))}
        </Stack>
      </OrganizationChartViewport>
    );
  }

  const byParent = new Map<string | null, PublicOrganizationPosition[]>();
  const ids = new Set(sorted.map((position) => position.id));
  for (const position of sorted) {
    const parent = chartPlacement(layout, position).parentPositionId;
    const target = parent && ids.has(parent) ? parent : null;
    const siblings = byParent.get(target) ?? [];
    siblings.push(position);
    byParent.set(target, siblings);
  }

  function branch(parentId: string | null, ancestors: Set<string>): ReactNode {
    const siblings = byParent.get(parentId) ?? [];
    if (!siblings.length) return null;
    return (
      <Box
        component="ul"
        sx={(theme) => ({
          display: "flex",
          flexDirection: "row",
          justifyContent: "center",
          alignItems: "flex-start",
          position: "relative",
          listStyle: "none",
          width: "max-content",
          minWidth: "100%",
          gap: 2,
          m: 0,
          p: 0,
          pt: parentId ? 3 : 0,
          ...(parentId ? organizationBranchConnectors(theme, 2) : {})
        })}
      >
        {siblings.map((position) => {
          if (ancestors.has(position.id)) return null;
          const next = new Set(ancestors);
          next.add(position.id);
          const hasChildren = (byParent.get(position.id)?.length ?? 0) > 0;
          return (
            <Box
              component="li"
              key={position.id}
              data-org-position-id={position.id}
              sx={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                position: "relative"
              }}
            >
              <PositionCards
                position={position}
                media={media}
                showEducationQualifications={showEducationQualifications}
                groupOccupants
              />
              {hasChildren && branch(position.id, next)}
            </Box>
          );
        })}
      </Box>
    );
  }

  return (
    <OrganizationChartViewport
      kind="position"
      label="ผังสายบังคับบัญชา เลื่อนแนวนอนเพื่อดูตำแหน่งทั้งหมด"
      controlsContext={controlsContext}
      anchorSelector="[data-org-position-cards]"
      resetKey={byParent.get(null)?.[0]?.id}
    >
      {branch(null, new Set())}
    </OrganizationChartViewport>
  );
}
