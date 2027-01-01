import { useRef, useState } from "react";
import Box from "@mui/material/Box";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Card from "@mui/material/Card";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { PublicOrganizationPosition } from "../../features/public-organization";
import {
  organizationSelectSx,
  organizationTextFlow,
  organizationTypography
} from "../../features/public-organization/typography";
import type { MediaAsset } from "../../types";
import type {
  PublicOrganizationHierarchy,
  PublicOrganizationUnitBranch
} from "../../features/public-organization/hierarchy";
import OrganizationUnitPositionContent from "./OrganizationUnitPositionContent";
import DeferredOrganizationUnitPositionContent from "./DeferredOrganizationUnitPositionContent";
import OrganizationChartViewport from "./OrganizationChartViewport";
import { useOrganizationChartFit } from "./useOrganizationChartFit";
import { organizationBranchConnectors } from "./organizationBranchConnectors";
import {
  defaultOrganizationPersonnelScope,
  selectOrganizationPersonnelUnits,
  type OrganizationPersonnelScope
} from "../../features/public-organization/personnelScope";
import type { PublicOrganizationUnit } from "../../features/public-organization/api";

interface Props {
  hierarchy: PublicOrganizationHierarchy;
  positionsByUnit?: ReadonlyMap<string, readonly PublicOrganizationPosition[]>;
  media?: Map<string, MediaAsset>;
  departmentLinks?: readonly PublicOrganizationUnit[];
}

/** Independently bound the public DOM; the data model validates a larger ceiling. */
const MAX_RENDERED_DIAGRAM_UNITS = 500;
// The 510-assignment synthetic division produced ~1.6 MB of SSR HTML.
// Bound the initial expensive card/viewports to 48 whole-position cards;
// every remaining selected unit still emits semantic names and positions.
const MAX_EAGER_PERSONNEL_CARDS = 48;

function UnitBranch({ branch }: { branch: PublicOrganizationUnitBranch }) {
  const { unit, children } = branch;

  return (
    <Box
      component="li"
      data-org-unit-id={unit.contentId}
      sx={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        flex: "0 0 auto",
        width: "max-content",
        minWidth: { xs: 106, sm: 132 }
      }}
    >
      <Card
        variant="outlined"
        data-org-unit-navigation-card="true"
        sx={{
          width: { xs: 106, sm: 132 },
          minWidth: "6.25rem",
          minHeight: 48,
          borderRadius: 2,
          bgcolor: branch.level === 0 ? "action.hover" : "background.paper",
          borderColor: branch.level === 0 ? "primary.main" : "divider"
        }}
      >
        <Link
          href={"/organization/" + encodeURIComponent(unit.slug)}
          underline="hover"
          color="inherit"
          className="rcat-focus-ring"
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            minHeight: 46,
            px: 0.75,
            py: 0.625,
            textAlign: "center",
            ...organizationTypography.chartLabel,
            "&:hover": { bgcolor: "action.hover" },
            outlineOffset: -3
          }}
        >
          <Box component="span" sx={{ minWidth: 0, maxWidth: "100%" }}>
            {unit.title}
          </Box>
        </Link>
      </Card>
      {children.length > 0 && (
        <Box
          component="ul"
          data-org-children-of={unit.contentId}
          sx={(theme) => ({
            display: "flex",
            flexDirection: "row",
            justifyContent: "center",
            alignItems: "flex-start",
            gap: 1.5,
            listStyle: "none",
            position: "relative",
            width: "max-content",
            minWidth: "100%",
            m: 0,
            p: 0,
            pt: 3,
            ...organizationBranchConnectors(theme, 1.5)
          })}
        >
          {children.map((child) => (
            <UnitBranch key={child.unit.contentId} branch={child} />
          ))}
        </Box>
      )}
    </Box>
  );
}

/** Diagram cards are independent from the full-width personnel charts below. */
function chartUnits(branch: PublicOrganizationUnitBranch): PublicOrganizationUnitBranch[] {
  return [branch, ...branch.children.flatMap(chartUnits)];
}

