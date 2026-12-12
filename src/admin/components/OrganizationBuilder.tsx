import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { flushSync } from "react-dom";
import { DragDropProvider } from "@dnd-kit/react";
import { arrayMove } from "@dnd-kit/helpers";
import { isSortable } from "@dnd-kit/react/sortable";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {
  organizationChipSx,
  organizationSearchSx,
  organizationTypography
} from "../../features/public-organization/typography";
import { RichTreeView } from "@mui/x-tree-view/RichTreeView";
import { isAdminStaleRevisionError } from "../../features/admin-write/errors";
import { CmsAuthError } from "../../features/cms-auth/errors";
import {
  createOrganizationRecord,
  deleteOrganizationRecord,
  getOrganizationCollection,
  invalidateOrganizationQueries,
  reorderOrganizationRecords,
  saveOrganizationPositionLayout,
  transferOrganizationAssignment,
  updateOrganizationRecord,
  type OrganizationAssignmentRow,
  type OrganizationAssignmentWrite,
  type OrganizationPersonnelRow,
  type OrganizationPositionRow,
  type OrganizationPositionWrite,
  type OrganizationUnitListRow
} from "../../features/organization-admin";
import { appSwal, showBlockingLoading, showErrorResult, showSuccessResult } from "../../utils/swal";
import { OrganizationDraggableGroupHeading, OrganizationSortableRow } from "./OrganizationSortableRow";
import OrganizationAssignmentTransferDialog from "./OrganizationAssignmentTransferDialog";
import OrganizationAssignmentTransferTarget from "./OrganizationAssignmentTransferTarget";
import OrganizationPositionGroupDropTarget from "./OrganizationPositionGroupDropTarget";
import OrganizationChartLayoutEditor from "./OrganizationChartLayoutEditor";
import OrganizationUnitContextPreview from "./OrganizationUnitContextPreview";
import {
  enabledDistinctOccupants,
  flattenOrganizationHierarchy,
  nextOrganizationSortOrder,
  movePositionBetweenGroups,
  positionGroupsForUnit,
  organizationTreeItems,
  positionsForUnit
} from "./organizationBuilderModel";

interface Props {
  units: readonly OrganizationUnitListRow[];
  allUnitsLoaded: boolean;
  canManage: boolean;
  onEditUnit?: (unit: OrganizationUnitListRow) => void;
  view?: "legacy" | "positions" | "assignments" | "charts";
}

type PositionForm = Required<Omit<OrganizationPositionWrite, "occupantLimit" | "autoSortOrder">> & {
  occupantLimit: number | null;
};

type AssignmentForm = Required<Omit<OrganizationAssignmentWrite, "autoSortOrder">>;

const emptyPosition = (unitContentId: string, sortOrder = 0): PositionForm => ({
  unitContentId,
  title: "",
  groupLabel: "",
  groupSortOrder: 0,
  sortOrder,
  displayStyle: "default",
  occupantLimit: null
});

const emptyAssignment = (positionId: string, sortOrder = 0): AssignmentForm => ({
  personnelId: "",
  positionId,
  dutyDetail: "",
  sortOrder,
  enabled: true
});

function asMessage(cause: unknown) {
  return cause instanceof Error ? cause.message : "ไม่สามารถบันทึกข้อมูลได้";
}

function safeNumber(value: number, min: number, max: number) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function pageQuery(
  collection: "positions" | "assignments" | "personnel",
  unitId: string | null,
  legacy: boolean,
  load = true
) {
  return {
    queryKey: ["admin-organization", collection, "builder", "pages", legacy ? "legacy" : unitId],
    enabled: load && (legacy || Boolean(unitId)),
    initialPageParam: 0,
    queryFn: ({ pageParam }: { pageParam: number }) =>
      legacy
        ? getOrganizationCollection(collection, 100, pageParam)
        : getOrganizationCollection(collection, 100, pageParam, {
            includeTotal: true,
            unitContentId: unitId ?? undefined
          }),
    getNextPageParam: (lastPage: { nextOffset: number | null }) => lastPage.nextOffset ?? undefined
  };
}

/**
 * Phase 6 builder. Non-drag controls are first class: every field and ordering
 * value is editable with keyboard/touch. The Worker owns revisions, capacity
 * checks, referential integrity and the immutable audit boundary.
 */
