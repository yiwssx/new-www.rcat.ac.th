import { expect, it } from "vitest";
import {
  civilService,
  educationService,
  employmentStatuses,
  emptyPersonnelProfile,
  isPersonnelProfile,
  rankChoices
} from "./personnelProfile";
const verified = (value: string) => ({ state: "verified" as const, value });
it.each(employmentStatuses)("records %s without guessing group, title, rank or level", (status) => {
  const p = { ...emptyPersonnelProfile(), legalEmploymentStatus: verified(status) };
  expect(isPersonnelProfile(p)).toBe(true);
  expect(isPersonnelProfile({ ...p, publish: true })).toBe(false);
  expect(isPersonnelProfile({ ...p, organizationRole: "A" })).toBe(false);
  expect(
    isPersonnelProfile({ ...p, formalPosition: verified("ตำแหน่งตามสัญญา"), academicRank: verified("ครูชำนาญการ") })
  ).toBe(false);
});
it.each(["ครู", "ผู้อำนวยการสถานศึกษา", "รองผู้อำนวยการสถานศึกษา", "ศึกษานิเทศก์"])(
  "distinguishes full rank from level and confirmed absence for %s",
  (position) => {
    const p = {
      ...emptyPersonnelProfile(),
      legalEmploymentStatus: verified(educationService),
      formalPosition: verified(position)
    };
    expect(isPersonnelProfile({ ...p, academicRank: verified(rankChoices(position)[0]) })).toBe(true);
    expect(isPersonnelProfile({ ...p, academicRank: verified("ชำนาญการ") })).toBe(false);
    expect(isPersonnelProfile({ ...p, academicRank: { state: "none_confirmed", value: null } })).toBe(true);
    expect(isPersonnelProfile({ ...p, positionLevel: verified("ชำนาญการ") })).toBe(false);
  }
);
it("keeps civil service level separate and rejects malformed/extra facts", () => {
  const p = {
    ...emptyPersonnelProfile(),
    legalEmploymentStatus: verified(civilService),
    formalPosition: verified("นักจัดการงานทั่วไป"),
    positionLevel: verified("ปฏิบัติการ"),
    academicRank: { state: "not_applicable", value: null },
    publish: true
  };
  expect(isPersonnelProfile(p)).toBe(true);
  for (const bad of [
    null,
    verified(" "),
    verified("<br>"),
    verified("x".repeat(161)),
    { state: "verified", value: null },
    { state: "unknown", value: "x" },
    { state: "none_confirmed", value: null },
    { state: "unknown", value: null, notes: "extra" }
  ])
    expect(isPersonnelProfile({ ...p, formalPosition: bad })).toBe(false);
});
