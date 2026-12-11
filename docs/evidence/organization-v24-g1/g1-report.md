# RCAT Organization UI/UX V2.4 · F0–F1

**DESIGN_READY_FOR_OWNER_REVIEW** · G1 Owner Design Approval · [Issue #594](https://github.com/yiwssx/new-www.rcat.ac.th/issues/594)

| Field                | State                                                                                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CURRENT_PHASE        | F0 baseline/scope freeze และ F1 design พร้อมตรวจ G1                                                                                                                   |
| BASELINE_SHA         | `8a980f9c390d9f7f1f56d5d5a4c4c427a7bb7885` · reference และ remote main ตรงกัน ยืนยัน Git tree ตรงกับ head ที่ merge จาก PR #861 `3fdb204178c37cefc53b94b29f2c3b8a0da9e4b9` |
| CANDIDATE_SHA        | — · ภาพ Proposed After สร้างด้วย visual harness บน baseline SHA เดียวกัน                                                                                                 |
| DESIGN_APPROVAL      | BLOCKED · รอ Owner ตัดสิน G1                                                                                                                                           |
| PUBLIC_STATUS        | F1 มีแบบ Rows, Tree, Cards ที่ 390 และ 1440 พร้อมข้อกำหนดสำหรับภาพรวม วิทยาลัย ฝ่าย งานและแผนกวิชา                                                                             |
| ADMIN_STATUS         | F1 มีแบบ Overview, Units, Personnel, Positions, Assignments, Charts ที่ 390 และ 1440                                                                                    |
| RESPONSIVE_STATUS    | ตรวจภาพและขนาดจริงที่ 390/1440 บน fixture ที่ระบุ · ขนาด 360/430/630/768/1280 ยังคงเป็น F4/F5                                                                                |
| FUNCTIONAL_STATUS    | อ้างหลักฐาน PR #861 เป็น functional baseline · การจับภาพเป็น read-only · การโต้ตอบบน candidate รอ F2–F5                                                                    |
| VISUAL_STATUS        | 18 คู่หน้าหลัก + 8 คู่ข้อมูลหนาแน่นและ Dialog · ดู `index.html` และ PNG ขนาดจริง                                                                                                |
| ACCESSIBILITY_STATUS | รัน axe กับตัวอย่าง browser จำกัดที่ `main` ตาม WCAG 2/2.1 A/AA · ขั้นตอน keyboard/touch/focus/fullscreen และ contrast ของ candidate รอ F5                                    |
| PROTECTED_BOUNDARIES | ตรวจ Git tree/diff แล้ว G1 ทำงานนอก checkout และใช้ localhost fixture · Backend, D1, Worker, API, RBAC, deployment, DNS และ CI configuration อยู่นอกขอบเขต               |
| CI_STATUS            | Baseline Quality CI ทั้ง 11 งาน success และ CodeQL 2 งาน success ตาม GitHub · G1 capture แยกจาก CI · Candidate CI รอ F5                                                |
| ACCEPTANCE_GATES     | ดูตาราง A1–A12                                                                                                                                                        |
| EVIDENCE_LINKS       | `index.html`, `design-specification.md`, `measurements/`, `SHA256SUMS.txt`, `manifest.json`                                                                          |
| OPEN_BLOCKERS        | Owner G1 เป็นเงื่อนไขเริ่ม F2 · เว็บอ้างอิงทั้งสามเข้าถึงไม่ได้จาก Cloud จึงใช้ RCAT Design System และหลักฐาน RCAT                                                                    |
| NEXT_ACTION          | Owner ตรวจและตัดสินใจที่ G1 เมื่ออนุมัติแล้วจึงเริ่ม F2 บน follow-up branch เดียวภายใต้ #594                                                                                        |

[Baseline quality run](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/48717076008) · [CodeQL](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/48717075716) · [PR #861](https://github.com/yiwssx/new-www.rcat.ac.th/pull/861) · [P6 historical evidence](https://github.com/yiwssx/new-www.rcat.ac.th/blob/8035ff60abe876d00e768f2d18d116e086a0b017/docs/evidence/organization-v24-p6/README.md)

## F0 · Verified findings

| Finding                                            | Reproduction จาก fixture และหลักฐาน                                                                                                                                                                                                         | จุดใน source                                                                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ผังหน่วยงานต้องเลื่อนแม้ข้อมูลตัวอย่างมีลูกระดับเดียวกันสามหน่วย   | เปิดหน้าฝ่ายวิชาการบน 390 px ทุกโหมด ผังเลื่อนได้ 606 px ใน viewport 326 px โดย document ยัง 390 px ทั้งหน้า ผู้ใช้เห็นหน่วยกลางกับบางส่วนของเพื่อนร่วมระดับตั้งแต่เปิด ดู `before/public-rows/390.png`                                                                 | `src/public/components/OrganizationUnitHierarchyView.tsx` `UnitBranch` ใช้ min width แบบคงที่และขยายตามเนื้อหา                                                         |
| Cards สองใบต้องเลื่อนเพื่ออ่านใบที่สอง                     | ใช้ข้อมูลสองตำแหน่งในหน้าเดียว โหมด Cards ภายใน viewport 326 px มี track 484 px การ์ดกว้าง 236 px และเริ่มที่ x=32 / x=280 ดู `before/public-cards/390.png` และ measurements                                                                             | `src/public/components/OrganizationUnitPositionContent.tsx` track ขนาดตามเนื้อหา, `OrganizationPersonCard.tsx` การ์ดคงที่                                              |
| ผังหลายชุดแยกชุดควบคุมแบบแสดงทั้งหมดออกมา และบุคลากรเริ่มต่ำ | ที่ 390 เปิด Rows ใน viewport 900 px ขอบบนของพื้นที่บุคลากรอยู่ y=940 ผังหน่วยงานแสดง Zoom/Reset/Fullscreen และปุ่ม Pan ก่อน canvas ผังบุคลากรมีชุด Zoom/Reset/Fullscreen อีกชุด ดู `before/public-rows/390.png`                                                 | `src/public/components/OrganizationChartViewport.tsx`, `OrganizationUnitHierarchyView.tsx`                                                                        |
| เส้นระหว่างแถว A อ่านคล้ายเส้นรายงาน                    | ใช้ Rows fixture 2 แถว ตรวจเส้นแนวดิ่งก่อนแถวที่สอง แสดงตาม index ของแถวโดยไม่ตรวจความสัมพันธ์ ดู `before/public-rows/390.png`                                                                                                                         | `src/public/components/OrganizationChartView.tsx` Rows branch                                                                                                     |
| Admin ใช้พื้นที่นำทางและกรอบก่อนเนื้อหางาน                 | ที่ 390 เปิด Overview มีตัวเลขสี่กล่องในคอลัมน์เดียว เปิด Personnel ช่องค้นหาเริ่ม y=362 หลังคำอธิบายและหัวทะเบียนซ้ำ เปิด Charts เลือกงานการบัญชี ส่วน preview ของบุคลากรเริ่ม y=1460 ดู `before/overview/390.png`, `before/personnel/390.png`, `before/charts/390.png` | `src/admin/pages/OrganizationPage.tsx`, `src/admin/components/OrganizationPersonnelDirectory.tsx`, `OrganizationBuilder.tsx`, `OrganizationChartLayoutEditor.tsx` |

ข้อสังเกตจาก Tracker ยังต้องทดสอบกับ candidate และอุปกรณ์จริง หาสาเหตุของ cross-unit transfer และ complete-list pagination ที่ Owner ระบุว่ายังตรวจไม่ครบไม่ได้จากภาพนิ่ง ไม่มีหลักฐานว่าข้อมูลหายหรือ mutation ผิดพลาด ไม่พบ document overflow ในภาพ fixture 390/1440 ข้อสังเกตเรื่อง pan ภาคสนามยังต้องใช้ touch จริง ปัญหา connector ของ desktop ใน UAT ยังไม่มีกรณีเฉพาะที่ยืนยันว่าความสัมพันธ์ผิด ส่วนเส้น Rows ที่ระบุข้างต้นตรวจจาก baseline fixture โดยตรง

## F1 · ผลที่ตรวจจริง

- Chromium 156.0.8078.79 ผ่านชุดจับภาพ Playwright 6 กลุ่มบน baseline และ 6 กลุ่มบน prototype แต่ละฝั่งประกอบด้วย Public และ Admin ที่ 390/1440 และกลุ่ม stress ที่ 390/1440 ผลเพิ่มเติมของ stress ใช้ fixture เดิมทั้งสองฝั่งและจัดตำแหน่งว่างไว้หลังบุคลากรให้เห็นกรณีชื่อยาวตั้งแต่เปิด Cards
- Mobile Cards ทั่วไปวางคนสองคน x=25 / x=201 ด้วยการ์ด 164 px และ gap 12 px รูป 120×160 px ทั้งสอง รักษาขนาดรูปในตัวอย่างที่จับภาพ ผังหน่วยงานตัวอย่างทั่วไปใช้ 358 px พอดีใน 358 px พื้นที่บุคลากรเริ่ม y=784 ก่อน y=940 ของ baseline
- Dense Hierarchy ยังเลื่อนภายในตามจำนวนข้อมูล ที่ 390 px ผังหน่วยงานในแบบใช้ 1,292 px ใน canvas 358 px ขณะที่ viewport ของหน้า 390 px ชื่อยาวใช้หลายบรรทัดโดยคงรูปเดิมและตำแหน่งหลาย occupants ยังแยกการ์ด ดู `proposed/stress-rows/390.png`, `proposed/stress-tree/390.png`, และ `proposed/stress-cards/390.png`
- Search ใน Admin Personnel ขึ้นจาก y=362 เป็น y=149 ที่ 390 px ภาพรวมมี 2×2 และหน่วยงานแม่ในหน้า Units แสดงก่อนลูก Charts ลด main จาก 2,313 เป็น 1,711 px ใน fixture เดียวกัน
- หลักฐานต่อรอบอยู่ใน `chromium-results.json` และตรวจ layout กับจำนวน console errors ที่ harness เก็บจาก main fixture ต่อรายการใน `measurements/` ใช้ axe กับ main ของภาพหลักและ stress รายงาน rule IDs ต่อภาพ Dialog มี browser screenshot แยกต่างหาก ไม่ได้รวมในการตรวจ axe ครั้งนี้

## A1–A12 · Final acceptance matrix ณ G1

| Gate                     | Status       | Evidence / เงื่อนไข                                                                                                        |
| ------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| A1 Scope                 | PASS (F0–F1) | ตรวจ reference SHA/equal trees ขอบเขตเดิมใน #594 และ diff ของ checkout ระยะนี้ Architecture และ protected paths ใช้ชุดเดิม     |
| A2 Public Visual         | BLOCKED      | มีแบบครบสามรูปแบบ รอ G1 และเทียบ candidate กับแบบที่อนุมัติ                                                                       |
| A3 Admin Visual          | BLOCKED      | มีแบบครบหกหน้าจอ รอ G1 และเทียบ candidate                                                                                   |
| A4 Chart Integrity       | NOT VERIFIED | มีภาพ top-down, stress, vacancy/หลายคน/หลายราก รอ geometry, ordering, identity และ edge assertions ทุก layout บน candidate |
| A5 Responsive            | NOT VERIFIED | ตรวจ 390 และ 1440 จริง เหลือ 360/430/630/768/1280 และ touch/tablet interactions                                            |
| A6 Consistency           | NOT VERIFIED | มีตัวอย่างและข้อกำหนด shared card, toolbar, Dialog และ Admin/Public preview รอ parity บน candidate                           |
| A7 Functional Regression | NOT VERIFIED | ผลเดิมอยู่ใน PR #861 รอรัน candidate รวม DnD, transfer, pagination, save/reload และ fullscreen                               |
| A8 Accessibility         | NOT VERIFIED | ตรวจ axe แบบจำกัด main รอ keyboard/touch/focus/contrast และ non-drag alternatives จริง                                     |
| A9 Data & Security       | NOT VERIFIED | G1 ใช้ fixture read-only และตรวจ protected paths แล้ว ต้องตรวจ scope, identity, privacy, RBAC และ CAS ของ candidate ต่อ      |
| A10 Performance & CI     | NOT VERIFIED | ตรวจ baseline CI แล้ว รอ exact candidate SHA, request budget และ performance                                              |
| A11 Independent Review   | BLOCKED      | ผล review #861 ใช้อ้าง baseline รอ candidate พร้อมหลักฐาน exact SHA                                                          |
| A12 Owner Acceptance     | BLOCKED      | รอ G1 สำหรับแบบและ Owner UAT ใน F8 สำหรับผลใช้งานจริง                                                                        |

## Reference access

ทั้งสาม URL ที่ระบุได้ผล `CONNECT tunnel failed, response 403` ที่ Cloud จึงไม่ประเมินหน้าตาหรือพฤติกรรมของไซต์เหล่านั้น ใช้ token, theme, source และ P6 visual evidence ของ RCAT เป็นข้อมูลออกแบบ [สงขลา](https://orgch.skatc.ac.th/index.php) · [เชียงใหม่](https://rms.cmtc.ac.th/pms_graph.php) · [ชลบุรี](https://omg.chonvc.ac.th/about/org-chart.php)

## Owner decision at G1

ตรวจคู่ Public ที่ 390 px เพื่อดูจุดเริ่มอ่าน ชื่อไทยและการเลื่อน ตรวจ 1440 px เพื่อดูสัดส่วนสองพื้นที่และเส้น Tree แล้วตรวจ Admin ทั้งหกหน้าว่าการจัดพื้นที่ค้นหา เลือกหน่วยงาน และบันทึกสอดคล้องกับวิธีทำงาน ระบุคู่ภาพและข้อแก้ไขใน #594 หรืออนุมัติแบบ Public และ Admin เพื่อเริ่ม F2 ตามขอบเขตนี้
