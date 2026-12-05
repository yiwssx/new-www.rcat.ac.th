# Agent skills and security history

Status: **HISTORICAL / CONSOLIDATED** — 2026-12-05. This archive is not an operational runbook.

Wave A/B installation and P00–P08 code alignment are completed historical work. Closed CodeQL remediation records disposition at its checkpoint, not zero future vulnerabilities. Live agent policy and exact upstream provenance remain in root AGENTS.md and the skill registry. Full security audit issue #713 remains separate; integration and preflight are not a full audit.

Current sources: [Project state](../architecture/current-project-state.md), [Runtime ownership](../architecture/current-runtime-ownership.md), [Deployment guide](../deployment/runtime-deployment-guide.md).

## Original records

The immutable links preserve the full original content, including dated acceptance criteria, measurements, decisions, and limitations. Older checkpoint statuses do not supersede later acceptance.

- [Agent Skills Wave A/B — Code Alignment Final Regression Audit (P08)](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/agent-skills-code-alignment-final-audit.md) — original `docs/workstreams/agent-skills-code-alignment-final-audit.md`.
- [Agent Skills Wave A/B — Code Alignment Execution Tracker](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/agent-skills-code-alignment-tracker.md) — original `docs/workstreams/agent-skills-code-alignment-tracker.md`. Checkpoint: Status: COMPLETE — P00–P08 CODE ALIGNMENT; PR #550 MERGED AND VERIFIED
- [Agent Skills Wave A-B Workstream](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/agent-skills-wave-a-b-tracker.md) — original `docs/workstreams/agent-skills-wave-a-b-tracker.md`. Checkpoint: Status: COMPLETE
- [CodeQL Security Remediation — Execution Tracker](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/codeql-security-remediation-tracker.md) — original `docs/workstreams/codeql-security-remediation-tracker.md`. Checkpoint: Status: CLOSED — S00–S10 accepted; 14 fixed, 4 evidence-dismissed, 0 open Code Scanning alerts on main

## Retained historical contracts

## Additional consolidated records

- [Admin Documents D1 seam — Wave A/B Code Alignment P05](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/architecture/admin-document-write-seam.md) — PR #549 implemented the Admin Document D1 repository seam; source acceptance and CI 37878998109, not independent production certification. The current write boundary remains in runtime ownership.
- [Agent Skills P06/P07 — operational observation and SSR decision record](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/architecture/agent-skills-observability-ssr-decisions.md) — P06/P07 retained existing Worker observability and buffered Emotion SSR; no configuration or SSR rewrite. CI 37879206231 was synthetic failure-path profiling, not production latency. Provider sampling, retention, cost and success-route field performance remain unverified.
- [Cloudflare Security Audit Skill Integration](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/workstreams/security-audit-skill-integration-tracker.md) — PRs #711/#712 completed skill installation and preliminary read-only preflight. Independent six-phase audit #713 remains separate and is not claimed complete.
