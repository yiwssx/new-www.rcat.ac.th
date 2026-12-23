# E-Service Theme Alignment

## Goal

Align RCAT E-Service with the main RCAT institutional visual language without changing routes, data behavior, authentication, validation, or component architecture.

## Palette

The E-Service aliases in `src/styles.css` resolve to the shared design tokens in `src/design-system/tokens.ts`. Do not duplicate literal color values here.

| E-Service alias        | Canonical CSS token                 |
| ---------------------- | ----------------------------------- |
| `--rcat-primary`       | `--rcat-color-brand-primary`        |
| `--rcat-primary-hover` | `--rcat-color-brand-primary-strong` |
| `--rcat-secondary`     | `--rcat-color-brand-accent`         |
| `--rcat-primary-soft`  | `--rcat-color-brand-primary-soft`   |
| `--rcat-primary-tint`  | `--rcat-color-surface-emphasized`   |
| `--rcat-accent`        | `--rcat-color-brand-accent`         |
| `--rcat-accent-soft`   | `--rcat-color-brand-accent-soft`    |
| `--rcat-surface`       | `--rcat-color-surface`              |
| `--rcat-page-bg`       | `--rcat-color-page-canvas`          |
| `--rcat-border`        | `--rcat-color-border-subtle`        |
| `--rcat-text`          | `--rcat-color-text`                 |
| `--rcat-muted`         | `--rcat-color-text-secondary`       |

## Semantic Token Usage

- Public E-Service hero uses the shared primary/strong colors and the accent alias in its gradient.
- Public E-Service cards use shared surfaces and borders. Link icons use primary-soft backgrounds and primary-hover foregrounds; media icons use transparent surfaces.
- Admin E-Service cards and dialog preview use the same shared icon surface helper (`getExternalServiceIconSurfaceStyle`) as the public section.
- Gold is an accent only. It should not be used as body text on white backgrounds.

## Button Hierarchy

- Primary E-Service actions use `--rcat-primary`.
- Primary hover uses `--rcat-primary-hover`.
- Focus-visible states use the shared design-system focus ring via `focusVisibleSx`.
- Secondary/cancel actions keep existing MUI inherited styling to avoid changing workflow semantics.

## Card, Table, And Form Rules

- Cards should stay white with `--rcat-border` and subtle shadows.
- Preview cards may use `--rcat-primary-soft`.
- Form fields should keep current MUI behavior, validation, disabled, and focus handling.
- Tables are intentionally unchanged in this pass because E-Service does not currently use a dedicated table surface.

## Accessibility Notes

- Avoid yellow text on white backgrounds.
- Use gold on dark green or with dark text only.
- Keep keyboard focus visible.
- Preserve existing MUI disabled, validation, and helper text behavior.
- Maintain existing responsive grid dimensions and touch targets.

## Historical scope of the original alignment

- No dependencies were added.
- No route, API, auth, validation, or write behavior was changed.
- The shared token additions are CSS variables only.
- The shared E-Service surface helper only controls presentation values.
- Existing layout structure and responsive breakpoints were preserved.

## Intentionally Not Changed

- Apps Script and CMS schema.
- Public website sections unrelated to E-Service.
- Analytics and tracking behavior.
- Admin business logic for creating, editing, deleting, validating, or publishing E-Service links.
- Broad MUI theme or Tailwind token rewrites outside the scoped E-Service alignment.

## E-Service V3 (approved design, implementation pending verification)

- Single compact green/gold heading; responsive horizontal cards with unchanged service titles, descriptions, order, links, media icons and fallbacks. The layout follows the actual container width rather than the viewport. The existing homepage hash anchor and responsive placement remain unchanged.
- The calendar's shared `SemanticStatusChip` displays Online/Offline at the top right. No summary count, polling cadence, legend or status explanation is shown. Unreviewed destinations and unavailable/stale data display a neutral state; the two homepage placeholders are not probed.
- Reachability, not health: the existing public API Worker schedules an anonymous HEAD with a 10-second deadline to the fixed reviewed HTTPS origins/ports in `shared/eserviceReachability.ts`, with at most one bounded GET fallback for inconclusive transport/gateway evidence. The CMS never supplies an outbound URL. No redirects, credentials, body reads or application health checks. A non-gateway HTTP response (including 401/403, 404 or 503) establishes reachability. Consistent explicit 521/523 origin errors are Offline; ambiguous errors/timeouts are neutral, not proof of an outage. Worker custom-port semantics are applicable to the DNS-only IoT host; final external reachability must be verified after approved release.
- D1 contains a single latest snapshot, updated by the five-minute Cron; public GET returns only reviewed origin-to-status values and the timestamp, cached for 60 seconds. Requests never trigger probes. The browser reads only near the section and treats data older than 12 minutes as unknown. Existing Admin health and retention schedules stay independent. No production migrations, release or DNS changes are authorized by the design/CI approval.
