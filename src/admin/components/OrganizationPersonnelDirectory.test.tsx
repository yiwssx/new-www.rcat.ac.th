import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Dialog from "@mui/material/Dialog";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizationPersonnelRow } from "../../features/organization-admin/api";
import OrganizationPersonnelDirectory from "./OrganizationPersonnelDirectory";
import { showBlockingLoading, showErrorResult, showSuccessResult } from "../../utils/swal";

const api = vi.hoisted(() => ({
  getCollection: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn()
}));

vi.mock("../../features/organization-admin/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../features/organization-admin/api")>()),
  getOrganizationCollection: api.getCollection,
  createOrganizationRecord: api.create,
  updateOrganizationRecord: api.update,
  deleteOrganizationRecord: api.remove
}));

vi.mock("../../utils/swal", () => ({
  appSwal: { fire: vi.fn(async () => ({ isConfirmed: true })), close: vi.fn(async () => {}) },
  showBlockingLoading: vi.fn(),
  showSuccessResult: vi.fn(async () => {}),
  showErrorResult: vi.fn(async () => {})
}));

vi.mock("./RichTextMediaPickerDialog", () => ({
  default: ({
    onSelect,
    onClose
  }: {
    onSelect: (asset: { id: string; name: string }) => void;
    onClose: () => void;
  }) => (
    <Dialog open aria-label="Media Library test picker">
      <button type="button" onClick={() => onSelect({ id: "media-photo-1", name: "ภาพบุคลากร" })}>
        เลือกไฟล์ทดสอบ
      </button>
      <button type="button" onClick={onClose}>
        ปิดคลังสื่อ
      </button>
    </Dialog>
  )
}));

const person: OrganizationPersonnelRow = {
  id: "person-1",
  display_name: "บุคลากร ทดสอบ",
  personnel_type: "ครู",
  employment_position: "ครูชำนาญการ",
  education_qualifications: "",
  photo_media_id: null,
  public_email: "private@example.invalid",
  public_phone: "0990000000",
  show_public_email: 0,
  show_public_phone: 0,
  active: 1,
  revision: 3
};

function show(canManage = false, canBrowseMedia = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } }
  });
  return render(
    <QueryClientProvider client={client}>
      <OrganizationPersonnelDirectory canManage={canManage} canBrowseMedia={canBrowseMedia} />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getCollection.mockImplementation(async (_collection: string, _limit: number, offset: number) => ({
    items: offset ? [{ ...person, id: "person-2", display_name: "บุคลากร คนที่สอง" }] : [person],
    nextOffset: offset ? null : 1,
    maximumItems: 100,
    generatedAt: ""
  }));
  api.create.mockResolvedValue({ item: {} });
  api.update.mockResolvedValue({ item: {} });
  api.remove.mockResolvedValue({ id: person.id, deleted: true });
});

