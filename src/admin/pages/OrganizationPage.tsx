import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {
  organizationChipSx,
  organizationSearchSx,
  organizationTypography
} from "../../features/public-organization/typography";
import AssignmentIndOutlinedIcon from "@mui/icons-material/AssignmentIndOutlined";
import BadgeOutlinedIcon from "@mui/icons-material/BadgeOutlined";
import BusinessOutlinedIcon from "@mui/icons-material/BusinessOutlined";
import CorporateFareOutlinedIcon from "@mui/icons-material/CorporateFareOutlined";
import HubOutlinedIcon from "@mui/icons-material/HubOutlined";
import WorkOutlineOutlinedIcon from "@mui/icons-material/WorkOutlineOutlined";
import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import RefreshOutlinedIcon from "@mui/icons-material/RefreshOutlined";
import { useAuth } from "../../context/authSessionContext";
import { hasCmsCapability } from "../../features/cms-auth";
import {
  createOrganizationRecord,
  getOrganizationCollection,
  deleteOrganizationRecord,
  invalidateOrganizationQueries,
  organizationCollectionQueryOptions,
  updateOrganizationRecord,
  type OrganizationUnitListRow,
  type OrganizationUnitWrite
} from "../../features/organization-admin";
import { isAdminStaleRevisionError } from "../../features/admin-write/errors";
import { appSwal, showBlockingLoading, showErrorResult, showSuccessResult } from "../../utils/swal";
import OrganizationUnitEditorDialog from "../components/OrganizationUnitEditorDialog";
import OrganizationPersonnelDirectory from "../components/OrganizationPersonnelDirectory";
import OrganizationBuilder from "../components/OrganizationBuilder";
import { flattenOrganizationHierarchy } from "../components/organizationBuilderModel";
import { ORGANIZATION_KIND_LABELS, ORGANIZATION_STATUS_LABELS } from "./organizationEditorModel";

function humanError(error: unknown) {
  return error instanceof Error ? error.message : "เกิดข้อผิดพลาดในการบันทึก กรุณาลองอีกครั้ง";
}

export type OrganizationManagementView =
  "overview" | "units" | "personnel" | "positions" | "assignments" | "charts" | "legacy";

const organizationPageHeadings: Record<
  OrganizationManagementView,
  { title: string; description: string; icon: ReactNode }
> = {
  overview: {
    title: "ภาพรวมองค์กร",
    description: "สรุปจำนวนหน่วยงาน บุคลากร ตำแหน่ง และหน้าที่ที่บันทึกในระบบ",
    icon: <CorporateFareOutlinedIcon color="primary" />
  },
  units: {
    title: "จัดการหน่วยงาน",
    description: "เพิ่มหรือแก้ไขหน่วยงานและลำดับสังกัด โดยไม่กระทบทะเบียนบุคลากร",
    icon: <BusinessOutlinedIcon color="primary" />
  },
  personnel: {
    title: "ทะเบียนบุคลากร",
    description: "จัดการข้อมูลบุคลากรส่วนกลาง เพื่อใช้ร่วมกันได้ในหลายตำแหน่ง",
    icon: <BadgeOutlinedIcon color="primary" />
  },
  positions: {
    title: "จัดการตำแหน่ง",
    description: "เลือกหน่วยงานเพื่อเพิ่ม แก้ไข และจัดลำดับตำแหน่ง",
    icon: <WorkOutlineOutlinedIcon color="primary" />
  },
  assignments: {
    title: "มอบหมายหน้าที่",
    description: "เชื่อมบุคลากรกับตำแหน่งและระบุหน้าที่ โดยไม่สร้างทะเบียนซ้ำ",
    icon: <AssignmentIndOutlinedIcon color="primary" />
  },
  charts: {
    title: "จัดผังองค์กร",
    description: "เลือกหน่วยงาน ตรวจตัวอย่าง และปรับระดับหรือสายบังคับบัญชาก่อนบันทึก",
    icon: <HubOutlinedIcon color="primary" />
  },
  legacy: {
    title: "ผังองค์กร",
    description: "ภาพรวมหน่วยงาน บุคลากร ตำแหน่ง และการมอบหมายหน้าที่",
    icon: <CorporateFareOutlinedIcon color="primary" />
  }
};

