import { useDragOperation, useDroppable } from "@dnd-kit/react";
import { OrganizationDropBand } from "./OrganizationDropBand";

/** Drop a staff row here to choose another position or organizational unit. */
export default function OrganizationAssignmentTransferTarget({ id, disabled }: { id: string; disabled: boolean }) {
  const { ref, isDropTarget } = useDroppable({ id, disabled });
  const { source } = useDragOperation();
  return (
    <OrganizationDropBand
      targetRef={ref}
      active={!disabled && Boolean(source)}
      over={isDropTarget}
      height={58}
      data-organization-assignment-transfer-target="true"
      aria-label="วางบุคลากรเพื่อย้ายข้ามตำแหน่งหรือหน่วยงาน"
    >
      {isDropTarget ? "ปล่อยเพื่อเลือกตำแหน่งปลายทาง" : "วางบุคลากรที่นี่เพื่อย้ายตำแหน่งหรือหน่วยงาน"}
    </OrganizationDropBand>
  );
}
