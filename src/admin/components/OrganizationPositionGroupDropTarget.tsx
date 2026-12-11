import { useCallback } from "react";
import { useDragOperation, useDroppable } from "@dnd-kit/react";
import { OrganizationDropBand } from "./OrganizationDropBand";

/** A target shared by all position rows in the same parent DragDropProvider.
 * It starts an explicit cross-group move review; dropping alone never writes.
 */
export default function OrganizationPositionGroupDropTarget({
  id,
  groupLabel,
  positions,
  disabled,
  groupOrder = false
}: {
  id: string;
  groupLabel: string;
  positions?: readonly { id: string }[];
  disabled: boolean;
  groupOrder?: boolean;
}) {
  // Only accept cross-group position drops here. A same-group band can otherwise
  // win collision detection after dnd-kit has already reordered the rows.
  const accept = useCallback(
    (source: { id: string | number; type?: string | number | symbol }) =>
      groupOrder
        ? String(source.id).startsWith("position-layout-group:")
        : typeof source.type === "string" &&
          source.type.startsWith("position-layout-items:") &&
          !positions?.some(({ id }) => id === source.id),
    [groupOrder, positions]
  );
  const { ref, isDropTarget } = useDroppable({ id, disabled, accept });
  const { source } = useDragOperation();
  const active = !disabled && Boolean(source && accept(source));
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
