export const learningTitle = "ผู้ช่วยหัวหน้างานพัฒนาหลักสูตรและการจัดการเรียนรู้";
export function compositionCase(business: boolean) {
  const slug = business ? "rcat-2569-business" : "rcat-2569-academic-02";
  const positions = Array.from({ length: 18 }, (_, i) => ({
    id: "p" + i,
    unitContentId: "unit",
    title: i === 1 || i === 2 ? learningTitle : i === 0 ? "หัวหน้างาน" : "ผู้ประสานงาน",
    groupLabel: "",
    groupSortOrder: 0,
    sortOrder: i,
    displayStyle: "default",
    assignments: Array.from({ length: i === 4 ? 0 : i === 2 ? 2 : 1 }, (_, j) => ({
      id: "a" + i + "-" + j,
      sortOrder: j,
      dutyDetail: "",
      person: {
        id: "member" + i + "-" + j,
        displayName:
          i === 1
            ? "นางสาว ตัวอย่าง พัฒนาการ"
            : i === 2 && !j
              ? "บุคลากรสมมติ ศูนย์วิจัยเพื่อการศึกษาท้องถิ่น"
              : "บุคลากรทดสอบ " + (i + 1 + j),
        personnelType: "teacher",
        employmentPosition: i === 1 ? "ครูชำนาญการพิเศษ" : "ครู",
        photoMediaId: "portrait",
        publicEmail: "",
        publicPhone: ""
      }
    }))
  }));
  const chartLayout = Object.fromEntries(
    positions.map(({ id }, i) => [
      id,
      {
        level: i < 2 ? 1 : 2,
        row: i < 10 ? 1 : 2 + Math.floor((i - 10) / 2),
        order: i,
        parentPositionId: i < 2 ? null : "p" + (i % 2)
      }
    ])
  );
  const unit = {
    contentId: "unit",
    parentContentId: null,
    unitKind: business ? "division" : "work",
    title: business ? "ฝ่ายบริหารทรัพยากร" : "งานพัฒนาหลักสูตรและการจัดการเรียนรู้",
    sortOrder: 0,
    slug,
    summary: "",
    depth: 0,
    chartMode: business ? "tree" : "rows",
    chartLayout
  };
  return {
    unit,
    units: [unit],
    ancestors: [],
    positions,
    media: [
      {
        id: "portrait",
        name: "ภาพสมมติ",
        type: "image",
        size: "",
        owner: "fixture",
        driveUrl: "/fixture-portrait.png",
        updatedAt: "2026-12-01T00:00:00Z"
      }
    ]
  };
}
export function shellMenu() {
  const link = (id: string, label: string) => ({ id, label, href: "/" + id, enabled: true });
  return [
    "หน้าหลัก",
    "ข้อมูลวิทยาลัย",
    "ข่าวประชาสัมพันธ์",
    "หลักสูตรการศึกษา",
    "งานทะเบียน",
    "สำหรับนักศึกษา",
    "ระบบสารสนเทศ",
    "เอกสารเผยแพร่",
    "ข้อมูลหน่วยงาน",
    "ติดต่อเรา"
  ].map((label, i) => ({
    ...link("nav" + i, label),
    children: [{ ...link("section" + i, "หน่วยงานและฝ่ายงานที่เกี่ยวข้อง"), children: [link("topic" + i, learningTitle)] }]
  }));
}
