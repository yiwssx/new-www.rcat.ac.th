import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import type { PublicOrganizationPosition, PublicOrganizationUnit } from "../../features/public-organization";
import { distinctEmploymentTitle } from "../../features/public-organization/personnelDisplay";
import type { MediaAsset } from "../../types";
import OrganizationUnitPositionContent from "./OrganizationUnitPositionContent";

interface Props {
  unit: PublicOrganizationUnit;
  positions: readonly PublicOrganizationPosition[];
  media: Map<string, MediaAsset>;
}

// The same semantic preview renders on the server and first client pass.
// Enhance only near the viewport, not all descendant charts during hydration.
export default function DeferredOrganizationUnitPositionContent({ unit, positions, media }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (ready || !element) return;
    if (typeof IntersectionObserver !== "function") {
      // Older browsers retain complete names and can open the chart manually.
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        // Do not replace a keyboard-focused action as it enters the viewport.
        if (element.contains(element.ownerDocument.activeElement)) return;
        observer.disconnect();
        setReady(true);
      },
      { rootMargin: "160px 0px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ready]);

  useEffect(() => {
    if (ready && restoreFocus.current) {
      restoreFocus.current = false;
      container.current?.focus();
    }
  }, [ready]);

  return (
    <Box
      ref={container}
      role="group"
      aria-label={"ข้อมูลบุคลากร " + unit.title}
      tabIndex={-1}
      sx={{ minWidth: 0 }}
      data-org-personnel-enhanced={ready ? "true" : "false"}
    >
      {ready ? (
        <OrganizationUnitPositionContent unit={unit} positions={positions} media={media} />
      ) : (
        <Box
          data-org-personnel-preview
          sx={{
            p: 1.5,
            border: 1,
            borderColor: "divider",
            borderRadius: 1,
            overflowWrap: "anywhere"
          }}
        >
          <Button
            type="button"
            variant="outlined"
            size="small"
            aria-label={"แสดงผังบุคลากร " + unit.title}
            onClick={() => {
              restoreFocus.current = true;
              setReady(true);
            }}
            sx={{ minHeight: 44 }}
          >
            แสดงผังบุคลากร
          </Button>
          <Box component="ul" sx={{ pl: 2.5, my: 1, typography: "body2" }}>
            {positions.map((position) => (
              <li key={position.id}>
                <strong>{position.title}</strong>
                <ul>
                  {position.assignments.length === 0 ? (
                    <li>ยังไม่มีผู้ดำรงตำแหน่ง</li>
                  ) : (
                    position.assignments.map(({ id, person }) => {
                      const title = distinctEmploymentTitle(position.title, person.employmentPosition);
                      return (
                        <li key={id} data-org-preview-assignment={id}>
                          {person.displayName}
                          {title ? " · " + title : ""}
                        </li>
                      );
                    })
                  )}
                </ul>
              </li>
            ))}
          </Box>
        </Box>
      )}
    </Box>
  );
}
