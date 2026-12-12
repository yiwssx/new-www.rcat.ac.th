import { useMemo } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { OrganizationUnitListRow } from "../../features/organization-admin";
import { organizationChipSx, organizationTypography } from "../../features/public-organization/typography";
import OrganizationChartViewport from "../../public/components/OrganizationChartViewport";
import { organizationBranchConnectors } from "../../public/components/organizationBranchConnectors";

interface Props {
  selected: OrganizationUnitListRow;
  units: readonly OrganizationUnitListRow[];
  allUnitsLoaded: boolean;
  showRevision?: boolean;
  onSelect: (unit: OrganizationUnitListRow) => void;
}

import { focusedUnitContext } from "./organizationUnitContextModel";

const statusLabel: Record<OrganizationUnitListRow["status"], string> = {
  draft: "ฉบับร่าง",
  review: "รอตรวจทาน",
  scheduled: "รอเผยแพร่",
  published: "เผยแพร่แล้ว"
};

function ContextNode({
  unit,
  selected,
  onSelect
}: {
  unit: OrganizationUnitListRow;
  selected: boolean;
  onSelect: (unit: OrganizationUnitListRow) => void;
}) {
  return (
    <Box
      component="li"
      sx={{ listStyle: "none", flex: { xs: "0 0 104px", sm: "0 0 132px" }, minWidth: "6.25rem", position: "relative" }}
    >
      <Button
        fullWidth
        variant={selected ? "contained" : "outlined"}
        onClick={() => onSelect(unit)}
        aria-current={selected ? "true" : undefined}
        sx={{
          py: 0.5,
          px: 0.75,
          minHeight: 48,
          flexDirection: "column",
          justifyContent: "center",
          textAlign: "center",
          whiteSpace: "normal",
          gap: 0.5
        }}
      >
        <Typography component="span" sx={{ ...organizationTypography.chartLabel, maxWidth: "100%" }}>
          {unit.title}
        </Typography>
        <Typography component="span" sx={{ ...organizationTypography.secondary, maxWidth: "100%" }}>
          {selected ? "หน่วยงานที่กำลังแก้ไข" : statusLabel[unit.status]}
        </Typography>
      </Button>
    </Box>
  );
}

/** Shows the local parent + loaded sibling context without downloading the whole organization. */
export default function OrganizationUnitContextPreview({
  selected,
  units,
  allUnitsLoaded,
  showRevision = true,
  onSelect
}: Props) {
  const context = useMemo(() => focusedUnitContext(selected, units), [selected, units]);
  const root = context.parent ?? selected;
  const children = context.parent
    ? context.peers
    : units
        .filter((unit) => unit.parent_content_id === selected.content_id && unit.content_id !== selected.content_id)
        .sort(
          (a, b) =>
            a.sort_order - b.sort_order ||
            a.title.localeCompare(b.title, "th") ||
            a.content_id.localeCompare(b.content_id)
        );

  return (
    <Stack component="section" aria-label="ตัวอย่างลำดับชั้นหน่วยงาน" spacing={1.5} sx={{ minWidth: 0 }}>
      {(!allUnitsLoaded || context.missingParent) && (
        <Alert severity="info" role="status">
          แสดงเฉพาะหน่วยงานที่โหลดแล้ว{context.missingParent ? " (ยังไม่โหลดหน่วยงานแม่)" : ""} — ค้นหาและเลือกหน่วยงานอื่นได้ทันที
          ไม่ต้องโหลดเกิน 100 รายการก่อนจัดผัง
        </Alert>
      )}
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
        <Chip
          sx={organizationChipSx}
          size="small"
          label={"สถานะ: " + statusLabel[selected.status]}
          variant="outlined"
        />
        {showRevision && (
          <Chip sx={organizationChipSx} size="small" label={"ฉบับข้อมูล: " + selected.unit_revision} variant="outlined" />
        )}
        <Chip
          sx={organizationChipSx}
          size="small"
          label={"หน่วยงานระดับเดียวกันที่โหลด: " + context.peers.length}
          variant="outlined"
        />
      </Stack>
      <OrganizationChartViewport
        kind="unit"
        heading={
          <Typography variant="h3" sx={organizationTypography.sectionHeading}>
            ลำดับหน่วยงาน
          </Typography>
        }
        label="ตัวอย่างผังหน่วยงานจากบนลงล่าง เลื่อนแนวนอนเพื่อดูหน่วยงานระดับเดียวกัน"
        controlsContext={"ตัวอย่างลำดับหน่วยงาน " + selected.title}
        anchorSelector='[aria-current="true"]'
        resetKey={selected.content_id}
      >
        <Stack direction="column" sx={{ width: "max-content", minWidth: "100%", alignItems: "center", px: 1 }}>
          <Box component="ul" data-org-level="parent" sx={{ p: 0, m: 0, display: "flex", justifyContent: "center" }}>
            <ContextNode unit={root} selected={root.content_id === selected.content_id} onSelect={onSelect} />
          </Box>
          {children.length > 0 && (
            <Box
              component="ul"
              data-org-level="peers"
              sx={(theme) => ({
                display: "flex",
                justifyContent: "center",
                position: "relative",
                gap: 1.5,
                m: 0,
                p: 0,
                pt: 3,
                ...organizationBranchConnectors(theme, 1.5)
              })}
            >
              {children.map((unit) => (
                <ContextNode
                  key={unit.content_id}
                  unit={unit}
                  selected={unit.content_id === selected.content_id}
                  onSelect={onSelect}
                />
              ))}
            </Box>
          )}
        </Stack>
      </OrganizationChartViewport>
    </Stack>
  );
}
