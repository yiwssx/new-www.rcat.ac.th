import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import DragIndicatorIcon from "@mui/icons-material/DragIndicator";
import { useDraggable } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";

/** Explicit drag handle: action buttons and selection remain usable while sorting. */
export function OrganizationSortableRow({
  id,
  index,
  group,
  disabled,
  label,
  children
}: {
  id: string;
  index: number;
  group: string;
  disabled: boolean;
  label: string;
  children: (handle: ReactNode) => ReactNode;
}) {
  // Cross-group moves go through the explicit review target, keeping rows in their group during the drag.
  const { ref, handleRef, isDragging } = useSortable({ id, index, group, type: group, accept: group, disabled });
  return (
    <Box ref={ref} sx={{ opacity: isDragging ? 0.55 : 1, minWidth: 0, position: "relative" }}>
      {children(
        !disabled && (
          <IconButton
            ref={handleRef}
            aria-label={`ลากจัดลำดับ ${label}`}
            title={`ลากจัดลำดับ ${label}`}
            sx={{ width: 44, height: 44, flexShrink: 0, touchAction: "none", cursor: "grab" }}
          >
            <DragIndicatorIcon />
          </IconButton>
        )
      )}
    </Box>
  );
}

/**
 * A position group has explicit drop zones separate from the group heading.
 * The heading is draggable, but must not be a sortable/droppable itself:
 * otherwise the sortable heading can win collision detection over its target.
 */
export function OrganizationDraggableGroupHeading({
  id,
  disabled,
  label,
  children
}: {
  id: string;
  disabled: boolean;
  label: string;
  children: (handle: ReactNode) => ReactNode;
}) {
  const { ref, handleRef, isDragging } = useDraggable({ id, disabled });
  return (
    <Box ref={ref} sx={{ opacity: isDragging ? 0.55 : 1, minWidth: 0, position: "relative" }}>
      {children(
        !disabled && (
          <IconButton
            ref={handleRef}
            aria-label={`ลากจัดลำดับ ${label}`}
            title={`ลากจัดลำดับ ${label}`}
            sx={{ width: 44, height: 44, flexShrink: 0, touchAction: "none", cursor: "grab" }}
          >
            <DragIndicatorIcon />
          </IconButton>
        )
      )}
    </Box>
  );
}
