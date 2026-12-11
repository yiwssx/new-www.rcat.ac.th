# Organization UI/UX V2.4 · Revised G1 design specification

Baseline `8a980f9c390d9f7f1f56d5d5a4c4c427a7bb7885`. Read this revision with the [original design specification](../design-specification.md). This revision supersedes its fixed 5:7 desktop grid, grouped Tree endpoint, Admin ordering layout and Charts workspace arrangement. The new captures use a local review copy of the same RCAT-rendered fixture DOM.

## Public composition

- Allocate each panel its natural width at 100% zoom. At the reference desktop size the side-by-side design tries a 28 px gutter and minimum allocations of 330 px to hierarchy and 440 px to personnel. Choose the columns only if each panel's largest chart fits and the stacked fixture heights differ by at most 240 px. A single view uses one panel. A two-panel view stacks when either constraint fails. The design relies on existing chart measurements and a grid layout. For the implementation, re-evaluate when the container or scope changes, including when fonts finish loading.
- A dense stacked view uses the full existing RCAT content container. Show the contextual scroll cue only for a canvas with remaining measured overflow. Keep chart content at 100% with the shared 120 × 160 px portrait and existing type scale. Scope, unit links, personnel order and saved layout remain governed by their existing contracts.
- The academic division shows direct personnel by default and links to published academic departments, including departments that have their own root. Other divisions default to all personnel in their published subtree. Work and department detail show direct assignments with the leaf composition. The college overview uses the existing college detail surface with its division hierarchy.

## Tree and Rows

- Multiple occupants share a labeled position frame. Use an 8 px internal gap and a single contrasting border. Keep each person and assignment as a separate card. Place the position title once inside the frame and retain meaningful accessible names. Stretch the card shells to the common group bottom, keep the photos top-aligned and allow the Thai text to wrap naturally. The common boundary anchors the outgoing stem even when two cards have different content heights.
- Use the existing 24 px branching interval. The parent stem attaches at the middle of the position frame's bottom and branches to the center of each actual direct child. The child stem meets the group's top. Use the existing design token for the connector, at 2 px. Each root remains separate. Vacancies are valid positions with no detail action. The accepted Rows design uses space between ordered rows and draws zero reporting stems.
- Capture results verify connector endpoints and identities in the synthetic graphs. Candidate implementation must exercise late font layout, updates, panning, keyboard and touch, including paths with narrow or tall groups.

## Admin Positions and Assignments

- Each group uses a divider, a clear title and an order chip. Put the group handle and existing higher/lower actions on the same group header. Display compact direction icons with accessible names and 44 × 44 px hit areas. Position and assignment rows align their grip beside the item's name. A narrow view gives a long title the full content column, then lays out Edit and Delete in stable columns with the transfer command on its own row.
- Keep visible primary Add/Assign actions, secondary Edit/Move, and destructive Delete styling. Keep the existing named reorder and transfer targets. Idle drop zones use a thin, labeled 28 px band. During a drag retain at least their previous 56/58 px target size, selected treatment, and announcements. Provide the established non-drag alternative for group moves and transfers. Cross-unit confirmation retains the original source and destination identity.
- The prototype verifies that the rendered controls, accessible labels and drop targets are present. F5 must verify the actual drag, keyboard/touch and non-drag interactions on the implementation.

## Admin Charts

- Place the existing unit selection and mode side by side when space permits and stack on mobile. The context hierarchy uses compact nodes with the same direction and visual treatment as Public. Retain the real unit status. Use nearby mode-specific fields and the existing personnel renderer for the preview. On desktop Rows and Tree can place the 420 px field panel beside the preview when the latter fits at natural width. When either area needs additional space, keep the preview and controls in one top-to-bottom sequence.
- Rows retains Level, Row and Order with the same adjust commands. Tree adds the Parent Position control. Cards displays the preview and save state with no placement fields. Mobile lays out the three numeric fields across one row while allowing the action buttons to wrap. Parent Position occupies the full row. Use the real option labels and text hierarchy.
- Group revision, completeness, saved mode, draft state and save action in one footer. Display completeness from actual loading state. Preserve all warnings, error handling, disabled conditions, RBAC and CAS. In the Rows fixture the unsaved row value is deliberately edited via the baseline app before capture. This shows the existing dirty state and enabled Save button without submitting it.
- Public and Admin share the same assignment rendering. The paired Work and Admin fixture uses the same people and position data. The Rows evidence deliberately differs by the unsaved row value in the Admin screenshot. Tree and Cards show the persisted fixture geometry.

The owner decisions, accessible dialog behavior, contextual tools, approved Overview, Units and Personnel treatment, scope limits and protection boundaries are inherited from the original G1 design.
