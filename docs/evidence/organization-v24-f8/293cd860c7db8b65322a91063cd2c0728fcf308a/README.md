# Organization V2.4 · F8 Thai typography

[Draft #865](https://github.com/yiwssx/new-www.rcat.ac.th/pull/865) · [Owner feedback](https://github.com/yiwssx/new-www.rcat.ac.th/issues/594#issuecomment-7621463451) · [Application diff](https://github.com/yiwssx/new-www.rcat.ac.th/compare/16012fb50fb18653cb7afc581da6e561931a3fb9...293cd860c7db8b65322a91063cd2c0728fcf308a)

Baseline `16012fb50fb18653cb7afc581da6e561931a3fb9` → candidate `293cd860c7db8b65322a91063cd2c0728fcf308a`. The local patch mentioned by the owner was unavailable. The equivalent corrections were implemented directly against the merged source. The follow-up changes typography and spacing inside Organization. Independent Acceptance and Owner Release Approval are pending. No merge or deployment.

[Before and after images](screenshots.md) · [Measurements by surface](responsive.md) · [Matrix](matrix.json) · [Local chart reachability](scroll.json) · [Regression inventory and performance](tests.json) · [Checks](github-ci.json) · [Changed files and boundaries](audit.json) · [Screenshot manifest](manifest.json) · [SHA-256](SHA256SUMS.txt)

## Visual findings

The original personnel name and role were nearly the same visual weight on narrow cards. Name, role and secondary title now use 14/600, 13/500 and 12/400 CSS px/weight at a 16 px root, with 1.45 line height. Chart and group labels use 13/600, headings 16–18/600 and Admin list text 14/500 and 13/400. Input font sizes are unchanged. Names retain natural wraps and the secondary line remains legible. The portrait stays at 120 × 160 px. At enlarged text sizes the minimum widths grow with rem units inside existing chart scrollers. Scope, mode, parent position and status labels can wrap. Position and assignment actions flow to another line when they would squeeze the Thai labels.

| Dense Cards at 360 px       | Baseline       | Candidate      |
| --------------------------- | -------------- | -------------- |
| Long synthetic name         | 4 lines, 96 px | 3 lines, 61 px |
| Long role                   | 4 lines, 86 px | 3 lines, 57 px |
| Occupied card client height | 460 px         | 386 px         |
| Vacancy client height       | 155 px         | 148 px         |

[360 before](before/public/dense-cards/360/viewport.png) · [360 after](images/public/dense-cards/360/viewport.png) · [Thai lines](measurements/public/dense-cards/360.json) · [Synthetic portrait](images/public/work/390/viewport.png) · [200% long name](images/public/dense-cards/390/long-name-200.png) · [200% Positions before](before/admin/positions/630/resize-200.png) · [200% Positions after](images/admin/positions/630/resize-200.png) · [200% Admin Tree](images/admin/charts-tree/390/resize-200.png)

At 630 px and 200% text, the first Admin position title recovered from 0 to 228 px of available text width. Its action buttons use the following line. [Measurements](measurements/admin/positions/630.json)

At 390 px the long fixture name stays on three lines. Its block drops from 72 to 61 px, leaving the full title visible. Normal-size captures preserve the local horizontal peers, compact vacancies and top-down relationships. At 200% the initially visible portion of a chart can show partial adjacent nodes. The scroll probe brought each of the 13 unit nodes, three occupants and three vacancies fully into horizontal view at each size and width (266 checks).

## Acceptance matrix

| CSS px | Public states | Admin states | Normal blocks | 200% blocks | Clipped after | Off-boundary breaks after |
| ------ | ------------- | ------------ | ------------- | ----------- | ------------- | ------------------------- |
| 360    | 9             | 8            | 386           | 386         | 0             | 0                         |
| 390    | 9             | 8            | 386           | 386         | 0             | 0                         |
| 430    | 9             | 8            | 386           | 386         | 0             | 0                         |
| 630    | 9             | 8            | 386           | 386         | 0             | 0                         |
| 768    | 9             | 8            | 386           | 386         | 0             | 0                         |
| 1280   | 9             | 8            | 388           | 388         | 0             | 0                         |
| 1440   | 9             | 8            | 388           | 388         | 0             | 0                         |

Public covers College, Academic, Other Division, Work, Department, details dialog, Cards, A Rows and B Tree. Admin covers Overview, Units, Personnel, Positions, Assignments, and Charts with all three previews. Each side rendered 119 fixture states at both 100% and 200% root text. No Thai fixture text changed. The matched Chromium capture inspected 2706 normal and 2706 enlarged Thai text blocks. At double size the baseline had 54 clipped blocks and 310 line endings inside segmented words. Both counts fell to zero. A separate probe covered 84 labels per size in Units, Personnel and Charts Tree. At 200% the matched subset went from 13 clipped labels to zero. Across all candidate surfaces, 200 field labels per size (including the matched subset) were observed without clipping. The baseline field-label probe was limited to those three views. [Units before](before/admin/units/360/resize-200.png) · [Units after](images/admin/units/360/resize-200.png) · [Personnel before](before/admin/personnel/630/resize-200.png) · [Personnel after](images/admin/personnel/630/resize-200.png). These counts include repeated labels and fixtures across viewports. The normal block line count went from 3,361 to 3,269. At double text the document exceeded viewport width in seven baseline states and zero candidate states. No leading detached marks, document overflow, or details and chart-summary targets below 44 × 44 px were detected on the candidate. Tree stems and seams were within 1 px at normal size.

Chromium loaded Sarabun and reported Thai document language. CSS weight 600 uses browser matching to the existing font files, which include 500 and 700 but no dedicated 600 face. DOM Ranges around Thai graphemes were grouped by vertical position and compared with Intl.Segmenter Thai word boundaries. Text width excludes padding in contentWidth. A line's width field gives its rightmost glyph offset from the element left. Heights on cards use clientHeight. Range evidence supplements the visual inspection. The findings apply to these fixtures in Chromium. Other Thai strings and devices may wrap differently.

## Regression and accessibility

An earlier full Chromium attempt on 53033ce ran concurrently with other browser and build work. A 768 px hierarchy visibility check exceeded the existing five-second assertion timeout. The region appeared in the diagnostic snapshot. That attempt ended at 29 passed, one failed, two interrupted and 47 unrun. A separate Vite startup lock also prevented the first capture and parity launches. The final Chromium regression ran separately after capture, with the same timeout and project. Additional checks cover the resized level label.

- 79/79 Chromium cases passed, including fullscreen details and focus return, keyboard, touch, drag and drop, cross-unit transfer, layout persistence, conflicts 409/428 and scope rules. No skipped or flaky tests in the isolated full run. Six parity comparisons matched assignment order, accessible labels, portrait dimensions and tree edges at 390 and 1440 px.
- Six scoped axe scans at 390 px found zero violations against WCAG 2.0 and 2.1 A/AA tags on Academic, dense Tree, detail dialog, Positions, Assignments and Charts Tree. Fixture runs recorded no uncaught page errors or hydration errors. Manual assistive technology and production UAT remain outside the local checks.
- Local formatting, strict ESLint, design governance, TypeScript and build, performance, media, layout and editor bundle passed. 135 scoped unit tests, 3 fixture integration tests and 41 SSR/hydration checks passed. [CI](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/48928999304) and [CodeQL](https://github.com/yiwssx/new-www.rcat.ac.th/actions/runs/48928994173) passed on this exact candidate. Worker and Dependencies were skipped by impact rules.
- Tested with Node v26.15.0, pnpm 12.26.0, Prettier 3.10.2, Playwright Version 1.65.2 and Chromium 156.0.8078.79 built on Debian GNU/Linux 13 (trixie). Local browser tests used a dedicated loopback server and system Chromium. No live D1, production writes or real personnel records.

## Performance

All 119 pairs had identical Organization GET counts (266 per side). The architecture gate passed for both builds. The table compares gzip bytes, using the repository script for synchronous JS and gzip level 6 for each route chunk. Local development server timings are diagnostic only. No production latency inference is intended.

| Asset                        | Before | After  | Difference |
| ---------------------------- | ------ | ------ | ---------- |
| publicSynchronousGzipBytes   | 166280 | 166282 | +2         |
| PublicOrganizationDetailPage | 5142   | 5168   | +26        |
| OrganizationPage             | 120827 | 121001 | +174       |
| useOrganizationChartFit      | 6686   | 6955   | +269       |

No outstanding implementation blocker in the tested scope. Hold #865 as Draft and #594 open for independent review of this SHA and separate owner approval.
