/** #933. A current HR classification, independent of CMS roles and assignment titles.
 * No profile means the untouched legacy contract. No legal inference from legacy text. */
export const personnelFields = {
  legalEmploymentStatus: "สถานะการจ้างตามกฎหมาย",
  personnelGroup: "กลุ่มบุคลากร",
  formalPosition: "ตำแหน่งตามคำสั่งหรือสัญญา",
  academicRank: "วิทยฐานะ (ชื่อเต็ม)",
  positionLevel: "ระดับตำแหน่ง"
} as const;
export type PersonnelField = keyof typeof personnelFields;
export const fieldKeys = Object.keys(personnelFields) as PersonnelField[];
export const verificationStates = {
  unknown: "รอตรวจสอบ",
  not_applicable: "ไม่ใช้กับตำแหน่งนี้",
  none_confirmed: "ตรวจแล้วว่ายังไม่มี",
  verified: "ตรวจสอบแล้ว"
} as const;
export type VerificationState = keyof typeof verificationStates;
export interface PersonnelFact {
  state: VerificationState;
  value: string | null;
}
export type PersonnelProfile = Record<PersonnelField, PersonnelFact> & { publish: boolean };

export function emptyPersonnelProfile(): PersonnelProfile {
  const unknown = (): PersonnelFact => ({ state: "unknown", value: null });
  return {
    legalEmploymentStatus: unknown(),
    personnelGroup: unknown(),
    formalPosition: unknown(),
    academicRank: unknown(),
    positionLevel: unknown(),
    publish: false
  };
}

export const educationService = "ข้าราชการครูและบุคลากรทางการศึกษา";
export const civilService = "ข้าราชการพลเรือนสามัญ";
export const employmentStatuses = [
  educationService,
  civilService,
  "พนักงานราชการ",
  "ลูกจ้างประจำ",
  "ลูกจ้างชั่วคราว",
  "อื่น ๆ ตามหลักฐาน"
] as const;
export const personnelGroups = ["ครู", "บุคลากร", "ผู้บริหารสถานศึกษา"] as const;

// Teacher Personnel Act ss. 38–39. Other streams require their own evidence.
// Never substitute an abbreviated rank or use a job level as a rank.
export function rankChoices(position: string | null) {
  const grades = ["ชำนาญการ", "ชำนาญการพิเศษ", "เชี่ยวชาญ", "เชี่ยวชาญพิเศษ"];
  switch (position) {
    case "ครู":
    case "ศึกษานิเทศก์":
      return grades.map((g) => position + g);
    case "ผู้อำนวยการสถานศึกษา":
      return grades.map((g) => "ผู้อำนวยการ" + g);
    case "รองผู้อำนวยการสถานศึกษา":
      return grades.slice(0, 3).map((g) => "รองผู้อำนวยการ" + g);
    default:
      return [];
  }
}
export function profileChoices(key: PersonnelField, p: PersonnelProfile): readonly string[] | undefined {
  if (key === "legalEmploymentStatus") return employmentStatuses;
  if (key === "personnelGroup") return personnelGroups;
  if (key === "academicRank")
    return p.legalEmploymentStatus.value === educationService ? rankChoices(p.formalPosition.value) : [];
  if (key === "positionLevel") {
    const regime = p.legalEmploymentStatus.value;
    if (!p.formalPosition.value || !regime) return [];
    if (regime === "ลูกจ้างประจำ") return undefined;
    if (regime !== civilService && regime !== educationService) return [];
    if (
      regime === educationService &&
      (p.formalPosition.value === "ครูผู้ช่วย" || rankChoices(p.formalPosition.value).length)
    )
      return [];
    return [
      "ปฏิบัติงาน",
      "ชำนาญงาน",
      "อาวุโส",
      "ทักษะพิเศษ",
      "ปฏิบัติการ",
      "ชำนาญการ",
      "ชำนาญการพิเศษ",
      "เชี่ยวชาญ",
      "เชี่ยวชาญพิเศษ",
      "ต้น",
      "สูง"
    ];
  }
  return undefined;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function isPersonnelProfile(value: unknown): value is PersonnelProfile {
  if (!record(value) || typeof value.publish !== "boolean" || Object.keys(value).length !== fieldKeys.length + 1)
    return false;
  for (const key of fieldKeys) {
    const fact = value[key];
    if (
      !record(fact) ||
      Object.keys(fact).length !== 2 ||
      !Object.prototype.hasOwnProperty.call(fact, "value") ||
      typeof fact.state !== "string" ||
      !Object.prototype.hasOwnProperty.call(verificationStates, fact.state)
    )
      return false;
    if (fact.state === "verified") {
      if (
        typeof fact.value !== "string" ||
        !fact.value ||
        fact.value.trim() !== fact.value ||
        fact.value.length > 160 ||
        /[<>\p{Cc}\p{Cf}]/u.test(fact.value)
      )
        return false;
    } else if (fact.value !== null) return false;
  }
  const p = value as PersonnelProfile;
  for (const key of fieldKeys) {
    const fact = p[key];
    const choices = profileChoices(key, p);
    if (fact.value && choices && !choices.includes(fact.value)) return false;
    if (
      fact.state === "none_confirmed" &&
      ((key !== "academicRank" && key !== "positionLevel") || choices?.length === 0)
    )
      return false;
  }
  if (p.legalEmploymentStatus.state === "not_applicable" || p.personnelGroup.state === "not_applicable") return false;
  if (p.academicRank.state === "not_applicable" && profileChoices("academicRank", p)?.length) return false;
  return !p.publish || Boolean(p.formalPosition.value || p.personnelGroup.value);
}
