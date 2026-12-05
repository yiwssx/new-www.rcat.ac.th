# Organization Chart V2.2 — Phase 6 release and field acceptance

Related: issue #580, PR #581. Production source of truth is protected `main`.

Status: **COMPLETE — owner-accepted V2.2 visual architecture on 2026-10-13.** #585 merged at `c1f35e62645c1a7d255225500638d425938e1831`, exact-head CI 38411962934 passed (10/10), and matching Vercel production and canonical aliases were verified. Owner confirmed chart geometry and explicitly closed #580. Remaining UI/UX, live hydration React #418 and controlled Admin save/reload acceptance transferred to #586 (V2.3); these are not silently marked passed. The following checklist records the historical acceptance plan.

## Verified pre-merge gates

- The feature branch contains only frontend organization rendering, Admin UX, tests
  and this release handoff; no Worker, schema, permission, workflow or dependency changes.
- Require the latest PR-head `quality` check on the **pull_request** event to pass.
  Also verify CodeQL (actions and JavaScript/TypeScript), Static Quality,
  Unit, Integration, Build, Worker, Governance and Functional E2E results.
- A manually dispatched CI run does not replace the required PR check.
- Merge through the standard protected pull request. Do not use an admin bypass
  or deploy from a feature branch.
- A Worker redeploy is **NOT REQUIRED** for this frontend-only release.
- Confirm the Vercel production deployment commit corresponds to the merged
  `main` commit before asking the owner to inspect the live website.

## Owner field-acceptance checklist (after main deployment)

- [ ] Open an actually published `/organization/<slug>` on the production site.
- [ ] In Admin > Organization > Charts, confirm a horizontal unit-context preview is visible **before** the selector, with the vertical unit tree collapsed by default.
- [ ] In the A/B/Cards editor, confirm position cards appear **horizontally at the top of Preview**, before numeric controls; moving a position's level/order updates Preview before Save, and does not write data.
- [ ] Check a second published position on mobile and desktop: horizontal sibling cards must remain in one scrollable rail, not stack one-per-row.
- [ ] Verify the parent-to-child-to-grandchild chain advances left to right, not top to bottom.
- [ ] Confirm a parent organization has horizontal sibling units and that a
      three-or-more-level parent-to-child path retains its connecting lines.
- [ ] On mobile (approximately 390px), scroll the chart horizontally; ensure
      the entire webpage does not expand horizontally or clip Thai headings.
- [ ] On desktop (approximately 1280–1440px), confirm sibling alignment,
      connectors and independent chart scroll regions.
- [ ] Verify each unit's saved mode: A/Rows, B/Tree or classic Cards.
      People and positions must appear inside their assigned unit only.
- [ ] Check one individual assigned to multiple positions or units:
      each distinct duty should remain visible without duplicate rendering.
- [ ] Check empty positions, missing portraits, and optional qualifications.
      Education text should appear only for departments when supplied.
- [ ] In Admin > Organization > Chart, preview hierarchy, choose a unit,
      save a layout and reload to confirm revision/state. Use owner-approved data.
- [ ] Confirm users with read-only organization permissions cannot modify data.
      Organization remains a six-page submenu with distinct navigation icons.
- [ ] Report any live-field regression to issue #580 before closing that issue.

## Closure boundary

CI approval and the pull request merge are not production acceptance.
#580 is owner-closed for the accepted visual architecture; unverified field items were transferred to #586.
Do not automatically mutate production organization records during QA.
