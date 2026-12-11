import { useDragOperation, useDroppable } from "@dnd-kit/react";
import { OrganizationDropBand } from "./OrganizationDropBand";

/** A target shared by all position rows in the same parent DragDropProvider.
 * It starts an explicit cross-group move review; dropping alone never writes.
 */
export default function OrganizationPositionGroupDropTarget({
  id,
  groupLabel,
  disabled,
  groupOrder = false
}: {
  id: string;
  groupLabel: string;
  disabled: boolean;
  groupOrder?: boolean;
}) {
  const { ref, isDropTarget } = useDroppable({ id, disabled });
  const { source } = useDragOperation();
  const active = !disabled && Boolean(source) && String(source?.id).startsWith("position-layout-group:") === groupOrder;
  return (
    <OrganizationDropBand
      targetRef={ref}
      active={active}
      over={isDropTarget}
      height={56}
      data-organization-position-group-target={id}
      aria-label={(groupOrder ? "วางกลุ่มเพื่อจัดลำดับที่ " : "วางตำแหน่งในกลุ่ม ") + (groupLabel || "ไม่ระบุกลุ่ม")}
    >
      {isDropTarget
        ? groupOrder
          ? "ปล่อยเพื่อจัดลำดับกลุ่ม"
          : "ปล่อยเพื่อเลือกย้ายตำแหน่ง"
        : groupOrder
          ? "วางกลุ่มที่นี่เพื่อเปลี่ยนลำดับ"
          : "วางตำแหน่งในกลุ่มนี้"}
    </OrganizationDropBand>
  );
}
