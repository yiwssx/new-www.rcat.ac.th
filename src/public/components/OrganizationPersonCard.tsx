import { useEffect, useState } from "react";
import BadgeOutlinedIcon from "@mui/icons-material/BadgeOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { PublicOrganizationAssignment, PublicOrganizationPosition } from "../../features/public-organization";
import type { MediaAsset } from "../../types";
import PublicResponsiveImage from "../../shared/media/PublicResponsiveImage";
import {
  distinctEmploymentTitle,
  normalizeLabel,
  personnelTypeLabel
} from "../../features/public-organization/personnelDisplay";

interface Props {
  position: PublicOrganizationPosition;
  assignment: PublicOrganizationAssignment | null;
  media: Map<string, MediaAsset>;
  showEducationQualifications: boolean;
  positionTitleInGroup?: boolean;
  compactVacancy?: boolean;
}

export default function OrganizationPersonCard({
  position,
  assignment,
  media,
  showEducationQualifications,
  positionTitleInGroup = false,
  compactVacancy = false
}: Props) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [dialogContainer, setDialogContainer] = useState<HTMLElement>();

  useEffect(() => {
    if (!detailsOpen || !dialogContainer) return;
    const ownerDocument = dialogContainer.ownerDocument;
    const closeOnFullscreenExit = () => {
      if (ownerDocument.fullscreenElement !== dialogContainer) setDetailsOpen(false);
    };
    ownerDocument.addEventListener("fullscreenchange", closeOnFullscreenExit);
    return () => ownerDocument.removeEventListener("fullscreenchange", closeOnFullscreenExit);
  }, [detailsOpen, dialogContainer]);

  const person = assignment?.person;
  const portrait = person?.photoMediaId ? media.get(person.photoMediaId) : undefined;
  const secondaryTitle = person ? distinctEmploymentTitle(position.title, person.employmentPosition) : "";
  const duty = assignment?.dutyDetail?.trim() ?? "";
  const distinctDuty =
    duty &&
    normalizeLabel(duty) !== normalizeLabel(position.title) &&
    normalizeLabel(duty) !== normalizeLabel(person?.employmentPosition ?? "")
      ? duty
      : "";

  return (
    <>
      <Card
        variant="outlined"
        data-org-assignment={assignment?.id}
        sx={{
          width: { xs: 164, sm: 176 },
          "@media (max-width:375px)": { width: 150 },
          flexShrink: 0,
          alignSelf: compactVacancy && !person ? "flex-start" : undefined,
          borderRadius: 1.5
        }}
      >
        <CardContent sx={{ textAlign: "center", px: 1.125, pt: 1.25, "&:last-child": { pb: 0.5 } }}>
          {person ? (
            <Stack spacing={0.5} sx={{ alignItems: "center", minWidth: 0 }}>
              <Box
                data-org-photo-ratio="3:4"
                sx={{
                  width: 120,
                  height: 160,
                  mb: 0.5,
                  borderRadius: 0.75,
                  overflow: "hidden",
                  bgcolor: "action.hover",
                  display: "grid",
                  placeItems: "center"
                }}
              >
                {portrait?.type === "image" ? (
                  <PublicResponsiveImage
                    fill
                    intent="content-body"
                    source={portrait}
                    alt={`ภาพของ${person.displayName}`}
                    width={120}
                    height={160}
                    aspectRatio="3 / 4"
                    imageSx={{ objectFit: "cover", objectPosition: "center top" }}
                  />
                ) : (
                  <BadgeOutlinedIcon color="disabled" sx={{ fontSize: 50 }} aria-hidden="true" />
                )}
              </Box>
              <Typography
                variant="body1"
                sx={{
                  fontWeight: 700,
                  lineHeight: 1.5,
                  wordBreak: "normal",
                  overflowWrap: "anywhere",
                  maxWidth: "100%"
                }}
              >
                {person.displayName}
              </Typography>
              {!positionTitleInGroup && (
                <Typography
                  variant="body2"
                  sx={{
                    fontWeight: 600,
                    lineHeight: 1.5,
                    wordBreak: "normal",
                    overflowWrap: "anywhere",
                    maxWidth: "100%"
                  }}
                >
                  {position.title}
                </Typography>
              )}
              {secondaryTitle && (
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{
                    fontWeight: 400,
                    lineHeight: 1.5,
                    wordBreak: "normal",
                    overflowWrap: "anywhere",
                    maxWidth: "100%"
                  }}
                >
                  {secondaryTitle}
                </Typography>
              )}
              <Button
                variant="text"
                size="small"
                sx={{ minHeight: 44 }}
                onClick={(event) => {
                  const trigger = event.currentTarget;
                  const { body, fullscreenElement } = trigger.ownerDocument;
                  // A body portal is below an element in the fullscreen top layer.
                  setDialogContainer(
                    fullscreenElement instanceof HTMLElement &&
                      fullscreenElement.contains(trigger) &&
                      !fullscreenElement.contains(body)
                      ? fullscreenElement
                      : undefined
                  );
                  setDetailsOpen(true);
                }}
                aria-label={`ดูรายละเอียด ${person.displayName}`}
              >
                ดูรายละเอียด
              </Button>
            </Stack>
          ) : (
            <Stack spacing={1} sx={{ alignItems: "center", py: 2 }}>
              <BadgeOutlinedIcon color="disabled" sx={{ fontSize: 50 }} />
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {position.title}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                ยังไม่มีผู้ดำรงตำแหน่ง
              </Typography>
            </Stack>
          )}
        </CardContent>
      </Card>
      {person && assignment && (
        <Dialog
          open={detailsOpen}
          container={dialogContainer}
          onClose={() => setDetailsOpen(false)}
          fullWidth
          maxWidth={false}
          slotProps={{ paper: { sx: { width: "min(560px, calc(100% - 32px))", m: 2, borderRadius: 1.5 } } }}
          aria-labelledby={`org-person-details-${assignment.id}`}
        >
          <DialogTitle
            id={`org-person-details-${assignment.id}`}
            sx={{ p: 2, pb: 1.25, fontSize: "1.25rem", lineHeight: 1.4, overflowWrap: "anywhere" }}
          >
            {person.displayName}
          </DialogTitle>
          <DialogContent dividers sx={{ px: 2, py: 1.5, overflowWrap: "anywhere" }}>
            <Stack spacing={1.5}>
              <Typography>
                <strong>ตำแหน่งในองค์กร:</strong> {position.title}
              </Typography>
              {person.employmentPosition && (
                <Typography>
                  <strong>ตำแหน่งงาน:</strong> {person.employmentPosition}
                </Typography>
              )}
              {person.personnelType && (
                <Typography>
                  <strong>ประเภทบุคลากร:</strong> {personnelTypeLabel(person.personnelType)}
                </Typography>
              )}
              {distinctDuty && (
                <Typography>
                  <strong>หน้าที่รับผิดชอบ:</strong> {distinctDuty}
                </Typography>
              )}
              {showEducationQualifications && person.educationQualifications && (
                <Typography sx={{ whiteSpace: "pre-line" }}>
                  <strong>วุฒิการศึกษา:</strong> {person.educationQualifications}
                </Typography>
              )}
              {person.publicEmail && (
                <Typography>
                  <strong>อีเมล:</strong> {person.publicEmail}
                </Typography>
              )}
              {person.publicPhone && (
                <Typography>
                  <strong>โทรศัพท์:</strong> {person.publicPhone}
                </Typography>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDetailsOpen(false)}>ปิด</Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