export default function OrganizationPage({ view = "legacy" }: { view?: OrganizationManagementView }) {
  const { capabilities, session } = useAuth();
  const canManage = hasCmsCapability(capabilities, "organization.manage");
  const canBrowseMedia = hasCmsCapability(capabilities, "media.read");
  const client = useQueryClient();
  const showUnits = view === "units" || view === "legacy";
  const showBuilder = view === "positions" || view === "assignments" || view === "charts" || view === "legacy";
  const showOverview = view === "overview" || view === "legacy";
  const needUnits = showUnits || showBuilder;
  const units = useInfiniteQuery({
    queryKey: ["admin-organization", "units", "pages"],
    enabled: needUnits,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => getOrganizationCollection("units", 100, pageParam),
    getNextPageParam: (lastPage) => lastPage.nextOffset ?? undefined
  });
  const unitsSummary = useQuery({ ...organizationCollectionQueryOptions("units", 1, true), enabled: showOverview });
  const personnel = useQuery({ ...organizationCollectionQueryOptions("personnel", 1, true), enabled: showOverview });
  const positions = useQuery({ ...organizationCollectionQueryOptions("positions", 1, true), enabled: showOverview });
  const assignments = useQuery({
    ...organizationCollectionQueryOptions("assignments", 1, true),
    enabled: showOverview
  });
  const rows = useMemo(() => units.data?.pages.flatMap((page) => page.items) ?? [], [units.data]);
  const collections = [
    { label: "หน่วยงาน", query: unitsSummary },
    { label: "บุคลากร", query: personnel },
    { label: "ตำแหน่ง", query: positions },
    { label: "การมอบหมายหน้าที่", query: assignments }
  ];

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const searchedUnits = useInfiniteQuery({
    queryKey: ["admin-organization", "units", "server-search", debouncedSearch],
    enabled: view === "units" && debouncedSearch.length > 0,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      getOrganizationCollection("units", 100, pageParam, { includeTotal: true, search: debouncedSearch }),
    getNextPageParam: (lastPage) => lastPage.nextOffset ?? undefined
  });
  const serverSearching = view === "units" && search.trim().length > 0;
  const searchReady = search.trim() === debouncedSearch;
  const searchPending = serverSearching && (!searchReady || searchedUnits.isPending);
  const activeUnitList = serverSearching ? searchedUnits : units;
  const [editing, setEditing] = useState<OrganizationUnitListRow | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [error, setError] = useState("");
  const [editorError, setEditorError] = useState("");
  const [success, setSuccess] = useState("");
  const filtered = useMemo(() => {
    if (serverSearching) {
      return searchReady ? (searchedUnits.data?.pages.flatMap((page) => page.items) ?? []) : [];
    }
    const term = search.trim().toLocaleLowerCase("th");
    return rows
      .filter(
        (unit) => !term || [unit.title, unit.slug, unit.unit_kind].some((s) => s.toLocaleLowerCase("th").includes(term))
      )
      .sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, "th"));
  }, [rows, search, serverSearching, searchReady, searchedUnits.data]);
  const visibleUnits = useMemo(
    () => (serverSearching ? filtered.map((unit) => ({ unit, depth: 0 })) : flattenOrganizationHierarchy(filtered)),
    [filtered, serverSearching]
  );
  const summarizedTotal = collections.every(({ query }) => query.isSuccess && query.data.total !== undefined);
  const unitRanks = useMemo(() => {
    const ranks = new Map<string, number>();
    const counts = new Map<string, number>();
    for (const unit of [...rows].sort(
      (a, b) =>
        a.sort_order - b.sort_order || a.title.localeCompare(b.title, "th") || a.content_id.localeCompare(b.content_id)
    )) {
      const parent = unit.parent_content_id ?? "";
      const rank = (counts.get(parent) ?? 0) + 1;
      counts.set(parent, rank);
      ranks.set(unit.content_id, rank);
    }
    return ranks;
  }, [rows]);

  const saveMutation = useMutation({
    mutationFn: async (input: OrganizationUnitWrite) => {
      if (editing) {
        if (editing.content_revision !== editing.unit_revision) throw new Error("Revision ไม่ตรงกัน กรุณาโหลดข้อมูลใหม่");
        await updateOrganizationRecord("units", editing.content_id, editing.content_revision, input);
      } else {
        await createOrganizationRecord("units", input);
      }
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (unit: OrganizationUnitListRow) => {
      if (unit.content_revision !== unit.unit_revision) throw new Error("Revision ไม่ตรงกัน กรุณาโหลดข้อมูลใหม่");
      await deleteOrganizationRecord("units", unit.content_id, unit.content_revision);
    }
  });

  function startCreate() {
    if (!canManage || units.isPending || units.isError) return;
    setEditing(null);
    setEditorError("");
    setError("");
    setEditorOpen(true);
  }

  function startEdit(row: OrganizationUnitListRow) {
    if (!canManage) return;
    setEditing(row);
    setEditorError("");
    setError("");
    setEditorOpen(true);
  }

  async function handleSave(input: OrganizationUnitWrite) {
    if (!canManage || saveMutation.isPending) return;
    setEditorError("");
    setError("");
    setSuccess("");
    const wasEditing = Boolean(editing);
    showBlockingLoading("กำลังบันทึกหน่วยงาน");
    try {
      await saveMutation.mutateAsync(input);
    } catch (cause) {
      await appSwal.close();
      const stale = isAdminStaleRevisionError(cause);
      const message = stale
        ? "ข้อมูลหน่วยงานถูกเปลี่ยนโดยผู้อื่น กรุณาคัดลอกข้อมูลที่แก้ไขไว้แล้วปิดฟอร์มเพื่อเปิดข้อมูลล่าสุด"
        : humanError(cause);
      setEditorError(message);
      if (stale) {
        void invalidateOrganizationQueries(client);
      }
      await showErrorResult("บันทึกหน่วยงานไม่สำเร็จ", new Error(message), "กรุณาลองอีกครั้ง");
      return;
    }
    await invalidateOrganizationQueries(client).catch(() => {
      setError("บันทึกสำเร็จแล้ว แต่โหลดรายการหน่วยงานล่าสุดไม่สำเร็จ กรุณารีเฟรช");
    });
    setEditorOpen(false);
    setEditing(null);
    setSuccess(wasEditing ? "บันทึกการแก้ไขหน่วยงานแล้ว" : "เพิ่มหน่วยงานเรียบร้อยแล้ว");
    await appSwal.close();
    await showSuccessResult("บันทึกหน่วยงานสำเร็จ", wasEditing ? "บันทึกการแก้ไขหน่วยงานแล้ว" : "เพิ่มหน่วยงานในระบบแล้ว");
  }

  async function handleDelete(unit: OrganizationUnitListRow) {
    if (!canManage || deleteMutation.isPending) return;
    const confirmation = await appSwal.fire({
      title: "ลบหน่วยงานนี้?",
      text: `ต้องการลบ "${unit.title}" หรือไม่? หากมีหน่วยงานลูกหรือตำแหน่งที่เชื่อมอยู่ ระบบจะไม่อนุญาตให้ลบ`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "ยืนยันลบ",
      cancelButtonText: "ยกเลิก"
    });
    if (!confirmation.isConfirmed) return;
    setError("");
    setSuccess("");
    showBlockingLoading("กำลังลบหน่วยงาน");
    try {
      await deleteMutation.mutateAsync(unit);
    } catch (cause) {
      await appSwal.close();
      const message = isAdminStaleRevisionError(cause)
        ? "ข้อมูลหน่วยงานเปลี่ยนแปลงแล้ว กรุณาตรวจสอบข้อมูลล่าสุดก่อนลบ"
        : humanError(cause);
      setError(message);
      await invalidateOrganizationQueries(client);
      await showErrorResult("ลบหน่วยงานไม่สำเร็จ", new Error(message), "กรุณาลองอีกครั้ง");
      return;
    }
    await invalidateOrganizationQueries(client).catch(() => {
      setError("ลบสำเร็จแล้ว แต่โหลดรายการล่าสุดไม่สำเร็จ กรุณารีเฟรช");
    });
    setSuccess("ลบหน่วยงานแล้ว");
    await appSwal.close();
    await showSuccessResult("ลบหน่วยงานสำเร็จ");
  }

  return (
    <Stack spacing={1.75} sx={{ width: "100%", minWidth: 0 }}>
      <Box sx={{ borderBottom: 2, borderColor: "primary.main", pb: 1.25 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          {organizationPageHeadings[view].icon}
          <Typography variant="h1" sx={{ fontSize: { xs: "1.5rem", md: "2rem" } }}>
            {organizationPageHeadings[view].title}
          </Typography>
        </Stack>
        {view !== "overview" && view !== "units" && view !== "personnel" && (
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {organizationPageHeadings[view].description}
          </Typography>
        )}
      </Box>
      {!canManage && <Alert severity="info">บัญชีนี้มีสิทธิ์อ่านข้อมูลผังองค์กร แต่ไม่สามารถเปลี่ยนแปลงข้อมูลได้</Alert>}
      {error && (
        <Alert severity="error" role="alert">
          {error}
        </Alert>
      )}
      {success && (
        <Alert severity="success" role="status">
          {success}
        </Alert>
      )}
      {showOverview && (
        <Stack spacing={1}>
          {summarizedTotal && (
            <Typography variant="body2" color="text.secondary">
              จำนวนทั้งหมดในระบบ
            </Typography>
          )}
          <Box
            data-organization-overview
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "repeat(2,minmax(0,1fr))", lg: "repeat(4,minmax(0,1fr))" },
              gap: "1px",
              bgcolor: "divider",
              border: 1,
              borderColor: "divider",
              borderRadius: 1,
              overflow: "hidden"
            }}
          >
            {collections.map(({ label, query }) => (
              <Box key={label} sx={{ bgcolor: "background.paper", p: 1.75, minWidth: 0 }}>
                {query.isSuccess && (
                  <Typography
                    component="p"
                    sx={{ fontSize: "1.5rem", lineHeight: 1.4, color: "primary.main", fontWeight: 600 }}
                  >
                    {query.data.total ?? query.data.items.length}
                  </Typography>
                )}
                <Typography color="text.secondary" sx={organizationTypography.adminPrimary}>
                  {label}
                </Typography>
                {query.isPending && <Typography role="status">กำลังโหลด…</Typography>}
                {query.isError && (
                  <Stack spacing={0.5} sx={{ alignItems: "flex-start" }}>
                    <Typography role="alert" sx={{ color: "error.dark" }}>
                      โหลดจำนวนไม่สำเร็จ
                    </Typography>
                    <Button onClick={() => void query.refetch()} disabled={query.isFetching} sx={{ minHeight: 44 }}>
                      ลองโหลด{label}อีกครั้ง
                    </Button>
                  </Stack>
                )}
                {query.isSuccess && !summarizedTotal && (
                  <Typography variant="caption" color="text.secondary">
                    {query.data.total === undefined ? "จำนวนรายการที่โหลด" : "จำนวนทั้งหมดในระบบ"}
                  </Typography>
                )}
              </Box>
            ))}
          </Box>
        </Stack>
      )}
      {showUnits && (
        <Card variant="outlined" sx={{ border: 0, bgcolor: "transparent" }}>
          <CardContent sx={{ p: 0, "&:last-child": { pb: 0 } }}>
            <Stack spacing={0.5}>
              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={2}
                useFlexGap
                sx={{ flexWrap: "wrap", justifyContent: "space-between", alignItems: { sm: "center" } }}
              >
                <TextField
                  sx={{ ...organizationSearchSx, flex: { sm: "1 1 17rem" } }}
                  label="ค้นหาชื่อ, Slug หรือประเภทหน่วยงาน"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  fullWidth
                  slotProps={{ htmlInput: { maxLength: 160 } }}
                />
                <Stack
                  direction="row"
                  spacing={1}
                  useFlexGap
                  sx={{ flexWrap: "wrap", justifyContent: "flex-end", flexShrink: 0 }}
                >
                  <Button
                    startIcon={<RefreshOutlinedIcon />}
                    onClick={() => void activeUnitList.refetch()}
                    disabled={activeUnitList.isFetching || (serverSearching && !searchReady)}
                  >
                    รีเฟรช
                  </Button>
                  {canManage && (
                    <Button
                      variant="contained"
                      startIcon={<AddOutlinedIcon />}
                      onClick={startCreate}
                      disabled={units.isPending || units.isError}
                    >
                      เพิ่มหน่วยงาน
                    </Button>
                  )}
                </Stack>
              </Stack>
              {units.hasNextPage && canManage && (
                <Alert severity="info">สามารถเพิ่มหน่วยงานได้ทันที ระบบจัดลำดับอัตโนมัติจากข้อมูลจริงบนเซิร์ฟเวอร์</Alert>
              )}
              {serverSearching && searchPending && <Typography role="status">กำลังค้นหาหน่วยงาน…</Typography>}
              {serverSearching && searchReady && searchedUnits.isLoadingError && (
                <Alert severity="error">ค้นหาหน่วยงานไม่สำเร็จ กรุณาลองอีกครั้ง</Alert>
              )}
              {!serverSearching && units.isPending && <Typography role="status">กำลังโหลดหน่วยงาน…</Typography>}
              {!serverSearching && units.isLoadingError && (
                <Alert severity="error">โหลดรายการหน่วยงานไม่สำเร็จ กรุณาลองใหม่</Alert>
              )}
              {!serverSearching && rows.length === 0 && !units.isPending && !units.isError && (
                <Alert severity="info">ยังไม่มีข้อมูลหน่วยงาน</Alert>
              )}
              {!searchPending &&
                !activeUnitList.isLoadingError &&
                (rows.length > 0 || serverSearching) &&
                filtered.length === 0 && <Typography color="text.secondary">ไม่พบหน่วยงานที่ตรงกับคำค้น</Typography>}
              {serverSearching && searchReady && searchedUnits.data?.pages[0]?.total !== undefined && (
                <Typography variant="body2" color="text.secondary">
                  พบ {searchedUnits.data.pages[0].total} หน่วยงานจากการค้นหาทั้งระบบ
                </Typography>
              )}
              {visibleUnits.map(({ unit, depth }) => (
                <Box
                  key={unit.content_id}
                  sx={{
                    borderTop: 1,
                    borderColor: "divider",
                    py: 1.25,
                    px: 1.5,
                    pl: 1.5 + Math.min(depth, 2),
                    bgcolor: "background.paper"
                  }}
                >
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    spacing={1.5}
                    sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
                        <Typography sx={organizationTypography.adminPrimary}>{unit.title}</Typography>
                        <Chip
                          sx={organizationChipSx}
                          size="small"
                          label={
                            ORGANIZATION_KIND_LABELS[unit.unit_kind as keyof typeof ORGANIZATION_KIND_LABELS] ??
                            unit.unit_kind
                          }
                          variant="outlined"
                        />
                        <Chip
                          sx={organizationChipSx}
                          size="small"
                          color={unit.status === "published" ? "success" : "default"}
                          label={ORGANIZATION_STATUS_LABELS[unit.status] ?? unit.status}
                        />
                      </Stack>
                      <Typography color="text.secondary" sx={{ ...organizationTypography.adminSecondary, mt: 0.5 }}>
                        /{unit.slug} · อันดับ{" "}
                        {serverSearching && !unitRanks.has(unit.content_id)
                          ? "—"
                          : (unitRanks.get(unit.content_id) ?? 1)}
                        {unit.parent_content_id
                          ? ` · อยู่ภายใต้ ${rows.find((item) => item.content_id === unit.parent_content_id)?.title ?? "หน่วยงานอื่น"}`
                          : ""}
                      </Typography>
                    </Box>
                    {canManage && (
                      <Stack direction="row" spacing={1}>
                        <Button
                          startIcon={<EditOutlinedIcon />}
                          onClick={() => startEdit(unit)}
                          disabled={saveMutation.isPending || deleteMutation.isPending}
                        >
                          แก้ไข
                        </Button>
                        <Button
                          startIcon={<DeleteOutlineOutlinedIcon />}
                          color="error"
                          sx={{ color: "error.dark" }}
                          onClick={() => void handleDelete(unit)}
                          disabled={saveMutation.isPending || deleteMutation.isPending}
                        >
                          ลบ
                        </Button>
                      </Stack>
                    )}
                  </Stack>
                </Box>
              ))}
              {serverSearching && searchReady && searchedUnits.hasNextPage && (
                <Button
                  variant="outlined"
                  onClick={() => void searchedUnits.fetchNextPage()}
                  disabled={searchedUnits.isFetchingNextPage}
                >
                  {searchedUnits.isFetchingNextPage ? "กำลังโหลดผลค้นหา…" : "โหลดผลค้นหาเพิ่มเติม"}
                </Button>
              )}
              {serverSearching && searchedUnits.isFetchNextPageError && (
                <Alert severity="error">โหลดผลค้นหาหน้าถัดไปไม่สำเร็จ กรุณาลองใหม่</Alert>
              )}
              {!serverSearching && units.hasNextPage && (
                <Button
                  variant="outlined"
                  onClick={() => void units.fetchNextPage()}
                  disabled={units.isFetchingNextPage}
                >
                  {units.isFetchingNextPage ? "กำลังโหลดเพิ่มเติม…" : "โหลดหน่วยงานเพิ่มเติม"}
                </Button>
              )}
              {units.isFetchNextPageError && <Alert severity="error">โหลดหน้าถัดไปไม่สำเร็จ กรุณาลองใหม่</Alert>}
            </Stack>
          </CardContent>
        </Card>
      )}
      {(view === "personnel" || view === "legacy") && (
        <OrganizationPersonnelDirectory
          canVerify={canManage && session?.user.role === "admin"}
          canManage={canManage}
          canBrowseMedia={canBrowseMedia}
        />
      )}
      {showBuilder && !showUnits && units.hasNextPage && (
        <Button variant="outlined" onClick={() => void units.fetchNextPage()} disabled={units.isFetchingNextPage}>
          {units.isFetchingNextPage ? "กำลังโหลดหน่วยงาน…" : "โหลดหน่วยงานเพิ่มเติม"}
        </Button>
      )}
      {showBuilder && !showUnits && units.isPending && <Typography role="status">กำลังโหลดหน่วยงาน…</Typography>}
      {showBuilder && !showUnits && units.isLoadingError && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => void units.refetch()} disabled={units.isFetching}>
              ลองอีกครั้ง
            </Button>
          }
        >
          โหลดรายการหน่วยงานไม่สำเร็จ
        </Alert>
      )}
      {showBuilder && !showUnits && units.isFetchNextPageError && (
        <Alert severity="error">โหลดหน่วยงานหน้าถัดไปไม่สำเร็จ</Alert>
      )}
      {showBuilder && !showUnits && units.isSuccess && rows.length === 0 && (
        <Alert severity="info">ยังไม่มีข้อมูลหน่วยงาน</Alert>
      )}
      {showBuilder && (
        <Box hidden={!showUnits && rows.length === 0} sx={{ minWidth: 0 }}>
          <OrganizationBuilder
            units={rows}
            allUnitsLoaded={!units.hasNextPage && units.isSuccess}
            canManage={canManage}
            onEditUnit={startEdit}
            view={view === "positions" || view === "assignments" || view === "charts" ? view : "legacy"}
          />
        </Box>
      )}
      {canManage && needUnits && editorOpen && (
        <OrganizationUnitEditorDialog
          open={editorOpen}
          initial={editing}
          units={rows}
          busy={saveMutation.isPending}
          error={editorError}
          onClose={() => {
            if (!saveMutation.isPending) {
              setEditorOpen(false);
              setEditing(null);
            }
          }}
          onSave={handleSave}
        />
      )}
    </Stack>
  );
}