describe("Phase 5 canonical personnel directory", () => {
  it("hides private contact fields and all mutations for read-only users", async () => {
    show();
    expect(await screen.findByText("บุคลากร ทดสอบ")).toBeInTheDocument();
    expect(screen.queryByText("private@example.invalid")).not.toBeInTheDocument();
    expect(screen.queryByText("0990000000")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "เพิ่มบุคลากร" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "แก้ไข" })).not.toBeInTheDocument();
  });

  it("loads subsequent pages in a shared personnel directory", async () => {
    show();
    await screen.findByText("บุคลากร ทดสอบ");
    fireEvent.click(screen.getByRole("button", { name: "โหลดบุคลากรเพิ่มเติม" }));
    expect(await screen.findByText("บุคลากร คนที่สอง")).toBeInTheDocument();
    expect(api.getCollection).toHaveBeenCalledWith("personnel", 100, 1, { includeTotal: true, search: "" });
  });

  it("searches the canonical directory on the server rather than filtering only loaded rows", async () => {
    api.getCollection.mockImplementation(
      async (_collection: string, _limit: number, _offset: number, options: { search: string }) => ({
        items: options.search ? [{ ...person, id: "person-search", display_name: "ค้นพบจากเซิร์ฟเวอร์" }] : [person],
        nextOffset: null,
        total: 1,
        maximumItems: 100,
        generatedAt: ""
      })
    );
    show();
    fireEvent.change(screen.getByRole("textbox", { name: "ค้นหาบุคลากรทั้งหมด" }), { target: { value: "ค้นพบ" } });
    await waitFor(() =>
      expect(api.getCollection).toHaveBeenCalledWith("personnel", 100, 0, { includeTotal: true, search: "ค้นพบ" })
    );
    expect(await screen.findByText("ค้นพบจากเซิร์ฟเวอร์")).toBeInTheDocument();
  });

  it("distinguishes an empty search from an empty personnel registry", async () => {
    api.getCollection.mockImplementation(
      async (_collection: string, _limit: number, _offset: number, options: { search: string }) => ({
        items: options.search ? [] : [person],
        nextOffset: null,
        total: options.search ? 0 : 1,
        maximumItems: 100,
        generatedAt: ""
      })
    );
    show();
    await screen.findByText(person.display_name);
    fireEvent.change(screen.getByRole("textbox", { name: "ค้นหาบุคลากรทั้งหมด" }), {
      target: { value: "ไม่พบ" }
    });
    expect(await screen.findByText("ไม่พบบุคลากรที่ตรงกับคำค้น")).toBeInTheDocument();
    expect(screen.queryByText("ยังไม่มีบุคลากรในทะเบียนกลาง")).not.toBeInTheDocument();
  });

  it("reports whether another page remains without requesting it automatically", async () => {
    show();
    await screen.findByText(person.display_name);
    expect(screen.getByText(/ยังมีรายการเพิ่มเติม/)).toBeInTheDocument();
    expect(api.getCollection).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "โหลดบุคลากรเพิ่มเติม" }));
    expect(await screen.findByText(/ไม่มีหน้าถัดไป/)).toBeInTheDocument();
    expect(api.getCollection).toHaveBeenCalledTimes(2);
  });

  it("creates one canonical record with contact visibility disabled by default", async () => {
    show(true);
    fireEvent.click(await screen.findByRole("button", { name: "เพิ่มบุคลากร" }));
    fireEvent.change(screen.getByRole("textbox", { name: "ชื่อ-นามสกุล" }), { target: { value: "บุคลากร ใหม่" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกบุคลากร" }));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith(
        "personnel",
        expect.objectContaining({
          displayName: "บุคลากร ใหม่",
          photoMediaId: null,
          showPublicEmail: false,
          showPublicPhone: false,
          active: true
        })
      )
    );
  });

  it("edits the exact revision and reuses a selected existing Media Library image", async () => {
    show(true, true);
    fireEvent.click(await screen.findByRole("button", { name: "แก้ไข" }));
    fireEvent.click(screen.getByRole("button", { name: "เลือกรูปภาพ" }));
    fireEvent.click(await screen.findByRole("button", { name: "เลือกไฟล์ทดสอบ" }));
    fireEvent.click(screen.getByRole("button", { name: "บันทึกบุคลากร" }));
    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith(
        "personnel",
        "person-1",
        3,
        expect.objectContaining({ photoMediaId: "media-photo-1" })
      )
    );
  });

  it("deletes a canonical record only via confirmed revision-safe delete", async () => {
    show(true);
    fireEvent.click(await screen.findByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith("personnel", "person-1", 3));
  });
  it("requires acknowledgment after a successful personnel save", async () => {
    show(true);
    fireEvent.click(await screen.findByRole("button", { name: "เพิ่มบุคลากร" }));
    fireEvent.change(screen.getByRole("textbox", { name: "ชื่อ-นามสกุล" }), {
      target: { value: "บุคลากร ใหม่" }
    });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกบุคลากร" }));
    await waitFor(() => expect(showBlockingLoading).toHaveBeenCalledWith("กำลังบันทึกบุคลากร"));
    await waitFor(() => expect(showSuccessResult).toHaveBeenCalledWith("บันทึกบุคลากรสำเร็จ", expect.any(String)));
  });

  it("shows an error result without discarding entered personnel", async () => {
    api.create.mockRejectedValueOnce(new Error("cannot save"));
    show(true);
    fireEvent.click(await screen.findByRole("button", { name: "เพิ่มบุคลากร" }));
    fireEvent.change(screen.getByRole("textbox", { name: "ชื่อ-นามสกุล" }), {
      target: { value: "บุคลากร รอแก้ไข" }
    });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกบุคลากร" }));
    await waitFor(() =>
      expect(showErrorResult).toHaveBeenCalledWith("บันทึกบุคลากรไม่สำเร็จ", expect.any(Error), "กรุณาลองอีกครั้ง")
    );
    expect(screen.getByRole("textbox", { name: "ชื่อ-นามสกุล" })).toHaveValue("บุคลากร รอแก้ไข");
  });
});
