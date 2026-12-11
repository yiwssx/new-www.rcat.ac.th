# Organization UI/UX V2.4 · F6 final corrections

Candidate `889f0579f947ee5e38994ef6f21fccfd6e98fb69`. Previous candidate `e626e85ea984940668cacdeeb217dab113d64ac3`. Baseline `8a980f9c390d9f7f1f56d5d5a4c4c427a7bb7885`.

The fixture evidence covers F6-C01 through F6-C03 on the exact candidate. Independent Acceptance and Owner Release Approval are pending.

| Correction | Status | Evidence                                                                                                                                                                                                                                                                             |
| ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F6-C01     | PASS   | Vacant Cards keep content-height and align with the top of occupied cards across all seven viewports. Occupied rows retain consistent card heights and 120 × 160 px portraits. Rows, Tree, connector geometry, multiple roots, and multiple assignments passed browser verification. |
| F6-C02     | PASS   | Both old Admin displays showed `unit_revision`. The editor displays it once near Save. The unit-only view keeps the revision while the editor is unavailable. Published, dirty, complete, partial, stale and save contracts retain existing coverage.                                |
| F6-C03     | PASS   | Each tested chart has its own accessible disclosure name and `aria-controls` target. Chromium verified Enter, Space, Escape and focus restoration. The four existing fullscreen personnel flows and six Public/Admin parity comparisons passed.                                      |

Exact-head [CI](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/48775631685) passed. 9 configured jobs passed and 2 were skipped by the existing planner.

- [Full Chromium regression and targeted assertions](browser-results.json) · 75/75, including 9/9 new cases.
- [Public and Admin responsive measurements](responsive-measurements.json) · 42 records across seven widths. Eight axe scans returned zero violations.
- [Exact-head CI, CodeQL and local gates](github-ci.json)
- [Protected-path audit and changed files](protected-path-audit.json)
- [Screenshot provenance](manifest.json) · [SHA-256 manifest](SHA256SUMS.txt)

## Screenshots

| Surface                                     | Viewport | Previous candidate                                          | Corrected candidate                                           |
| ------------------------------------------- | -------: | ----------------------------------------------------------- | ------------------------------------------------------------- |
| admin · charts-cards                        |  1440 px | —                                                           | [Candidate PNG](images/admin/charts-cards/1440/viewport.png)  |
| admin · charts-cards                        |   390 px | —                                                           | [Candidate PNG](images/admin/charts-cards/390/viewport.png)   |
| admin · charts-rows                         |  1440 px | —                                                           | [Candidate PNG](images/admin/charts-rows/1440/viewport.png)   |
| admin · charts-rows                         |   390 px | —                                                           | [Candidate PNG](images/admin/charts-rows/390/viewport.png)    |
| admin · charts-tree                         |  1440 px | —                                                           | [Candidate PNG](images/admin/charts-tree/1440/viewport.png)   |
| admin · charts-tree                         |   390 px | —                                                           | [Candidate PNG](images/admin/charts-tree/390/viewport.png)    |
| public · dense-cards                        |  1440 px | [Previous PNG](before/public/dense-cards/1440/viewport.png) | [Candidate PNG](images/public/dense-cards/1440/viewport.png)  |
| public · dense-cards                        |   390 px | [Previous PNG](before/public/dense-cards/390/viewport.png)  | [Candidate PNG](images/public/dense-cards/390/viewport.png)   |
| public · dense-cards at end of local scroll |   390 px | —                                                           | [Candidate PNG](images/public/dense-cards/390/scroll-end.png) |

The two previous images are the unchanged F6 captures on `e626e85ea984940668cacdeeb217dab113d64ac3` at 390 and 1440 px, with matched data and viewport. The 1440 px pair shows the original and corrected vacant Cards in one frame. The 390 px images show the initial view and a separate corrected end-of-scroll view exposes the vacant Cards. The [previous F2–F5 evidence](https://github.com/yiwssx/new-www.rcat.ac.th/blob/d40958cbe62513fd2259cf71c03debb0d6f53832/docs/evidence/organization-v24-f6/e626e85ea984/README.md) remains available for its original SHA. The measurements and candidate images here come from the corrected application.

## Release boundary

The draft is ready for final independent acceptance. Owner Release Approval is pending. F7–F8 remain held.
