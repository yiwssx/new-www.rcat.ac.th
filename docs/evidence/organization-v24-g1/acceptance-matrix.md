# G1 Acceptance Matrix

Baseline `8a980f9c390d9f7f1f56d5d5a4c4c427a7bb7885` · Owner design approval pending.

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
