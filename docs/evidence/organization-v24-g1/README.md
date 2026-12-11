# Organization UI/UX V2.4 · G1 Design Evidence

**DESIGN_READY_FOR_OWNER_REVIEW** · [Issue #594](https://github.com/yiwssx/new-www.rcat.ac.th/issues/594)

Every Before image uses [the exact baseline](https://github.com/yiwssx/new-www.rcat.ac.th/commit/8a980f9c390d9f7f1f56d5d5a4c4c427a7bb7885) `8a980f9c390d9f7f1f56d5d5a4c4c427a7bb7885`. Proposed After images show the review-only prototype on the same Git tree using the same synthetic fixtures. All 52 PNGs match the original G1 bundle byte for byte.

## G1 targeted design corrections

**G1_CORRECTIONS_COMPLETE — READY_FOR_FINAL_DESIGN_REVIEW**

- [Revised screenshot index and matched comparisons](corrections/README.md)
- [Correction report and verification](corrections/correction-report.md)
- [Revised design specification](corrections/design-specification.md)
- [Targeted acceptance matrix](corrections/acceptance-matrix.md)
- [Capture results](corrections/capture-results.json) and [geometry](corrections/geometry/)
- [Manifest](manifest.json) and [SHA-256 checksums](SHA256SUMS.txt)

Independent review and Owner G1 approval are pending.

## Original G1 evidence

The original review gallery is preserved below.

## Review contents

- [Design specification](design-specification.md)
- [F0–F1 report and verified findings](g1-report.md)
- [Acceptance matrix](acceptance-matrix.md)
- [Geometry and responsive measurements](measurements/)
- [Chromium capture results](chromium-results.json)
- [Manifest and screenshot provenance](manifest.json)
- [SHA-256 checksums](SHA256SUMS.txt)
- [Standalone HTML gallery](index.html) for an offline checkout. The table below opens each PNG directly on GitHub.

## Before / Proposed After

| Surface                  | 390 px Before                      | 390 px Proposed After                | 1440 px Before                      | 1440 px Proposed After                |
| ------------------------ | ---------------------------------- | ------------------------------------ | ----------------------------------- | ------------------------------------- |
| Public · Rows            | [PNG](before/public-rows/390.png)  | [PNG](proposed/public-rows/390.png)  | [PNG](before/public-rows/1440.png)  | [PNG](proposed/public-rows/1440.png)  |
| Public · Tree            | [PNG](before/public-tree/390.png)  | [PNG](proposed/public-tree/390.png)  | [PNG](before/public-tree/1440.png)  | [PNG](proposed/public-tree/1440.png)  |
| Public · Cards           | [PNG](before/public-cards/390.png) | [PNG](proposed/public-cards/390.png) | [PNG](before/public-cards/1440.png) | [PNG](proposed/public-cards/1440.png) |
| Admin · ภาพรวมองค์กร      | [PNG](before/overview/390.png)     | [PNG](proposed/overview/390.png)     | [PNG](before/overview/1440.png)     | [PNG](proposed/overview/1440.png)     |
| Admin · หน่วยงาน          | [PNG](before/units/390.png)        | [PNG](proposed/units/390.png)        | [PNG](before/units/1440.png)        | [PNG](proposed/units/1440.png)        |
| Admin · บุคลากร           | [PNG](before/personnel/390.png)    | [PNG](proposed/personnel/390.png)    | [PNG](before/personnel/1440.png)    | [PNG](proposed/personnel/1440.png)    |
| Admin · ตำแหน่ง           | [PNG](before/positions/390.png)    | [PNG](proposed/positions/390.png)    | [PNG](before/positions/1440.png)    | [PNG](proposed/positions/1440.png)    |
| Admin · มอบหมายหน้าที่      | [PNG](before/assignments/390.png)  | [PNG](proposed/assignments/390.png)  | [PNG](before/assignments/1440.png)  | [PNG](proposed/assignments/1440.png)  |
| Admin · จัดผังองค์กร        | [PNG](before/charts/390.png)       | [PNG](proposed/charts/390.png)       | [PNG](before/charts/1440.png)       | [PNG](proposed/charts/1440.png)       |
| Rows · ข้อมูลหนาแน่น        | [PNG](before/stress-rows/390.png)  | [PNG](proposed/stress-rows/390.png)  | [PNG](before/stress-rows/1440.png)  | [PNG](proposed/stress-rows/1440.png)  |
| Tree · ข้อมูลหนาแน่น        | [PNG](before/stress-tree/390.png)  | [PNG](proposed/stress-tree/390.png)  | [PNG](before/stress-tree/1440.png)  | [PNG](proposed/stress-tree/1440.png)  |
| Cards · ข้อมูลหนาแน่น       | [PNG](before/stress-cards/390.png) | [PNG](proposed/stress-cards/390.png) | [PNG](before/stress-cards/1440.png) | [PNG](proposed/stress-cards/1440.png) |
| Public · รายละเอียดบุคลากร | [PNG](before/details/390.png)      | [PNG](proposed/details/390.png)      | [PNG](before/details/1440.png)      | [PNG](proposed/details/1440.png)      |

## Verify the evidence

The 26 pairs cover nine Public/Admin surfaces and four supplemental views. The viewport starts at 900 CSS px high. Detail-dialog images capture the visible viewport. Other PNGs are full-page images. Geometry and responsive measurements are available for the 24 non-dialog captures per variant.

From this directory in a checkout of the evidence commit, run `sha256sum -c SHA256SUMS.txt`. The checksum file covers every other artifact and the manifest. The manifest names the source SHA, describes the two variants, and records a SHA-256 and size for each payload file.

G1 design approval is pending. The prototype shows layout and visual behavior for design review. Final implementation, additional viewport widths, interaction regressions and candidate CI belong to the subsequent phases.
