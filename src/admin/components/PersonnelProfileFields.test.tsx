import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { expect, it } from "vitest";
import { educationService, emptyPersonnelProfile, type PersonnelProfile } from "../../../shared/personnelProfile";
import PersonnelProfileFields from "./PersonnelProfileFields";
function Editor() {
  const [value, onChange] = useState<PersonnelProfile>();
  return <PersonnelProfileFields busy={false} value={value} onChange={onChange} />;
}
it("labels the Thai controls, clears dependent attestations and requires explicit re-publication", () => {
  render(<Editor />);
  fireEvent.click(screen.getByRole("button", { name: /แยกข้อมูล/ }));
  const change = (name: RegExp, value: string) =>
    fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });
  const publish = screen.getByRole("checkbox", { name: /อนุญาต/ });
  expect(publish).toBeDisabled();
  change(/^สถานะ • สถานะการจ้าง/, "verified");
  change(/^สถานะการจ้าง/, educationService);
  change(/^สถานะ • ตำแหน่ง/, "verified");
  const input = screen.getByRole("textbox", { name: /ตำแหน่งตาม/ });
  fireEvent.change(input, { target: { value: "ครู" } });
  change(/^สถานะ • วิทยฐานะ/, "verified");
  change(/^วิทยฐานะ/, "ครูชำนาญการ");
  fireEvent.click(publish);
  expect(publish).toBeChecked();
  fireEvent.change(input, { target: { value: "ครูผู้ช่วย" } });
  expect(publish).not.toBeChecked();
  expect(screen.getByRole("combobox", { name: /สถานะ • วิทยฐานะ/ })).toHaveValue("unknown");
  fireEvent.click(screen.getByRole("button", { name: /ยกเลิก/ }));
  expect(screen.queryByRole("checkbox")).toBeNull();
});
it("warns before reviewing a suspended profile", () => {
  render(<PersonnelProfileFields current={emptyPersonnelProfile()} reviewRequired busy onChange={() => {}} />);
  expect(screen.getByRole("alert")).toHaveTextContent("ระงับการเผยแพร่");
  expect(screen.getByRole("button")).toBeDisabled();
});
