# G1 targeted correction report

**G1_CORRECTIONS_COMPLETE — READY_FOR_FINAL_DESIGN_REVIEW**

- Baseline `8a980f9c390d9f7f1f56d5d5a4c4c427a7bb7885`
- Reviewed evidence `6e44ed6a4654548a70e5a259060af6f01213ac52`
- Independent Visual Review and Owner G1 approval pending.

## G1-C01 · Composition

At 1440 px the original dense Cards example gave the unit hierarchy 482 px of scrollport for a 1,578 px track and the personnel chart 674 px for a 1,116 px track. The revised full-content-width stack gives both 1,376 px. Excess horizontal travel drops from 1,096 to 202 px for the unit tree and from 442 to 0 px for Cards. The remaining 202 px reflects actual content width. Panel stacking moves personnel below the unit hierarchy in this example, increasing its vertical position in exchange for room to read the chart at 100%. The ordinary Cards case stays side by side at 462 and 694 px with zero additional scroll. Taller personnel areas use the stack. [Reviewed](../proposed/stress-cards/1440.png) · [Revised](revised/dense-cards/1440.png) · [Geometry](geometry/revised/dense-cards/1440.json)

## G1-C02 · Tree and multiple occupants

A frame and shared position title connect the two separate occupants to their parent position. The frame aligns the lower edge of the cards while leaving Thai names and labels to wrap. The dense fixture retained two roots, three vacancies and three exact edges. The measured parent and child center offsets and seams were 0 px at 1440, 390 and 360. All stems were 2 px. Rows had zero reporting stems. Portraits measured 120 × 160 px across the revised captures, and original assignment labels and order matched the React view before restyling. The 360 px Department view shows both portrait cards side by side, within 328 px of scrollport with a 312 px track and zero overflow. [Reviewed](../proposed/stress-tree/1440.png) · [Revised](revised/dense-tree/1440.png) · [360 px Department](revised/department/360.png)

## G1-C03 · Admin ordering

Group order, drag handle and higher/lower actions share a header. Dividers replace nested outlines. Long titles use the mobile content column and the same edit, delete, transfer and assign controls stay available. In the matched fixtures inactive drop targets shrink from 56/58 px to 28 px. Group and assignment target names, accessibility names and action counts match across the compared variants. Each shortened icon button has a preserved accessible name and measures at least 44 × 44 px.

| Surface     | Width | Main height before → revised (px) | Retained commands |
| ----------- | ----- | --------------------------------- | ----------------- |
| positions   | 390   | 1,772 → 1,319                     | 18                |
| positions   | 1440  | 1,338 → 947                       | 18                |
| assignments | 390   | 2,500 → 1,768                     | 24                |
| assignments | 1440  | 1,961 → 1,491                     | 24                |

[Positions pairs](README.md#targeted-visual-comparisons) · [Assignments at 390 px](revised/assignments/390.png)

## G1-C04 · Admin Charts

The revised arrangement puts unit and mode at the top and moves saved mode, revision, completeness and pending status next to Save. Rows and Tree may place the visible editor next to the preview on desktop when both fit. Measured Rows controls are three numeric fields per position and zero parent selectors. Tree keeps three numeric fields and has one parent selector per position. Cards has zero position layout fields. The Rows fixture exercises a real draft-only change before capture. Tree and Cards show the unchanged save condition. Playwright recorded no writes.

| Surface      | Width | Main height before → revised (px) | Retained save action |
| ------------ | ----- | --------------------------------- | -------------------- |
| charts-rows  | 390   | 3,203 → 2,815                     | 1                    |
| charts-rows  | 1440  | 2,540 → 1,877                     | 1                    |
| charts-tree  | 390   | 3,120 → 2,754                     | 1                    |
| charts-tree  | 1440  | 2,479 → 1,690                     | 1                    |
| charts-cards | 390   | 1,695 → 1,572                     | 1                    |
| charts-cards | 1440  | 1,498 → 1,320                     | 1                    |

[Rows at 360 px](revised/charts-rows/360.png) · [Tree at 1440 px](revised/charts-tree/1440.png) · [Cards at 390 px](revised/charts-cards/390.png)

## Verification boundaries

- **React fixture checks on the baseline application.** Before applying the visual prototype, Chromium checked published department navigation, academic direct scope, other division subtree scope, leaf scope, expected assignment counts and modes, and the dirty or disabled save state. The rows draft edit stayed local. The run used a localhost server with sanitized GET-only fixtures. It performed no writes.
- **Capture-only prototype.** Nine Chromium suites at 360, 390 and 1440 px captured the revised visual layout and matched Admin pairs. Checks included document overflow, chart overflow, clipping allowances for locally scrolling dense tracks, node overlap, Thai wrapping, portrait dimensions, original order, assignment visibility and Tree endpoint geometry. The 16 selected Tree and Admin captures each had zero axe violations in the review copy of `main`. The targeted audit identified a low-contrast draft badge and word segmentation mismatches in shortened Thai action labels. The final captures use the existing RCAT warning palette and full action labels.
- **Coverage and parity.** The gallery includes College, academic division with the published department link, other division, Work, and Department. The Work and Admin chart captures share position and assignment IDs. Six comparisons across the three modes and two widths matched assignment order, vacancy counts, card widths and Tree edges. A three-width Admin Cards rerun closed the vacant-card sizing difference. The Rows Admin draft is deliberately one unsaved row change apart. Tree and Cards use the same persisted fixtures. Compared with the original 390 px samples, Personnel is pixel-identical and the Overview/Units differences only affect the small consent overlay region at the bottom left.
- **Future candidate work.** The screenshots do not exercise gestures or actual saves in the prototype. Full keyboard/touch/DnD, CAS, complete-list pagination, accessibility and candidate CI remain implementation gates. This is design-review evidence, so Owner approval is still required.

[Capture results](capture-results.json) · [Acceptance matrix](acceptance-matrix.md) · [Evidence manifest](../manifest.json)