export default function OrganizationBuilder({ units, allUnitsLoaded, canManage, onEditUnit, view = "legacy" }: Props) {
  const client = useQueryClient();
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(() =>
    view === "charts" ? ((units.find((unit) => !unit.parent_content_id) ?? units[0])?.content_id ?? null) : null
  );
  const [selectedUnitSnapshot, setSelectedUnitSnapshot] = useState<OrganizationUnitListRow | null>(null);
  const [unitSearch, setUnitSearch] = useState("");
  const [unitSearchDebounced, setUnitSearchDebounced] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setUnitSearchDebounced(unitSearch.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [unitSearch]);
  const [personnelSearch, setPersonnelSearch] = useState("");
  const [personnelSearchDebounced, setPersonnelSearchDebounced] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setPersonnelSearchDebounced(personnelSearch.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [personnelSearch]);
  const [positionAutoOrder, setPositionAutoOrder] = useState(false);
  const [assignmentAutoOrder, setAssignmentAutoOrder] = useState(false);
  const [collapsedUnitIds, setCollapsedUnitIds] = useState<string[]>([]);
  // The nested RichTreeView is a navigation aid, not the horizontal chart canvas.
  // Keep it available on demand, but never make it the dominant chart default.
  const [mobileUnitPickerOpen, setMobileUnitPickerOpen] = useState(true);
  const [showUnitNavigator, setShowUnitNavigator] = useState(view !== "charts");
  const [positionEditing, setPositionEditing] = useState<OrganizationPositionRow | null>(null);
  const [positionForm, setPositionForm] = useState<PositionForm | null>(null);
  const [assignmentEditing, setAssignmentEditing] = useState<OrganizationAssignmentRow | null>(null);
  const [assignmentForm, setAssignmentForm] = useState<AssignmentForm | null>(null);
  const [movingAssignment, setMovingAssignment] = useState<OrganizationAssignmentRow | null>(null);
  const [movingPositionId, setMovingPositionId] = useState<string | null>(null);
  const [targetGroupLabel, setTargetGroupLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [notice, setNotice] = useState("");

  const legacy = view === "legacy";
  const searchedUnits = useQuery({
    queryKey: ["admin-organization", "units", "search", unitSearchDebounced],
    enabled: !legacy && unitSearchDebounced.length > 0,
    queryFn: () => getOrganizationCollection("units", 25, 0, { includeTotal: true, search: unitSearchDebounced })
  });
  const positionsQuery = useInfiniteQuery(pageQuery("positions", selectedUnitId, legacy));
  // The positions page reads only positions; assignment/personnel joins belong to the
  // assignments and chart pages, not every submenu destination.
  const assignmentsQuery = useInfiniteQuery(pageQuery("assignments", selectedUnitId, legacy, view !== "positions"));
  const personnelQuery = useInfiniteQuery(pageQuery("personnel", selectedUnitId, legacy, view !== "positions"));
  const personnelLookup = useQuery({
    queryKey: ["admin-organization", "personnel", "lookup", personnelSearchDebounced],
    enabled: assignmentForm !== null,
    queryFn: () =>
      getOrganizationCollection("personnel", 25, 0, { includeTotal: true, search: personnelSearchDebounced })
  });
  const positions = useMemo(
    () => (positionsQuery.data?.pages.flatMap((page) => page.items) ?? []) as OrganizationPositionRow[],
    [positionsQuery.data]
  );
  const assignments = useMemo(
    () => (assignmentsQuery.data?.pages.flatMap((page) => page.items) ?? []) as OrganizationAssignmentRow[],
    [assignmentsQuery.data]
  );
  const personnel = useMemo(
    () => (personnelQuery.data?.pages.flatMap((page) => page.items) ?? []) as OrganizationPersonnelRow[],
    [personnelQuery.data]
  );
  const hierarchy = useMemo(() => flattenOrganizationHierarchy(units), [units]);
  const treeItems = useMemo(() => organizationTreeItems(units), [units]);
  const expandedTreeIds = useMemo(
    () => hierarchy.map(({ unit }) => unit.content_id).filter((id) => !collapsedUnitIds.includes(id)),
    [hierarchy, collapsedUnitIds]
  );
  const selectedUnit =
    units.find((unit) => unit.content_id === selectedUnitId) ??
    (selectedUnitSnapshot?.content_id === selectedUnitId ? selectedUnitSnapshot : null);
  const visiblePositions = useMemo(
    () => positionsForUnit(positions, selectedUnit?.content_id ?? ""),
    [positions, selectedUnit?.content_id]
  );
  const positionGroups = useMemo(
    () => positionGroupsForUnit(positions, selectedUnit?.content_id ?? ""),
    [positions, selectedUnit?.content_id]
  );
  const canSortPositionLayout =
    canManage &&
    !busy &&
    !positionsQuery.isPending &&
    !positionsQuery.isError &&
    !positionsQuery.hasNextPage &&
    visiblePositions.length > 0 &&
    visiblePositions.length <= 500 &&
    positionGroups.length <= 100;
  const assignmentsByPosition = useMemo(() => {
    const result = new Map<string, OrganizationAssignmentRow[]>();
    for (const assignment of assignments) {
      const items = result.get(assignment.position_id) ?? [];
      items.push(assignment);
      result.set(assignment.position_id, items);
    }
    for (const items of result.values()) items.sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id));
    return result;
  }, [assignments]);
  const byPerson = useMemo(() => new Map(personnel.map((person) => [person.id, person])), [personnel]);
  const personnelOptions = useMemo(() => {
    const options = new Map(personnel.map((person) => [person.id, person]));
    for (const person of personnelLookup.data?.items ?? []) options.set(person.id, person);
    return [...options.values()];
  }, [personnel, personnelLookup.data]);
  const byUnit = useMemo(() => {
    const map = new Map(units.map((unit) => [unit.content_id, unit]));
    if (selectedUnit) map.set(selectedUnit.content_id, selectedUnit);
    return map;
  }, [units, selectedUnit]);

  async function refresh() {
    await invalidateOrganizationQueries(client);
  }

  function openPosition(row: OrganizationPositionRow | null) {
    if (!canManage || (!row && (!selectedUnit || positionsQuery.isPending || positionsQuery.isError))) return;
    setDialogError("");
    setError("");
    setPositionEditing(row);
    setPositionAutoOrder(!row);
    setPositionForm(
      row
        ? {
            unitContentId: row.unit_content_id,
            title: row.title,
            groupLabel: row.group_label,
            groupSortOrder: row.group_sort_order,
            sortOrder: row.sort_order,
            displayStyle: row.display_style,
            occupantLimit: row.occupant_limit
          }
        : emptyPosition(
            selectedUnit?.content_id ?? "",
            nextOrganizationSortOrder(
              visiblePositions.filter((position) => position.group_label === "" && position.group_sort_order === 0),
              (position) => position.sort_order
            )
          )
    );
  }

  function openAssignment(row: OrganizationAssignmentRow | null, positionId: string) {
    if (!canManage || (!row && (assignmentsQuery.isPending || assignmentsQuery.isError))) return;
    setDialogError("");
    setError("");
    setAssignmentEditing(row);
    setAssignmentAutoOrder(!row);
    setPersonnelSearch("");
    setAssignmentForm(
      row
        ? {
            personnelId: row.personnel_id,
            positionId: row.position_id,
            dutyDetail: row.duty_detail,
            sortOrder: row.sort_order,
            enabled: row.enabled === 1
          }
        : emptyAssignment(
            positionId,
            nextOrganizationSortOrder(assignmentsByPosition.get(positionId) ?? [], (item) => item.sort_order)
          )
    );
  }

  async function savePosition() {
    if (!canManage || !positionForm || busy) return;
    if (
      !positionForm.title.trim() ||
      !safeNumber(positionForm.sortOrder, 0, 1000000) ||
      !safeNumber(positionForm.groupSortOrder, 0, 1000000) ||
      (positionForm.occupantLimit !== null && !safeNumber(positionForm.occupantLimit, 1, 500))
    ) {
      setDialogError("ตรวจสอบชื่อตำแหน่งและตัวเลขลำดับ/จำนวนผู้ดำรงตำแหน่ง");
      return;
    }
    setBusy(true);
    setDialogError("");
    setNotice("");
    const wasEditing = Boolean(positionEditing);
    showBlockingLoading("กำลังบันทึกตำแหน่ง");
    try {
      if (positionEditing) {
        await updateOrganizationRecord("positions", positionEditing.id, positionEditing.revision, positionForm);
      } else {
        await createOrganizationRecord(
          "positions",
          positionAutoOrder ? { ...positionForm, sortOrder: undefined, autoSortOrder: true } : positionForm
        );
      }
    } catch (cause) {
      await appSwal.close();
      const stale = isAdminStaleRevisionError(cause);
      const message = stale
        ? "ตำแหน่งถูกเปลี่ยนแปลงโดยผู้ดูแลอื่น กรุณาคัดลอกข้อมูลที่แก้ไขไว้แล้วปิดฟอร์มเพื่อเปิดข้อมูลล่าสุด"
        : asMessage(cause);
      setDialogError(message);
      if (stale) {
        void refresh();
      }
      setBusy(false);
      await showErrorResult("บันทึกตำแหน่งไม่สำเร็จ", new Error(message), "กรุณาลองอีกครั้ง");
      return;
    }
    await refresh().catch(() => {
      setError("บันทึกสำเร็จแล้ว แต่โหลดตำแหน่งล่าสุดไม่สำเร็จ กรุณารีเฟรช");
    });
    setPositionForm(null);
    setPositionEditing(null);
    setNotice(wasEditing ? "แก้ไขตำแหน่งแล้ว" : "เพิ่มตำแหน่งของหน่วยงานแล้ว");
    setBusy(false);
    await appSwal.close();
    await showSuccessResult("บันทึกตำแหน่งสำเร็จ");
  }

  async function saveAssignment() {
    if (!canManage || !assignmentForm || busy) return;
    if (
      !assignmentForm.personnelId ||
      !assignmentForm.positionId ||
      !safeNumber(assignmentForm.sortOrder, 0, 1000000)
    ) {
      setDialogError("กรุณาระบุบุคลากร ตำแหน่ง และลำดับให้ถูกต้อง");
      return;
    }
    setBusy(true);
    setDialogError("");
    setNotice("");
    const wasEditing = Boolean(assignmentEditing);
    showBlockingLoading("กำลังบันทึกการมอบหมายหน้าที่");
    try {
      if (assignmentEditing) {
        await updateOrganizationRecord("assignments", assignmentEditing.id, assignmentEditing.revision, assignmentForm);
      } else {
        await createOrganizationRecord(
          "assignments",
          assignmentAutoOrder ? { ...assignmentForm, sortOrder: undefined, autoSortOrder: true } : assignmentForm
        );
      }
    } catch (cause) {
      await appSwal.close();
      const stale = isAdminStaleRevisionError(cause);
      const message = stale ? "หน้าที่ถูกเปลี่ยนแปลงโดยผู้ดูแลอื่น กรุณาคัดลอกข้อมูลที่แก้ไขไว้แล้วปิดฟอร์มเพื่อเปิดข้อมูลล่าสุด" : asMessage(cause);
      setDialogError(message);
      if (stale) {
        void refresh();
      }
      setBusy(false);
      await showErrorResult("บันทึกหน้าที่ไม่สำเร็จ", new Error(message), "กรุณาลองอีกครั้ง");
      return;
    }
    await refresh().catch(() => {
      setError("บันทึกสำเร็จแล้ว แต่โหลดการมอบหมายล่าสุดไม่สำเร็จ กรุณารีเฟรช");
    });
    setAssignmentForm(null);
    setAssignmentEditing(null);
    setNotice(wasEditing ? "แก้ไขการมอบหมายหน้าที่แล้ว" : "บันทึกการมอบหมายหน้าที่แล้ว");
    setBusy(false);
    await appSwal.close();
    await showSuccessResult("บันทึกหน้าที่สำเร็จ");
  }

  async function remove(kind: "positions" | "assignments", row: OrganizationPositionRow | OrganizationAssignmentRow) {
    if (!canManage || busy) return;
    const confirmed = await appSwal.fire({
      title: kind === "positions" ? "ลบตำแหน่งนี้?" : "ลบหน้าที่นี้?",
      text:
        kind === "positions"
          ? "ต้องนำการมอบหมายที่อ้างถึงตำแหน่งนี้ออกก่อน ระบบไม่ลบข้อมูลที่เชื่อมโยงอัตโนมัติ"
          : "การลบหน้าที่ไม่ลบประวัติบุคลากรจากทะเบียนกลาง",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "ยืนยันลบ",
      cancelButtonText: "ยกเลิก"
    });
    if (!confirmed.isConfirmed) return;
    setBusy(true);
    setError("");
    setNotice("");
    showBlockingLoading(kind === "positions" ? "กำลังลบตำแหน่ง" : "กำลังลบหน้าที่");
    try {
      await deleteOrganizationRecord(kind, row.id, row.revision);
    } catch (cause) {
      await appSwal.close();
      const message = isAdminStaleRevisionError(cause)
        ? "รายการถูกเปลี่ยนแปลงโดยผู้ดูแลอื่น กรุณาโหลดข้อมูลล่าสุดก่อนลบ"
        : asMessage(cause);
      setError(message);
      await refresh();
      setBusy(false);
      await showErrorResult("ลบรายการไม่สำเร็จ", new Error(message), "กรุณาลองอีกครั้ง");
      return;
    }
    await refresh().catch(() => {
      setError("ลบสำเร็จแล้ว แต่โหลดรายการล่าสุดไม่สำเร็จ กรุณารีเฟรช");
    });
    setNotice("ลบรายการแล้ว");
    setBusy(false);
    await appSwal.close();
    await showSuccessResult("ลบรายการสำเร็จ");
  }

  function openTransfer(assignment: OrganizationAssignmentRow) {
    if (!canManage || busy || assignmentsQuery.isPending || assignmentsQuery.hasNextPage || assignmentsQuery.isError) {
      setError("กรุณาโหลดหน้าที่ทั้งหมดในหน่วยงานนี้ก่อนย้ายการมอบหมาย");
      return;
    }
    setError("");
    setMovingAssignment(assignment);
  }

  async function confirmTransfer(position: OrganizationPositionRow, _targetUnit: OrganizationUnitListRow) {
    const assignment = movingAssignment;
    if (!canManage || busy || !assignment || assignment.position_id === position.id) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await transferOrganizationAssignment(assignment.id, assignment.revision, position.id);
    } catch (cause) {
      const stale =
        isAdminStaleRevisionError(cause) ||
        (cause instanceof Error &&
          cause.message === "assignment changed or recipient already assigned; refresh and retry");
      const missingRevision = cause instanceof CmsAuthError && cause.status === 428 && !cause.assurance;
      const mustReload = stale || missingRevision;
      let message = asMessage(cause);
      if (stale) message = "การมอบหมายถูกแก้ไขแล้วหรือมีผู้รับหน้าที่นี้อยู่ กรุณาตรวจสอบรายการล่าสุด";
      if (missingRevision) message = "ระบบไม่สามารถตรวจสอบ Revision ได้ กรุณาโหลดรายการล่าสุดก่อนย้าย";
      setError(message);
      if (mustReload) {
        // Release the MUI modal’s accessibility state before SweetAlert reads the page.
        flushSync(() => setMovingAssignment(null));
      }
      await refresh().catch(() => {});
      setBusy(false);
      if (mustReload) await showErrorResult("ย้ายการมอบหมายไม่สำเร็จ", new Error(message), "กรุณาลองอีกครั้ง");
      return;
    }
    flushSync(() => setMovingAssignment(null));
    await refresh().catch(() => setError("ย้ายแล้ว แต่โหลดรายการล่าสุดไม่สำเร็จ กรุณารีเฟรช"));
    setNotice("ย้ายการมอบหมายและบันทึกประวัติแล้ว");
    setBusy(false);
    await showSuccessResult("ย้ายการมอบหมายสำเร็จ");
  }

  async function saveReorder(
    collection: "positions" | "assignments",
    scopeId: string,
    rows: readonly (OrganizationPositionRow | OrganizationAssignmentRow)[],
    groupLabel = "",
    groupSortOrder = 0
  ) {
    if (!canManage || busy || rows.length < 2 || rows.length > 500) return;
    setBusy(true);
    setError("");
    setNotice("");
    showBlockingLoading("กำลังจัดลำดับรายการ");
    try {
      await reorderOrganizationRecords(
        collection,
        scopeId,
        rows.map((row) => ({ id: row.id, revision: row.revision })),
        groupLabel,
        groupSortOrder
      );
    } catch (cause) {
      await appSwal.close();
      const message = isAdminStaleRevisionError(cause)
        ? "รายการถูกเปลี่ยนโดยผู้ดูแลอื่น กรุณาโหลดข้อมูลล่าสุดก่อนจัดลำดับ"
        : asMessage(cause);
      setError(message);
      await refresh();
      setBusy(false);
      await showErrorResult("จัดลำดับไม่สำเร็จ", new Error(message), "กรุณาลองอีกครั้ง");
      return;
    }
    await refresh().catch(() => {
      setError("จัดลำดับสำเร็จแล้ว แต่โหลดรายการล่าสุดไม่สำเร็จ กรุณารีเฟรช");
    });
    setNotice("จัดลำดับและบันทึกเรียบร้อยแล้ว");
    setBusy(false);
    await appSwal.close();
    await showSuccessResult("จัดลำดับสำเร็จ");
  }

  async function savePositionLayout(
    groups: readonly { label: string; positions: readonly OrganizationPositionRow[] }[]
  ) {
    if (!canSortPositionLayout || !selectedUnitId) return;
    setBusy(true);
    setError("");
    setNotice("");
    showBlockingLoading("กำลังบันทึกผังกลุ่มตำแหน่ง");
    try {
      await saveOrganizationPositionLayout(
        selectedUnitId,
        groups.map((group) => ({
          label: group.label,
          items: group.positions.map((position) => ({ id: position.id, revision: position.revision }))
        }))
      );
    } catch (cause) {
      await appSwal.close();
      const message = isAdminStaleRevisionError(cause)
        ? "ผังกลุ่มหรือตำแหน่งถูกแก้ไขแล้ว กรุณาโหลดข้อมูลล่าสุดก่อนจัดลำดับ"
        : asMessage(cause);
      setError(message);
      await refresh().catch(() => {});
      setBusy(false);
      await showErrorResult("จัดผังตำแหน่งไม่สำเร็จ", new Error(message), "ตรวจสอบข้อมูลแล้วลองใหม่");
      return;
    }
    await refresh().catch(() => setError("บันทึกแล้ว แต่โหลดผังล่าสุดไม่สำเร็จ กรุณารีเฟรช"));
    setBusy(false);
    setNotice("บันทึกลำดับกลุ่มและตำแหน่งเรียบร้อยแล้ว");
    await appSwal.close();
    await showSuccessResult("จัดผังตำแหน่งสำเร็จ");
  }

  function openPositionGroupTransfer(positionId: string, preferredLabel?: string) {
    if (!canSortPositionLayout || !visiblePositions.some((position) => position.id === positionId)) return;
    const source = visiblePositions.find((position) => position.id === positionId);
    // Dropping into the source group must never silently default to a different destination.
    if (preferredLabel !== undefined && source?.group_label === preferredLabel) return;
    const eligible = positionGroups.filter((group) => group.label !== source?.group_label);
    if (!eligible.length) return;
    setMovingPositionId(positionId);
    setTargetGroupLabel(
      preferredLabel && eligible.some((group) => group.label === preferredLabel) ? preferredLabel : eligible[0]!.label
    );
  }

  function confirmPositionGroupTransfer() {
    if (!movingPositionId || !canSortPositionLayout) return;
    const selected = visiblePositions.find((position) => position.id === movingPositionId);
    if (!selected || selected.group_label === targetGroupLabel) return;
    const updated = movePositionBetweenGroups(positionGroups, movingPositionId, targetGroupLabel);
    setMovingPositionId(null);
    void savePositionLayout(updated);
  }

  const pageControl = (
    label: string,
    query: typeof positionsQuery | typeof assignmentsQuery | typeof personnelQuery
  ) =>
    query.hasNextPage ? (
      <Button disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()} variant="outlined">
        {query.isFetchingNextPage ? "กำลังโหลด…" : "โหลด" + label + "เพิ่มเติม"}
      </Button>
    ) : null;

  const chartEditorReady =
    view === "charts" &&
    Boolean(selectedUnit) &&
    !positionsQuery.isPending &&
    !positionsQuery.hasNextPage &&
    !positionsQuery.isError;

  const unitContext = view === "charts" && selectedUnit && (
    <OrganizationUnitContextPreview
      selected={selectedUnit}
      units={units}
      allUnitsLoaded={allUnitsLoaded}
      showRevision={!chartEditorReady}
      onSelect={(unit) => {
        setSelectedUnitId(unit.content_id);
        setSelectedUnitSnapshot(unit);
        setError("");
      }}
    />
  );

  const unitPicker = (
    <Box sx={{ minWidth: 0 }}>
      {(view === "positions" || view === "assignments") && (
        <Button
          variant="outlined"
          aria-expanded={mobileUnitPickerOpen}
          aria-controls="organization-unit-picker"
          endIcon={<ExpandMoreIcon />}
          onClick={() => setMobileUnitPickerOpen((current) => !current)}
          sx={{
            display: { xs: "flex", md: "none" },
            width: "100%",
            mb: 1,
            justifyContent: "space-between",
            textAlign: "left"
          }}
        >
          {selectedUnit?.title ?? "เลือกหน่วยงาน"}
        </Button>
      )}
      <Box
        id="organization-unit-picker"
        sx={{
          display: view === "charts" || legacy || mobileUnitPickerOpen ? "block" : { xs: "none", md: "block" }
        }}
      >
        <Typography variant="h3" sx={{ ...organizationTypography.sectionHeading, fontSize: "1rem", mb: 1 }}>
          {view === "charts" ? "หน่วยงาน" : "ลำดับชั้นหน่วยงาน"}
        </Typography>
        {!legacy && (
          <Stack
            spacing={1}
            sx={{ mb: 1.25, display: view === "charts" && !showUnitNavigator && selectedUnit ? "none" : "flex" }}
          >
            <TextField
              sx={organizationSearchSx}
              label="ค้นหาหน่วยงานทั้งหมด"
              size="small"
              value={unitSearch}
              onChange={(event) => setUnitSearch(event.target.value)}
              slotProps={{ htmlInput: { maxLength: 160 } }}
              helperText="ค้นหาหน่วยงานได้จากรายการทั้งหมด"
            />
            {searchedUnits.isFetching && unitSearchDebounced && (
              <Typography variant="caption">กำลังค้นหาหน่วยงาน…</Typography>
            )}
            {searchedUnits.isError && <Alert severity="error">ค้นหาหน่วยงานไม่สำเร็จ</Alert>}
            {searchedUnits.data && unitSearchDebounced && (
              <Box component="nav" aria-label="ผลการค้นหาหน่วยงาน" sx={{ maxHeight: 240, overflowY: "auto" }}>
                <Typography variant="caption" color="text.secondary">
                  พบ {searchedUnits.data.total ?? searchedUnits.data.items.length} รายการ (แสดงสูงสุด 25)
                </Typography>
                {searchedUnits.data.items.map((unit) => (
                  <Button
                    key={unit.content_id}
                    size="small"
                    fullWidth
                    variant={selectedUnitId === unit.content_id ? "contained" : "text"}
                    sx={{ justifyContent: "flex-start", textAlign: "left", minHeight: 44 }}
                    onClick={() => {
                      setSelectedUnitId(unit.content_id);
                      setSelectedUnitSnapshot(unit);
                      setMobileUnitPickerOpen(false);
                      setError("");
                    }}
                  >
                    {unit.title}
                  </Button>
                ))}
              </Box>
            )}
          </Stack>
        )}
        {view === "charts" && (
          <Button
            size="small"
            variant="outlined"
            aria-expanded={showUnitNavigator}
            aria-controls="organization-vertical-navigator"
            onClick={() => setShowUnitNavigator((current) => !current)}
            sx={{ mb: 0.5, maxWidth: "100%", textAlign: "left" }}
          >
            {showUnitNavigator ? "ซ่อนรายการลำดับชั้น" : "เปิดรายการลำดับชั้น (สำหรับเลือกหน่วยงาน)"}
          </Button>
        )}
        {showUnitNavigator && (
          <Box
            id="organization-vertical-navigator"
            component="nav"
            aria-label="โครงสร้างหน่วยงาน"
            sx={{ maxHeight: 480, overflowY: "auto" }}
          >
            <RichTreeView
              items={treeItems}
              selectedItems={selectedUnitId}
              expandedItems={expandedTreeIds}
              aria-label="โครงสร้างหน่วยงาน"
              onExpandedItemsChange={(_event, expanded) => {
                setCollapsedUnitIds(
                  hierarchy.map(({ unit }) => unit.content_id).filter((id) => !expanded.includes(id))
                );
              }}
              onSelectedItemsChange={(_event, id) => {
                if (typeof id !== "string") return;
                setSelectedUnitId(id);
                setSelectedUnitSnapshot(units.find((unit) => unit.content_id === id) ?? null);
                setMobileUnitPickerOpen(false);
                setError("");
              }}
              sx={{ "& .MuiTreeItem-label": { ...organizationTypography.adminPrimary, whiteSpace: "normal" } }}
            />
          </Box>
        )}
      </Box>
    </Box>
  );

  return (
    <Card variant="outlined" sx={{ border: 0, bgcolor: "transparent" }}>
      <CardContent sx={{ p: 0, "&:last-child": { pb: 0 } }}>
        <Stack spacing={1.5}>
          {legacy && (
            <Box>
              <Typography variant="h2" sx={{ fontSize: "1.25rem" }}>
                ตัวจัดโครงสร้างองค์กร
              </Typography>
              <Typography color="text.secondary" variant="body2">
                เลือกฝ่าย งาน หรือแผนก แล้วกำหนดตำแหน่งและหน้าที่ของบุคลากรคนเดียวในหลายหน่วยงานได้
              </Typography>
            </Box>
          )}
          {error && (
            <Alert severity="error" role="alert">
              {error}
            </Alert>
          )}
          {notice && (
            <Alert severity="success" role="status">
              {notice}
            </Alert>
          )}
          {!allUnitsLoaded && (
            <Alert severity="warning">เลือกหน่วยงานที่ปรากฏได้ทันที หรือโหลดหน่วยงานเพิ่มเติมเพื่อค้นหาหน่วยงานอื่น</Alert>
          )}
          {(positionsQuery.isError || assignmentsQuery.isError || personnelQuery.isError) && (
            <Alert severity="error">โหลดข้อมูลตำแหน่ง/หน้าที่/บุคลากรไม่สำเร็จ กรุณารีเฟรช</Alert>
          )}
          {(!chartEditorReady || view !== "charts") && (
            <Box
              sx={{
                display: "grid",
                gap: 2.5,
                minWidth: 0,
                gridTemplateColumns:
                  view === "charts" ? "minmax(0,1fr)" : { xs: "minmax(0,1fr)", md: "minmax(184px,260px) minmax(0,1fr)" }
              }}
            >
              {!chartEditorReady && unitPicker}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Stack spacing={2}>
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ justifyContent: "space-between" }}>
                    <Typography variant="h3" sx={{ ...organizationTypography.sectionHeading, fontSize: "1rem" }}>
                      {selectedUnit
                        ? "ตำแหน่งใน " + selectedUnit.title
                        : view === "charts"
                          ? "ค้นหาหรือเปิดรายการหน่วยงานเพื่อจัดผัง"
                          : "เลือกหน่วยงานจากรายการลำดับชั้น"}
                    </Typography>
                    {selectedUnit && canManage && view !== "charts" && (
                      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
                        {onEditUnit && view === "legacy" && (
                          <Button variant="outlined" disabled={busy} onClick={() => onEditUnit(selectedUnit)}>
                            แก้ไขหน่วยงาน/ลำดับชั้น
                          </Button>
                        )}
                        {view !== "assignments" && (
                          <Button
                            variant="contained"
                            disabled={busy || positionsQuery.isPending || positionsQuery.isError}
                            onClick={() => openPosition(null)}
                          >
                            เพิ่มตำแหน่ง
                          </Button>
                        )}
                      </Stack>
                    )}
                  </Stack>
                  {selectedUnit && positionsQuery.isPending && <Typography role="status">กำลังโหลดตำแหน่ง…</Typography>}
                  {selectedUnit &&
                    visiblePositions.length === 0 &&
                    !positionsQuery.isPending &&
                    !positionsQuery.isError && (
                      <Alert severity="info">
                        {positionsQuery.hasNextPage
                          ? "ยังไม่พบตำแหน่งของหน่วยงานนี้ในรายการที่โหลด กรุณาโหลดหน้าถัดไป"
                          : "ยังไม่มีตำแหน่งในหน่วยงานนี้"}
                      </Alert>
                    )}
                  {view !== "charts" && (
                    <DragDropProvider
                      onDragEnd={({ operation, canceled }) => {
                        if (canceled || !operation.source || !canSortPositionLayout) return;
                        const source = operation.source;
                        const sourceId = String(source.id);
                        const targetId = String(operation.target?.id ?? "");
                        if (sourceId.startsWith("position-layout-group:")) {
                          // @dnd-kit may keep source.index unchanged when a sortable
                          // heading is dropped over another group's independent heading.
                          // Prefer the actual destination ID over the drag source index.
                          const destination = targetId.startsWith("position-group-order-target:")
                            ? Number(targetId.slice("position-group-order-target:".length))
                            : targetId.startsWith("position-layout-group:")
                              ? Number(targetId.slice("position-layout-group:".length))
                              : targetId.startsWith("position-group-target:")
                                ? Number(targetId.slice("position-group-target:".length))
                                : positionGroups.findIndex((group) =>
                                    group.positions.some((position) => position.id === targetId)
                                  );
                          const sourceIndex = Number(sourceId.slice("position-layout-group:".length));
                          const targetIndex = destination;
                          if (
                            sourceIndex < 0 ||
                            targetIndex < 0 ||
                            sourceIndex >= positionGroups.length ||
                            targetIndex >= positionGroups.length ||
                            sourceIndex === targetIndex
                          )
                            return;
                          void savePositionLayout(arrayMove(positionGroups, sourceIndex, targetIndex));
                          return;
                        }
                        if (!isSortable(source)) return;
                        const sourceGroup = positionGroups.find((group) =>
                          group.positions.some((position) => position.id === sourceId)
                        );
                        if (!sourceGroup) return;
                        if (targetId.startsWith("position-group-target:")) {
                          const targetIndex = Number(targetId.slice("position-group-target:".length));
                          const destination = positionGroups[targetIndex];
                          if (destination && destination !== sourceGroup) {
                            openPositionGroupTransfer(sourceId, destination.label);
                            return;
                          }
                        }
                        if (source.initialGroup !== source.group) return;
                        const from = sourceGroup.positions.findIndex((position) => position.id === sourceId);
                        const to =
                          source.index === source.initialIndex
                            ? sourceGroup.positions.findIndex((position) => position.id === targetId)
                            : source.index;
                        if (to < 0 || to >= sourceGroup.positions.length || from === to) return;
                        void savePositionLayout(
                          positionGroups.map((group) =>
                            group === sourceGroup
                              ? { ...group, positions: arrayMove(group.positions, from, to) }
                              : group
                          )
                        );
                      }}
                    >
                      {positionGroups.map((group, groupIndex) => (
                        <Box
                          key={group.label}
                          sx={{ py: 1, borderTop: 1, borderColor: "var(--rcat-color-border-strong)" }}
                        >
                          <Stack spacing={0.75}>
                            <OrganizationDraggableGroupHeading
                              id={"position-layout-group:" + groupIndex}
                              label={"กลุ่ม " + (group.label || "ไม่ระบุกลุ่ม")}
                              disabled={!canSortPositionLayout || positionGroups.length < 2}
                            >
                              {(handle) => (
                                <Stack
                                  direction="row"
                                  spacing={1}
                                  sx={{ alignItems: "center", justifyContent: "space-between" }}
                                >
                                  <Box sx={{ minWidth: 0 }}>
                                    <Typography sx={organizationTypography.adminPrimary}>
                                      {group.label || "ตำแหน่งไม่ระบุกลุ่ม"}
                                    </Typography>
                                    <Chip
                                      sx={organizationChipSx}
                                      size="small"
                                      variant="outlined"
                                      label={"กลุ่มลำดับ " + (groupIndex + 1)}
                                    />
                                  </Box>
                                  <Stack direction="row" sx={{ flexShrink: 0 }}>
                                    {handle}
                                    {canManage && (
                                      <>
                                        <IconButton
                                          aria-label="เลื่อนกลุ่มขึ้น"
                                          title="เลื่อนกลุ่มขึ้น"
                                          sx={{ width: 44, height: 44 }}
                                          disabled={!canSortPositionLayout || groupIndex === 0}
                                          onClick={() =>
                                            void savePositionLayout(
                                              arrayMove(positionGroups, groupIndex, groupIndex - 1)
                                            )
                                          }
                                        >
                                          <ArrowUpwardIcon fontSize="small" />
                                        </IconButton>
                                        <IconButton
                                          aria-label="เลื่อนกลุ่มลง"
                                          title="เลื่อนกลุ่มลง"
                                          sx={{ width: 44, height: 44 }}
                                          disabled={!canSortPositionLayout || groupIndex === positionGroups.length - 1}
                                          onClick={() =>
                                            void savePositionLayout(
                                              arrayMove(positionGroups, groupIndex, groupIndex + 1)
                                            )
                                          }
                                        >
                                          <ArrowDownwardIcon fontSize="small" />
                                        </IconButton>
                                      </>
                                    )}
                                  </Stack>
                                </Stack>
                              )}
                            </OrganizationDraggableGroupHeading>
                            {canManage && positionGroups.length > 1 && (
                              <OrganizationPositionGroupDropTarget
                                id={"position-group-order-target:" + groupIndex}
                                groupLabel={group.label}
                                groupOrder
                                disabled={!canSortPositionLayout}
                              />
                            )}
                            {group.positions.map((position) => {
                              const assigned = assignmentsByPosition.get(position.id) ?? [];
                              const siblings = group.positions;
                              return (
                                <OrganizationSortableRow
                                  key={position.id}
                                  id={position.id}
                                  index={siblings.findIndex((row) => row.id === position.id)}
                                  group={"position-layout-items:" + group.label}
                                  label={position.title}
                                  disabled={!canSortPositionLayout}
                                >
                                  {(positionHandle) => (
                                    <Box sx={{ borderTop: 1, borderColor: "divider", py: 0.75 }}>
                                      <Stack spacing={1}>
                                        <Stack
                                          direction={{ xs: "column", sm: "row" }}
                                          spacing={1}
                                          useFlexGap
                                          sx={{ flexWrap: "wrap", justifyContent: "space-between" }}
                                        >
                                          <Stack
                                            direction="row"
                                            spacing={0.5}
                                            sx={{ minWidth: 0, flex: { sm: "1 1 12rem" }, alignItems: "center" }}
                                          >
                                            {positionHandle}
                                            <Box sx={{ minWidth: 0 }}>
                                              <Typography sx={organizationTypography.adminPrimary}>
                                                {position.title}
                                              </Typography>
                                              <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap" }}>
                                                <Chip
                                                  sx={organizationChipSx}
                                                  size="small"
                                                  label={
                                                    "อันดับ " + (siblings.findIndex((row) => row.id === position.id) + 1)
                                                  }
                                                  variant="outlined"
                                                />
                                                {position.occupant_limit !== null &&
                                                  !assignmentsQuery.hasNextPage &&
                                                  !assignmentsQuery.isPending &&
                                                  !assignmentsQuery.isError && (
                                                    <Chip
                                                      sx={organizationChipSx}
                                                      size="small"
                                                      label={
                                                        "ผู้ดำรงตำแหน่ง " +
                                                        enabledDistinctOccupants(assignments, position.id) +
                                                        "/" +
                                                        position.occupant_limit
                                                      }
                                                      variant="outlined"
                                                    />
                                                  )}
                                              </Stack>
                                            </Box>
                                          </Stack>
                                          {canManage && (view === "legacy" || view === "positions") && (
                                            <Box
                                              sx={{
                                                display: "grid",
                                                gridTemplateColumns: { xs: "1fr 1fr", sm: "auto auto auto" },
                                                gap: 0.5,
                                                maxWidth: "100%"
                                              }}
                                            >
                                              <Button onClick={() => openPosition(position)} disabled={busy}>
                                                แก้ไขตำแหน่ง
                                              </Button>
                                              {positionGroups.length > 1 && (
                                                <Button
                                                  sx={{
                                                    gridRow: { xs: 2, sm: "auto" },
                                                    gridColumn: { xs: "1 / -1", sm: "auto" }
                                                  }}
                                                  onClick={() => openPositionGroupTransfer(position.id)}
                                                  disabled={!canSortPositionLayout}
                                                >
                                                  ย้ายตำแหน่งข้ามกลุ่ม
                                                </Button>
                                              )}
                                              <Button
                                                color="error"
                                                sx={{ color: "error.dark" }}
                                                onClick={() => void remove("positions", position)}
                                                disabled={busy}
                                              >
                                                ลบตำแหน่ง
                                              </Button>
                                            </Box>
                                          )}
                                        </Stack>
                                        <DragDropProvider
                                          onDragEnd={({ operation, canceled }) => {
                                            if (canceled || !isSortable(operation.source)) return;
                                            const source = operation.source;
                                            if (operation.target?.id === "transfer:" + position.id) {
                                              const assignment = assigned.find((item) => item.id === source.id);
                                              if (assignment) openTransfer(assignment);
                                              return;
                                            }
                                            if (
                                              source.initialIndex === source.index ||
                                              source.index < 0 ||
                                              source.index >= assigned.length
                                            )
                                              return;
                                            void saveReorder(
                                              "assignments",
                                              position.id,
                                              arrayMove(assigned, source.initialIndex, source.index)
                                            );
                                          }}
                                        >
                                          {assigned.map((assignment, index) => (
                                            <OrganizationSortableRow
                                              key={assignment.id}
                                              id={assignment.id}
                                              index={index}
                                              group={position.id}
                                              label={
                                                byPerson.get(assignment.personnel_id)?.display_name ?? assignment.id
                                              }
                                              disabled={!canManage || busy || Boolean(assignmentsQuery.hasNextPage)}
                                            >
                                              {(assignmentHandle) => (
                                                <Box
                                                  sx={{
                                                    ml: 1.25,
                                                    pl: 0.5,
                                                    py: 0.75,
                                                    borderTop: 1,
                                                    borderColor: "divider"
                                                  }}
                                                >
                                                  <Stack
                                                    direction={{ xs: "column", lg: "row" }}
                                                    spacing={1}
                                                    useFlexGap
                                                    sx={{ flexWrap: "wrap", justifyContent: "space-between" }}
                                                  >
                                                    <Stack
                                                      direction="row"
                                                      spacing={0.5}
                                                      sx={{
                                                        minWidth: 0,
                                                        flex: { lg: "1 1 12rem" },
                                                        alignItems: "center"
                                                      }}
                                                    >
                                                      {assignmentHandle}
                                                      <Box sx={{ minWidth: 0 }}>
                                                        <Typography sx={organizationTypography.adminPrimary}>
                                                          {byPerson.get(assignment.personnel_id)?.display_name ??
                                                            "บุคลากร " + assignment.personnel_id}
                                                        </Typography>
                                                        <Typography
                                                          color="text.secondary"
                                                          sx={organizationTypography.adminSecondary}
                                                        >
                                                          {assignment.duty_detail || "ยังไม่ระบุหน้าที่"} · ลำดับ {index + 1}
                                                          {assignment.enabled === 0 ? " · ปิดการแสดงผล" : ""}
                                                        </Typography>
                                                      </Box>
                                                    </Stack>
                                                    {canManage && (view === "legacy" || view === "assignments") && (
                                                      <Box
                                                        sx={{
                                                          display: "grid",
                                                          gridTemplateColumns: "1fr 1fr",
                                                          gap: 0.5,
                                                          maxWidth: "100%"
                                                        }}
                                                      >
                                                        <Button
                                                          disabled={busy}
                                                          onClick={() => openAssignment(assignment, position.id)}
                                                        >
                                                          แก้ไขหน้าที่
                                                        </Button>
                                                        <Button
                                                          color="error"
                                                          sx={{ color: "error.dark" }}
                                                          disabled={busy}
                                                          onClick={() => void remove("assignments", assignment)}
                                                        >
                                                          ลบหน้าที่
                                                        </Button>
                                                      </Box>
                                                    )}
                                                    {canManage && (view === "legacy" || view === "assignments") && (
                                                      <Button
                                                        size="small"
                                                        variant="outlined"
                                                        disabled={busy || Boolean(assignmentsQuery.hasNextPage)}
                                                        onClick={() => openTransfer(assignment)}
                                                        sx={{ minHeight: 44 }}
                                                      >
                                                        ย้ายตำแหน่งหรือหน่วยงาน
                                                      </Button>
                                                    )}
                                                  </Stack>
                                                </Box>
                                              )}
                                            </OrganizationSortableRow>
                                          ))}
                                          {canManage && assigned.length > 0 && (
                                            <OrganizationAssignmentTransferTarget
                                              id={"transfer:" + position.id}
                                              disabled={busy || Boolean(assignmentsQuery.hasNextPage)}
                                            />
                                          )}
                                        </DragDropProvider>
                                        {canManage && (view === "legacy" || view === "assignments") && (
                                          <Button
                                            variant="outlined"
                                            disabled={busy || assignmentsQuery.isPending || assignmentsQuery.isError}
                                            onClick={() => openAssignment(null, position.id)}
                                          >
                                            มอบหมายบุคลากร
                                          </Button>
                                        )}
                                      </Stack>
                                    </Box>
                                  )}
                                </OrganizationSortableRow>
                              );
                            })}
                            {canManage && positionGroups.length > 1 && (
                              <OrganizationPositionGroupDropTarget
                                id={"position-group-target:" + groupIndex}
                                groupLabel={group.label}
                                positions={group.positions}
                                disabled={!canSortPositionLayout}
                              />
                            )}
                          </Stack>
                        </Box>
                      ))}
                    </DragDropProvider>
                  )}
                </Stack>
              </Box>
            </Box>
          )}
          {!chartEditorReady && unitContext}
          {selectedUnit && (positionsQuery.isPending || positionsQuery.hasNextPage) && (
            <Alert severity="info">กรุณาโหลดรายการตำแหน่งให้ครบก่อนจัดผัง เพื่อป้องกันการบันทึกโครงสร้างที่มีข้อมูลไม่ครบ</Alert>
          )}
          {view === "charts" &&
            selectedUnit &&
            (assignmentsQuery.isPending ||
              personnelQuery.isPending ||
              assignmentsQuery.hasNextPage ||
              personnelQuery.hasNextPage ||
              assignmentsQuery.isError ||
              personnelQuery.isError) && (
              <Alert severity="warning" role="status">
                ตัวอย่างผังอาจแสดงบุคลากรไม่ครบ กรุณาโหลดรายการหน้าที่และบุคลากรทั้งหมดของหน่วยงานนี้
                หรือแก้ไขข้อผิดพลาดในการโหลดข้อมูลก่อนตรวจสอบ Preview
              </Alert>
            )}
          {(view === "legacy" || view === "charts") &&
            selectedUnit &&
            !positionsQuery.isPending &&
            !positionsQuery.hasNextPage &&
            !positionsQuery.isError && (
              <OrganizationChartLayoutEditor
                key={`${selectedUnit.content_id}:${selectedUnit.unit_revision}:${visiblePositions.length}`}
                unit={selectedUnit}
                positions={visiblePositions}
                assignments={assignments}
                personnel={personnel}
                canManage={canManage}
                allPositionsLoaded={!positionsQuery.hasNextPage && !positionsQuery.isPending && !positionsQuery.isError}
                showCardsPreview={view === "charts"}
                unitPicker={view === "charts" ? unitPicker : undefined}
                unitContext={unitContext}
                onSaved={refresh}
              />
            )}
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
            {pageControl("ตำแหน่ง", positionsQuery)}
            {view !== "positions" && pageControl("หน้าที่", assignmentsQuery)}
            {view !== "positions" && pageControl("บุคลากร", personnelQuery)}
            <Button onClick={() => void refresh()} disabled={busy}>
              รีเฟรชข้อมูล
            </Button>
          </Stack>
          {(positionsQuery.hasNextPage || assignmentsQuery.hasNextPage || personnelQuery.hasNextPage) && (
            <Alert severity="info">ข้อมูลยังไม่ครบ เพิ่มรายการได้ โปรดโหลดให้ครบก่อนตรวจผัง</Alert>
          )}
          <Dialog open={positionForm !== null} onClose={() => !busy && setPositionForm(null)} fullWidth maxWidth="sm">
            <DialogTitle>{positionEditing ? "แก้ไขตำแหน่ง" : "เพิ่มตำแหน่ง"}</DialogTitle>
            <DialogContent>
              {positionForm && (
                <Stack spacing={2} sx={{ mt: 1 }}>
                  {dialogError && <Alert severity="error">{dialogError}</Alert>}
                  <TextField
                    label="ชื่อตำแหน่ง"
                    required
                    fullWidth
                    value={positionForm.title}
                    disabled={busy}
                    onChange={(event) => setPositionForm({ ...positionForm, title: event.target.value })}
                  />
                  <TextField
                    label="กลุ่มตำแหน่ง"
                    fullWidth
                    value={positionForm.groupLabel}
                    disabled={busy}
                    onChange={(event) => {
                      const groupLabel = event.target.value;
                      const sortOrder = positionEditing
                        ? positionForm.sortOrder
                        : nextOrganizationSortOrder(
                            positions.filter(
                              (position) =>
                                position.unit_content_id === positionForm.unitContentId &&
                                position.group_label === groupLabel &&
                                position.group_sort_order === positionForm.groupSortOrder
                            ),
                            (position) => position.sort_order
                          );
                      setPositionForm({ ...positionForm, groupLabel, sortOrder });
                    }}
                  />
                  <Box
                    component="details"
                    sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1, p: 1.5 }}
                  >
                    <Box component="summary" sx={{ cursor: "pointer", fontWeight: 600 }}>
                      ตั้งค่าลำดับด้วยตัวเลข (ขั้นสูง)
                    </Box>
                    <Stack spacing={2} sx={{ mt: 2 }}>
                      <TextField
                        label="ลำดับกลุ่ม"
                        type="number"
                        fullWidth
                        value={positionForm.groupSortOrder}
                        disabled={busy}
                        onChange={(event) => {
                          const groupSortOrder = Number(event.target.value);
                          const sortOrder = positionEditing
                            ? positionForm.sortOrder
                            : nextOrganizationSortOrder(
                                positions.filter(
                                  (position) =>
                                    position.unit_content_id === positionForm.unitContentId &&
                                    position.group_label === positionForm.groupLabel &&
                                    position.group_sort_order === groupSortOrder
                                ),
                                (position) => position.sort_order
                              );
                          setPositionForm({ ...positionForm, groupSortOrder, sortOrder });
                        }}
                      />
                      <FormControlLabel
                        control={
                          <Checkbox
                            checked={positionAutoOrder}
                            disabled={busy || Boolean(positionEditing)}
                            onChange={(_, checked) => setPositionAutoOrder(checked)}
                          />
                        }
                        label="เพิ่มต่อท้ายอัตโนมัติ"
                      />
                      <TextField
                        label="ลำดับตำแหน่ง"
                        type="number"
                        fullWidth
                        value={positionAutoOrder ? "" : positionForm.sortOrder}
                        disabled={busy || positionAutoOrder}
                        helperText={positionAutoOrder ? "ระบบจะจัดลำดับเมื่อบันทึก" : "กรอก 0 สำหรับรายการแรก"}
                        onChange={(event) =>
                          setPositionForm({ ...positionForm, sortOrder: Number(event.target.value) })
                        }
                      />
                    </Stack>
                  </Box>
                  <TextField
                    label="รูปแบบแสดงผล"
                    fullWidth
                    value={positionForm.displayStyle}
                    disabled={busy}
                    onChange={(event) => setPositionForm({ ...positionForm, displayStyle: event.target.value })}
                  />
                  <TextField
                    label="จำนวนผู้ดำรงตำแหน่งสูงสุด (ว่าง = ไม่จำกัด)"
                    type="number"
                    fullWidth
                    value={positionForm.occupantLimit ?? ""}
                    disabled={busy}
                    onChange={(event) =>
                      setPositionForm({
                        ...positionForm,
                        occupantLimit: event.target.value === "" ? null : Number(event.target.value)
                      })
                    }
                  />
                  <Alert severity="info">
                    ลากการ์ดเพื่อจัดลำดับได้หลังบันทึก หรือใช้ตัวเลขในขั้นสูง ระบบกำหนดลำดับต่อท้ายให้อัตโนมัติเมื่อเพิ่มตำแหน่ง
                  </Alert>
                </Stack>
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setPositionForm(null)} disabled={busy}>
                ยกเลิก
              </Button>
              <Button variant="contained" onClick={() => void savePosition()} disabled={busy}>
                บันทึกตำแหน่ง
              </Button>
            </DialogActions>
          </Dialog>
          <Dialog
            open={assignmentForm !== null}
            onClose={() => !busy && setAssignmentForm(null)}
            fullWidth
            maxWidth="sm"
          >
            <DialogTitle>{assignmentEditing ? "แก้ไขการมอบหมาย" : "มอบหมายบุคลากร"}</DialogTitle>
            <DialogContent>
              {assignmentForm && (
                <Stack spacing={2} sx={{ mt: 1 }}>
                  {dialogError && <Alert severity="error">{dialogError}</Alert>}
                  <TextField
                    label="ค้นหาบุคลากรในทะเบียนกลาง"
                    value={personnelSearch}
                    onChange={(event) => setPersonnelSearch(event.target.value)}
                    size="small"
                    fullWidth
                    slotProps={{ htmlInput: { maxLength: 160 } }}
                    helperText="ค้นหาบุคลากรได้จากรายการทั้งหมด"
                  />
                  <TextField
                    label="บุคลากรจากทะเบียนกลาง"
                    select
                    fullWidth
                    required
                    disabled={busy}
                    value={assignmentForm.personnelId}
                    onChange={(event) => setAssignmentForm({ ...assignmentForm, personnelId: event.target.value })}
                  >
                    {assignmentForm.personnelId &&
                      !personnelOptions.some((person) => person.id === assignmentForm.personnelId) && (
                        <MenuItem value={assignmentForm.personnelId} disabled>
                          รหัสบุคลากร {assignmentForm.personnelId} (ยังไม่ได้โหลดข้อมูล)
                        </MenuItem>
                      )}
                    {personnelOptions.map((person) => (
                      <MenuItem key={person.id} value={person.id}>
                        {person.display_name}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    label="ตำแหน่ง (สามารถย้ายข้ามหน่วยงาน)"
                    select
                    fullWidth
                    required
                    disabled={busy}
                    value={assignmentForm.positionId}
                    onChange={(event) => {
                      const positionId = event.target.value;
                      const sortOrder = assignmentEditing
                        ? assignmentForm.sortOrder
                        : nextOrganizationSortOrder(
                            assignmentsByPosition.get(positionId) ?? [],
                            (item) => item.sort_order
                          );
                      setAssignmentForm({ ...assignmentForm, positionId, sortOrder });
                    }}
                  >
                    {assignmentForm.positionId && !positions.some((row) => row.id === assignmentForm.positionId) && (
                      <MenuItem value={assignmentForm.positionId} disabled>
                        รหัสตำแหน่ง {assignmentForm.positionId} (ยังไม่ได้โหลดข้อมูล)
                      </MenuItem>
                    )}
                    {positions.map((position) => (
                      <MenuItem key={position.id} value={position.id}>
                        {(byUnit.get(position.unit_content_id)?.title ?? position.unit_content_id) +
                          " / " +
                          position.title}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    label="รายละเอียดหน้าที่"
                    multiline
                    minRows={2}
                    fullWidth
                    disabled={busy}
                    value={assignmentForm.dutyDetail}
                    onChange={(event) => setAssignmentForm({ ...assignmentForm, dutyDetail: event.target.value })}
                  />
                  <Box
                    component="details"
                    sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1, p: 1.5 }}
                  >
                    <Box component="summary" sx={{ cursor: "pointer", fontWeight: 600 }}>
                      ตั้งค่าลำดับด้วยตัวเลข (ขั้นสูง)
                    </Box>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={assignmentAutoOrder}
                          disabled={busy || Boolean(assignmentEditing)}
                          onChange={(_, checked) => setAssignmentAutoOrder(checked)}
                        />
                      }
                      label="เพิ่มต่อท้ายอัตโนมัติ"
                    />
                    <TextField
                      label="ลำดับการแสดง"
                      type="number"
                      fullWidth
                      sx={{ mt: 2 }}
                      disabled={busy || assignmentAutoOrder}
                      value={assignmentAutoOrder ? "" : assignmentForm.sortOrder}
                      helperText={assignmentAutoOrder ? "ระบบจะจัดลำดับเมื่อบันทึก" : "ระบบแสดงอันดับเริ่มที่ 1"}
                      onChange={(event) =>
                        setAssignmentForm({ ...assignmentForm, sortOrder: Number(event.target.value) })
                      }
                    />
                  </Box>
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={assignmentForm.enabled}
                        disabled={busy}
                        onChange={(_, enabled) => setAssignmentForm({ ...assignmentForm, enabled })}
                      />
                    }
                    label="เปิดใช้งานการมอบหมายนี้"
                  />
                  <Alert severity="info">บันทึกบุคลากรคนเดิมซ้ำในหลายตำแหน่งหรือหลายหน้าที่ได้ โดยไม่สร้างทะเบียนบุคลากรซ้ำ</Alert>
                </Stack>
              )}
            </DialogContent>
            <DialogActions>
              <Button disabled={busy} onClick={() => setAssignmentForm(null)}>
                ยกเลิก
              </Button>
              <Button variant="contained" disabled={busy} onClick={() => void saveAssignment()}>
                บันทึกหน้าที่
              </Button>
            </DialogActions>
          </Dialog>
          <Dialog
            open={movingPositionId !== null}
            onClose={() => !busy && setMovingPositionId(null)}
            maxWidth="sm"
            fullWidth
            aria-labelledby="move-position-group-title"
          >
            <DialogTitle id="move-position-group-title">ย้ายตำแหน่งข้ามกลุ่ม</DialogTitle>
            <DialogContent>
              <Stack spacing={2} sx={{ mt: 1 }}>
                <Typography>
                  ตำแหน่ง: {visiblePositions.find((position) => position.id === movingPositionId)?.title ?? ""}
                </Typography>
                <Typography variant="body2">
                  กลุ่มเดิม:{" "}
                  {visiblePositions.find((position) => position.id === movingPositionId)?.group_label || "ไม่ระบุกลุ่ม"}
                </Typography>
                <TextField
                  select
                  label="กลุ่มปลายทาง"
                  value={targetGroupLabel}
                  disabled={busy}
                  onChange={(event) => setTargetGroupLabel(event.target.value)}
                >
                  {positionGroups
                    .filter(
                      (group) =>
                        group.label !==
                        visiblePositions.find((position) => position.id === movingPositionId)?.group_label
                    )
                    .map((group) => (
                      <MenuItem key={group.label} value={group.label}>
                        {group.label || "ไม่ระบุกลุ่ม"}
                      </MenuItem>
                    ))}
                </TextField>
                <Alert severity="info">
                  ระบบจะย้ายตำแหน่งและผู้ดำรงตำแหน่งเดิมไปอยู่ภายใต้กลุ่มที่เลือก โดยไม่แก้ข้อมูลบุคลากรหรือการมอบหมาย
                  เมื่อยืนยันแล้วจะบันทึกลำดับทั้งหน่วยงานพร้อมกัน
                </Alert>
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setMovingPositionId(null)} disabled={busy}>
                ยกเลิก
              </Button>
              <Button
                variant="contained"
                disabled={
                  !canSortPositionLayout ||
                  !positionGroups.some(
                    (group) =>
                      group.label === targetGroupLabel &&
                      !group.positions.some((position) => position.id === movingPositionId)
                  )
                }
                onClick={confirmPositionGroupTransfer}
              >
                ยืนยันย้ายตำแหน่ง
              </Button>
            </DialogActions>
          </Dialog>
          {movingAssignment && (
            <OrganizationAssignmentTransferDialog
              assignment={movingAssignment}
              sourcePosition={positions.find((item) => item.id === movingAssignment.position_id)}
              sourceUnit={selectedUnit}
              units={units}
              busy={busy}
              error={error}
              onClose={() => !busy && setMovingAssignment(null)}
              onTransfer={confirmTransfer}
            />
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
