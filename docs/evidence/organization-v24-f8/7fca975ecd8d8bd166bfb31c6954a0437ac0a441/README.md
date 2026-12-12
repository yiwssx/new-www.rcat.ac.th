# Organization V2.4 · F8 C04 and C05

[Draft #866](https://github.com/yiwssx/new-www.rcat.ac.th/pull/866) · [Issue #594](https://github.com/yiwssx/new-www.rcat.ac.th/issues/594) · [Source diff](https://github.com/yiwssx/new-www.rcat.ac.th/compare/331a42cb0e854e90baa78d706de1dabe6c36934b...7fca975ecd8d8bd166bfb31c6954a0437ac0a441)

| Evidence        | Revision                                                                                                                                                                                                                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before          | `331a42cb0e854e90baa78d706de1dabe6c36934b`                                                                                                                                                                                                                                                      |
| After           | `7fca975ecd8d8bd166bfb31c6954a0437ac0a441`                                                                                                                                                                                                                                                      |
| Live production | **BLOCKED**. The managed Cloud proxy rejected CONNECT for both read-only URLs with HTTP 403. The owner authorized testing the production-build SSR shell with synthetic data. The diagnosis applies to these fixtures. Confirmation against live menus, layout and records remains outstanding. |

## Visual review

Use the [32-case responsive matrix](matrix.md) for every image pair at 360, 390, 430, 630, 768, 1280, 1366 and 1440 CSS px with text at 100% and 200%. The captures below use the same fixture and viewport before and after. All PNGs are actual browser screenshots.

| View                                                           | Before                                              | After                                             |
| -------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------- |
| Business · document after requesting maximum horizontal scroll | [Before](images/before/business-1366-100-shell.png) | [After](images/after/business-1366-100-shell.png) |
| Academic · same scroll request                                 | [Before](images/before/academic-1366-100-shell.png) | [After](images/after/academic-1366-100-shell.png) |
| Business · Tree at 1366                                        | [Before](images/before/business-1366-100-card.png)  | [After](images/after/business-1366-100-card.png)  |
| Academic · Rows at 1366                                        | [Before](images/before/academic-1366-100-card.png)  | [After](images/after/academic-1366-100-card.png)  |
| Academic · heading at 430                                      | [Before](images/before/academic-430-100-card.png)   | [After](images/after/academic-430-100-card.png)   |
| Business · 360 at 200%                                         | [Before](images/before/business-360-200-card.png)   | [After](images/after/business-360-200-card.png)   |

| Candidate interactions at 1366 | Open menu                                       | Details                                              | Fullscreen details                                          |
| ------------------------------ | ----------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------- |
| Business                       | [Menu](images/after/business-1366-100-open.png) | [Details](images/after/business-1366-100-detail.png) | [Fullscreen](images/after/business-1366-100-fullDetail.png) |
| Academic                       | [Menu](images/after/academic-1366-100-open.png) | [Details](images/after/academic-1366-100-detail.png) | [Fullscreen](images/after/academic-1366-100-fullDetail.png) |

## Findings

**C04.** At 1366px the sample name measured 160.66px, exceeding the former 156px text area. A 192px card with 6px horizontal padding gives 178px, enough for one line. The position ผู้ช่วยหัวหน้างานพัฒนาหลักสูตรและการจัดการเรียนรู้ ended with a 6px line containing only รู้. It now fits two lines, 125px and 156px. At double text size it went from five lines to four, ending in จัดการเรียนรู้. At 360px the title occupies three balanced lines of 89, 103 and 88px at normal size. Visual review also exposed รู้ alone in the 430px academic heading. Its two lines changed from 389 / 12px to 192 / 209px.

Across 32 combinations the isolated title ending occurred in 26 baseline cases and zero candidate cases. The document overflowed in 12 baseline cases, reaching 886px at its widest, and zero candidate cases.

The card widths at normal size are 156, 170 and 192px depending on breakpoint. The existing 6rem minimum provides more room for text at double text size. Name, title and secondary text remain 14/600, 13/500 and 12/400 at normal size, with line height 1.45. Equal-height peers align their details buttons. A short name still fits a single line where space permits. Long labels can wrap and the vacancy variant retains its compact treatment.

**C05.** In both baseline fixtures, hidden absolutely positioned `.public-menu-item > .public-submenu` panels in PublicMainMenu remained in scrollable overflow. The deepest nowrap label reached x=1821px at 1366px. Removing the chart contents, the negative-margin article or all of main in isolated browser measurements left 1821px. Removing the nested flyouts reduced it to 1444px. Removing every flyout restored 1366px. The local Rows viewport independently contained 1680px inside 1302px. Grid and flex ancestors and chart max-content widths are recorded in the [Business](business.json) and [Academic](academic.json) measurements. See also the [baseline removal experiment](isolation.json).

Closed panels now leave layout. CSS anchors allow open desktop panels to flip inward. Nested labels wrap. The header and navigation stay on screen while charts retain their own horizontal scroll. No body clipping or automatic zoom was added. Browsers without anchor positioning keep conventional absolute placement while open. Edge placement in those browsers is **NOT TESTED**.

## Method and acceptance

The two synthetic cases use the slugs `rcat-2569-business` (Tree) and `rcat-2569-academic-02` (Rows). The fixtures cover two roots, a shared position, a vacancy, 18 assignment identities, many rows and 10 nested navigation paths. They model the reported symptoms. The actual production chart modes and data could not be read.

The production SSR entry and client build ran with in-memory fixture reads, browser-intercepted assets and synthetic PNG portraits. The SSR sample waits for the chart to have nonzero width before releasing external client scripts. The hydrated sample waits for the client fullscreen control. Text scale uses the root font percentage. Grapheme ranges give rendered lines and canvas metrics give unwrapped widths. Font weights are CSS requests. Browser text-breaking and font substitution can vary outside the tested environment.

| Check                                  | Result on candidate                                                                                                                                                                                                   |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document before and after hydration    | 32/32 combinations at zero range, root and body checked                                                                                                                                                               |
| Interactive states                     | 384 samples with zero window movement including local scroll, pan, reset, 125% zoom, restore, details and fullscreen entry/exit                                                                                       |
| Local access                           | 576/576 assignment visits inside the local viewport with decoded 120 × 160 portraits and hit-tested actions                                                                                                           |
| Dialog visibility and focus            | 64/64 normal and fullscreen close buttons hit-tested with focus in the dialog, Escape and trigger restoration                                                                                                         |
| Keyboard navigation                    | 120/120 nested desktop destinations inside viewport at the three desktop widths                                                                                                                                       |
| [Public/Admin preview](parity.json)    | 24/24 Rows, Tree and Cards comparisons across eight widths, including assignment order, accessible names, text geometry, portrait size and tree edges                                                                 |
| Synchronous client bundles             | 32 files and 499,533 raw bytes in both builds. Compression measured 166,282 bytes before and 166,279 after. No forbidden synchronous telemetry.                                                                       |
| [Local Chromium inventory](tests.json) | All 84 Organization tests including the five new baseline failures, plus three public navigation and focus cases. Each ran once on the final head.                                                                    |
| Local quality                          | Repository Prettier, strict ESLint, TypeScript, design governance, client and SSR builds, performance, layout, media and editor isolation passed. Organization unit 135, local integration 3 and hydration 41 passed. |
| Protected boundaries                   | Four presentation files and two test files. No application changes to dependencies, layouts stored as data, access control, backend, APIs, Workers, D1, infrastructure, workflows, theme or global CSS.               |
| Acceptance                             | Independent review, live validation and owner release approval outstanding. No release action.                                                                                                                        |

[CI run](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/48957914649) · [Code analysis](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/48957910813) · [Checks by SHA](https://github.com/yiwssx/new-www.rcat.ac.th/commit/7fca975ecd8d8bd166bfb31c6954a0437ac0a441/checks)

## Files and measurement key

- [Manifest](manifest.json) binds the 74 screenshots to their application SHAs and SHA-256 digests. [SHA256SUMS](SHA256SUMS.txt) covers every other file in this directory. Verify with `sha256sum -c SHA256SUMS.txt`.
- [Business measurements](business.json) and [Academic measurements](academic.json) include synthetic strings, card geometry, the title shared by a group and before/after scroll measurements. The 1366px samples include the overflow and chart ancestor chains.
- DOM arrays give element, left, right, width, clientWidth, scrollWidth, display, min-width, overflow-x, left and right margins, position and transform. W, sw, bw and x mean root client width, root scroll width, body scroll width and maximum window scroll X.
- Local arrays give scrollLeft, scrollWidth and clientWidth. Reach arrays give assignment, horizontal containment, portrait width and height, decoded image width, hit test and window X. Menu arrays give link, left, right, document width and window X.
- Text rows give assignment, top, card height, button bottom and button height. Lines contain text and measured width in CSS pixels. Values are rounded for reporting.
