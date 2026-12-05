# December 2026 dependency artifact recovery

**Status:** COMPLETE — all three dependency PRs merged and CI verified on 2026-12-02.

## Final acceptance

- [#828](https://github.com/yiwssx/new-www.rcat.ac.th/pull/828) merged at `7b612ded52e84a85268bca2242dfa720847b5a0b`; exact-head CI 46828699541 and main CI 46830047899 passed.
- [#827](https://github.com/yiwssx/new-www.rcat.ac.th/pull/827) merged at `e71932e5f9131da79fe8b764ad8fa00c123784eb`; exact-head CI 46830411560 and main CI 46831476331 passed.
- [#826](https://github.com/yiwssx/new-www.rcat.ac.th/pull/826) merged at `52f4852739641574c8ce9d553e157ba7fc417ce1`; exact-head CI 46831716398 and main CI 46832538450 passed.
- Earlier waiting states below are historical. Do not reopen this recovery or rerun the superseded heads.

## Scope and constraints

- Recover Renovate PRs #826 (commitlint), #827 (jest-dom), and #828 (jsdom), preserving isolated
  major-upgrade validation and all required checks.
- No release-age, audit, strict-peer, format, test, or production approval bypass; no manual
  production operation is in scope.
- Merge only an up-to-date, green required quality check; reconcile base and review threads
  after every merge.

## Checkpoints

- COMPLETE: Renovate regenerated all three dependency artifacts after the 72-hour age gate.
- COMPLETE: #829 remediated GHSA-37g9-w4hg-h9qr with the age-eligible fixed WebSocket package.
  CI run 46826626011 passed all 11 jobs; squash merged to main
  `2b978a6134749aad69719ad5d34e72d171f063a0`.
- COMPLETE: all three open PRs rebased to the remediated main; Dependency Preflight and
  Dependencies lanes succeeded on the rebased heads.
- COMPLETE (local): #828 jsdom 31.0.1 migration exposed three regressions in two test files.
  Selectively fake carousel intervals, verify actual slide progression/pause/resume/cleanup,
  and exercise the compact editor settings disclosure before SEO and media. This changes
  tests only; browser E2E retains desktop and compact coverage. Strict-peer install,
  pinned Prettier, targeted lint and all 43 focused/regression tests passed locally.
- WAITING: complete required CI on the final PR heads; rebase against any subsequent main
  merges and verify new head results, including the existing focused-node MUI regression.

## Evidence

- #826: rebased head `cb20b92bb8a4c0f7bd74bb7e220583648304334b`, Actions run 46828180710.
- #827: rebased head `9af443b6b992b8fa9bed45709f09f62265356e10`, Actions run 46828217347.
- #828: initial rebased head `e94110b55825da537663c3064542d4d8bf3f2c39`, Actions run 46828251281.
  Subsequent compatibility commit requires new complete CI.

## Next action

None for this completed scope. Continue normal governed dependency maintenance for new changes.
