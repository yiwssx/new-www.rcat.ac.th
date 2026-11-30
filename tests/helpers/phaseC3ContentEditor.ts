import { expect, type Page } from "@playwright/test";

interface PhaseC3ContentInput {
  title: string;
  slug: string;
  facebookUrl: string;
}

// The primary "เพิ่มเนื้อหา" action is a full-page link. C3 uses the
// supported quick-editor dialog, without bypassing authorization or confirmation.
export async function preparePhaseC3ContentConfirmation(page: Page, input: PhaseC3ContentInput) {
  await expect(page.getByRole("heading", { name: "เนื้อหา", exact: true })).toBeVisible();
  const quickCreate = page.getByRole("button", { name: "เปิดแบบด่วน", exact: true });
  await expect(quickCreate).toBeVisible();
  await expect(quickCreate).toBeEnabled();
  await quickCreate.click();

  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("heading", { name: /^เพิ่มเนื้อหาใหม่(?:\s|$)/ })).toBeVisible();
  await editor.getByRole("textbox", { name: "ชื่อเรื่อง", exact: true }).fill(input.title);
  await editor.getByRole("textbox", { name: "ลิงก์ถาวรของเนื้อหา", exact: true }).fill(input.slug);
  await editor.getByRole("textbox", { name: "ผู้รับผิดชอบ", exact: true }).fill("Phase C3 Disposable QA");
  await editor
    .getByRole("textbox", { name: "สรุปย่อ", exact: true })
    .fill("Disposable authenticated field verification; safe to delete.");
  await editor.getByRole("combobox", { name: "เทมเพลต", exact: true }).click();
  await page.getByRole("option", { name: "Facebook Embed", exact: true }).click();
  await editor.getByRole("textbox", { name: "URL หลัก", exact: true }).fill(input.facebookUrl);
  await editor.getByRole("button", { name: "ดำเนินการต่อ", exact: true }).click();

  await expect(editor.getByRole("heading", { name: "สร้างเนื้อหา?", exact: true })).toBeVisible();
  return editor;
}
