---
name: rcat-workstream-governance
description: RCAT-specific execution governance for multi-step, multi-PR, resumed, CI-gated, release-adjacent, or long-running repository work. Use when continuing phases/waves/tasks, reconciling GitHub Issue checkpoints, reconciling branch/PR/CI state, deciding whether work is actually complete, or handing work across sessions.
metadata:
  owner: rcat
  version: "1.1.0"
---

# RCAT Workstream Governance

Use this skill to execute repository work as a durable state machine instead of relying on chat history.

Root `AGENTS.md`, the current repository/GitHub state, and current canonical project-state documents are authoritative. This skill narrows those rules into an execution procedure; it never overrides them.

## Trigger this skill when

- the user says continue/resume/finish a phase, wave, task sequence, or existing branch;
- work spans multiple dependent steps, multiple PRs, or more than one session;
- an existing GitHub Issue tracks the work or the user authorizes a new issue;
- CI, release, deployment, migration, or production verification determines completion;
- current branch/PR/SHA/status must be reconciled before deciding the next action;
- a previous response was interrupted and durable progress must be recovered.

Do not create a competing GitHub Issue or a Markdown tracker. A small one-shot change can use its PR.

## Canonical state sources

Read only the sources relevant to the current task, in this order:

1. current GitHub branch, PR, commit, and Actions state;
2. root `AGENTS.md`;
3. the single existing GitHub Issue matching the work, when one exists;
4. `docs/architecture/current-project-state.md`;
5. the current release baseline under `docs/releases/` when release state matters;
6. the implementation, tests, workflows, and operational docs for the affected area.

Historical tracker snapshots, dated audits, and old conversation state are evidence, not authority, when newer current-state sources supersede them.

## Bootstrap procedure

Before changing code or project state:

1. Identify the current/default branch and the task branch.
2. Inspect open PRs relevant to the task and confirm their actual heads.
3. Inspect current CI for the exact head SHA rather than assuming an older run still applies.
4. Search GitHub Issues for the existing matching workstream and verify actual open/closed state.
5. Read the matching issue and reconcile it with exact current source, PR/Actions and provider evidence.
6. For a new substantial workstream with no matching issue, confirm scope and authorization before creating one. Never create a Markdown tracker or competing issue; report inaccessible GitHub evidence rather than inventing status.
7. Establish scope, out-of-scope items, acceptance criteria, and any production boundary before implementation.

Never ask the user to restate progress that can be reconstructed from these sources.

## GitHub Issue contract

GitHub Issues are the sole work-tracking source of truth. Use one Master Issue per active multi-step workstream, no placeholders for routine/closed/inactive work. Keep PR references without auto-closing the Master Issue before acceptance. Distinguish code, CI, deployment and owner acceptance. The issue should contain only durable execution state:

- status;
- scope and explicit out-of-scope items;
- ordered tasks/checkpoints;
- authoritative branch, PR, and relevant SHA references;
- Backlog, In Progress, Blocked, Paused or Done, with explicit deferred/superseded disposition;
- decisions and constraints that affect later work;
- verification evidence;
- exact next action when blocked or waiting.

Do not paste secrets, verbose logs, chat narrative, raw stack traces, or temporary speculation into the issue.

Update the issue whenever:

- a task changes state;
- a branch/PR/SHA becomes authoritative;
- CI verification materially changes;
- a blocker is found or cleared;
- a decision changes;
- a release/deployment/migration boundary changes;
- a response ends after meaningful repository work.

## Execution rules

- Prefer small scoped branches and commits.
- Do not reopen a completed historical workstream because an old document says it was once pending.
- Do not mark code as complete merely because files exist.
- Do not merge through a failing required gate.
- Do not weaken a quality, dependency, security, bundle, governance, or release threshold merely to make a branch green.
- Distinguish a task regression from an inherited repository blocker before changing scope.
- If an inherited blocker prevents required CI, fix it only when the remediation is safe, narrow, and consistent with repository policy; otherwise record the blocker.
- Do not repeat a deployment, migration, production verification, or protected operation that newer state proves already completed.
- Keep production mutations separate from implementation unless the user explicitly authorized the production action.

## CI and verification

The current workflow definitions are authoritative. Do not hard-code an old lane inventory into task logic.

For a normal repository PR:

1. verify the exact head SHA;
2. inspect all required jobs/checks;
3. investigate each failure at the failing step/log;
4. fix root cause without bypassing the gate;
5. require the current head to satisfy repository-required CI/governance before merge.

When the change affects an area with additional gates, run or require those gates too. Examples include Worker/D1, SSR, Admin editor bundle, design governance, or production-readiness checks.

## External waits

Follow root `AGENTS.md` bounded-wait rules.

- Capture the external run/deployment identifier.
- Avoid unbounded polling.
- If the external system remains pending at the response boundary, write the durable waiting state and exact next check into the issue.
- On resume, re-read the live state; do not restart work simply because the earlier response ended.

## Completion semantics

A workstream can be marked complete only when its acceptance criteria are met and the issue contains the evidence required by that workstream.

Typical completion evidence includes:

- implementation merged to the intended base;
- required CI/governance green on the authoritative head;
- migration/deployment/production verification only when explicitly in scope;
- release/tag only when the workstream requires them;
- issue status and checkboxes updated with final branch/PR/SHA evidence; close only after the applicable acceptance/owner decision.

Do not infer release or production completion from a successful code merge alone.

## Anti-patterns

Do not:

- resume from conversational memory without checking GitHub;
- maintain competing GitHub Issues or Markdown trackers for the same scope;
- copy fast-changing PR or deployment state into root `AGENTS.md`;
- merge red PRs because the failure looks unrelated without resolving or formally handling the blocker;
- spin on CI/deploy status indefinitely;
- restart completed production operations;
- bundle unrelated feature work into a maintenance workstream.

## Related skills

Use together with the domain skill for the implementation area:

- `rcat-cloudflare-d1` for Worker/D1 work;
- `rcat-admin-ui` for Admin UI work;
- `rcat-public-routing-ssr` for Public routing/SSR work;
- vendored security, accessibility, Vite, Vitest, Router/Query, architecture, and Worker skills as applicable.

## Current maintenance boundary

Keep workstream state and acceptance in GitHub Issues, including explicit deferrals and unverified boundaries. Preserve exact historical Git/PR evidence without copying mutable progress into Markdown. Preserve technical specifications, ADRs, runbooks and machine-consumed evidence. Check file consumers before retirement; do not weaken tests or release/security controls. Group documentation corrections into a reviewed change set.