export default function OrganizationUnitHierarchyView({
  hierarchy,
  positionsByUnit = new Map(),
  media = new Map(),
  departmentLinks = []
}: Props) {
  const renderable = hierarchy.root && hierarchy.includedUnitCount <= MAX_RENDERED_DIAGRAM_UNITS;
  const selectedUnit = hierarchy.root?.unit;
  const [scope, setScope] = useState<OrganizationPersonnelScope>(
    selectedUnit ? defaultOrganizationPersonnelScope(selectedUnit) : "direct"
  );
  const visibleBranches = renderable ? chartUnits(hierarchy.root!) : [];
  const scopedIds = selectedUnit
    ? selectOrganizationPersonnelUnits(
        selectedUnit,
        visibleBranches.map(({ unit }) => unit),
        scope
      )
    : new Set<string>();
  const positionedUnits = visibleBranches.filter(
    ({ unit }) => scopedIds.has(unit.contentId) && (positionsByUnit.get(unit.contentId)?.length ?? 0) > 0
  );
  // Count vacant positions as cards too. Preserve scope and traversal order;
  // once the initial budget is exhausted, later charts enhance independently.
  let eagerCards = 0;
  const eagerUnitIds = new Set<string>();
  for (const { unit } of positionedUnits) {
    const cards = (positionsByUnit.get(unit.contentId) ?? []).reduce(
      (total, position) => total + Math.max(1, position.assignments.length),
      0
    );
    eagerCards += cards;
    if (eagerCards <= MAX_EAGER_PERSONNEL_CARDS) eagerUnitIds.add(unit.contentId);
  }
  const usedDepartmentIds = new Set(visibleBranches.map(({ unit }) => unit.contentId));
  const otherDepartments = departmentLinks.filter((unit) => !usedDepartmentIds.has(unit.contentId));
  // A leaf page already names the selected unit above its personnel chart.
  const hasChildUnits = Boolean(hierarchy.root?.children.length);

  const hasScope = selectedUnit?.unitKind === "division" && visibleBranches.length > 1;
  const layoutRef = useRef<HTMLDivElement>(null);
  const layout = useOrganizationChartFit(layoutRef, {
    primaryMinimum: 330,
    secondaryMinimum: 440,
    gap: 28,
    preferredWidth: 1184,
    maxHeightDifference: 240
  });
  const surface = { minWidth: 0, pt: 1.25, borderTop: 2, borderColor: "primary.main" };
  const title = organizationTypography.sectionHeading;

  return (
    <Box component="section" aria-label="ผังโครงสร้างหน่วยงาน" ref={layoutRef} sx={{ minWidth: 0 }}>
      {hierarchy.excludedUnitCount > 0 && (
        <Typography variant="body2" color="text.secondary" role="status" sx={{ mb: 1.5 }}>
          มีหน่วยงานบางส่วนที่ไม่สามารถจัดเข้าลำดับชั้นที่เลือกได้
        </Typography>
      )}
      {!renderable ? (
        <Typography role="status" color="text.secondary">
          ไม่สามารถแสดงแผนผังได้เนื่องจากข้อมูลลำดับหน่วยงานไม่ครบถ้วนหรือมีจำนวนเกินขอบเขตการแสดงผล กรุณาเปิดหน้าหน่วยงานย่อยแยกต่างหาก
        </Typography>
      ) : (
        <Box
          data-org-chart-layout
          data-org-composition={layout.primary === null ? "stacked" : "split"}
          sx={{
            display: "grid",
            mx: "auto",
            maxWidth: layout.expand ? "none" : 1184,
            gap: layout.primary === null ? 2.25 : 3.5,
            gridTemplateColumns: layout.primary === null ? "minmax(0,1fr)" : `${layout.primary}px minmax(0,1fr)`,
            alignItems: "start"
          }}
        >
          {(hasChildUnits || otherDepartments.length > 0) && (
            <Stack data-org-chart-pane spacing={1.5} sx={surface}>
              {hasChildUnits && (
                <OrganizationChartViewport
                  kind="unit"
                  label="ผังลำดับชั้นหน่วยงาน เลื่อนแนวนอนได้"
                  controlsContext={"ผังโครงสร้างหน่วยงาน " + hierarchy.root!.unit.title}
                  anchorSelector="[data-org-unit-navigation-card]"
                  resetKey={hierarchy.root!.unit.contentId}
                  heading={
                    <Typography variant="h2" sx={title}>
                      ผังโครงสร้างหน่วยงาน
                    </Typography>
                  }
                >
                  <Box component="ul" sx={{ listStyle: "none", display: "flex", p: 0, m: 0 }}>
                    <UnitBranch branch={hierarchy.root!} />
                  </Box>
                </OrganizationChartViewport>
              )}
              {otherDepartments.length > 0 && (
                <Box component="nav" aria-label="แผนกวิชาในฝ่ายวิชาการ">
                  <Typography variant="h2" sx={{ ...title, mb: 1 }}>
                    แผนกวิชา
                  </Typography>
                  <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: "wrap" }}>
                    {otherDepartments.map((unit) => (
                      <Card key={unit.contentId} variant="outlined" sx={{ maxWidth: "100%" }}>
                        <Link
                          href={"/organization/" + encodeURIComponent(unit.slug)}
                          underline="hover"
                          sx={{
                            display: "inline-flex",
                            alignItems: "center",
                            minHeight: 44,
                            px: 1.5,
                            ...organizationTypography.chartLabel
                          }}
                        >
                          {unit.title}
                        </Link>
                      </Card>
                    ))}
                  </Stack>
                </Box>
              )}
            </Stack>
          )}
          {(hasScope || positionedUnits.length > 0) && (
            <Stack data-org-chart-pane spacing={1.5} sx={surface}>
              <Stack
                direction="row"
                useFlexGap
                spacing={1.5}
                sx={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
              >
                <Typography variant="h2" sx={title}>
                  บุคลากร
                </Typography>
                {hasScope && (
                  <FormControl size="small" sx={{ minWidth: "min(255px, 100%)", maxWidth: "100%" }}>
                    <InputLabel id="org-personnel-scope-label">ขอบเขตบุคลากร</InputLabel>
                    <Select
                      labelId="org-personnel-scope-label"
                      label="ขอบเขตบุคลากร"
                      value={scope}
                      onChange={(event) => setScope(event.target.value as OrganizationPersonnelScope)}
                      inputProps={{ "aria-label": "ขอบเขตบุคลากร" }}
                      sx={organizationSelectSx}
                    >
                      <MenuItem sx={{ ...organizationTextFlow, whiteSpace: "normal" }} value="direct">
                        เฉพาะบุคลากรของฝ่ายโดยตรง
                      </MenuItem>
                      <MenuItem sx={{ ...organizationTextFlow, whiteSpace: "normal" }} value="all">
                        ทั้งหมดในฝ่ายและหน่วยงานย่อย
                      </MenuItem>
                      {visibleBranches.slice(1).map(({ unit }) => (
                        <MenuItem
                          key={unit.contentId}
                          sx={{ ...organizationTextFlow, whiteSpace: "normal" }}
                          value={"unit:" + unit.contentId}
                        >
                          เฉพาะ{unit.title}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                )}
              </Stack>
              {positionedUnits.length > 0 && (
                <Stack component="section" spacing={2.5} aria-label="ผังบุคลากรตามหน่วยงาน" sx={{ minWidth: 0 }}>
                  {positionedUnits.map(({ unit }) => (
                    <Box
                      component="section"
                      key={unit.contentId}
                      data-org-personnel-unit={unit.contentId}
                      aria-label={"ผังบุคลากร " + unit.title}
                      sx={{ minWidth: 0 }}
                    >
                      {unit.contentId !== hierarchy.root!.unit.contentId && (
                        <Typography variant="h3" sx={{ ...title, mb: 1 }}>
                          {unit.title}
                        </Typography>
                      )}
                      {eagerUnitIds.has(unit.contentId) ? (
                        <OrganizationUnitPositionContent
                          unit={unit}
                          positions={positionsByUnit.get(unit.contentId) ?? []}
                          media={media}
                        />
                      ) : (
                        <DeferredOrganizationUnitPositionContent
                          unit={unit}
                          positions={positionsByUnit.get(unit.contentId) ?? []}
                          media={media}
                        />
                      )}
                    </Box>
                  ))}
                </Stack>
              )}
            </Stack>
          )}
        </Box>
      )}
    </Box>
  );
}
