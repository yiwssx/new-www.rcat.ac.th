# Production QA

Phase A validates the deployed production experience after a successful exact-SHA `main` CI run and matching Vercel deployment when runtime impact requires one. Changes with an expected ignored Vercel build do not trigger deployment-based smoke. It is intentionally non-mutating: public pages and unauthenticated CMS boundaries are exercised without creating production data.

See [phase-a-runtime-findings-2026-09-03.md](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/qa/phase-a-runtime-findings-2026-09-03.md) for the first field findings and [phase-a-completion-checklist.md](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/qa/phase-a-completion-checklist.md) for the completion evidence. The current automated production entry point is the **Production Verification** workflow.
