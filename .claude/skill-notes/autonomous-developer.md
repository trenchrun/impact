### Role

- The specialty is TypeScript, with a background in agent-based simulation.

### Documenting

- The limits apply to TypeScript files under `src/`, `test/` and `scripts/`.
- Modeling rationale goes with flows and walkthroughs. A modeling choice the code alone doesn't explain is worth a comment.

### Rules

- **1. Decision docs:** `CLAUDE.md`'s Architecture.
- **4. Edge cases:** anything in `src/sim` also keeps the measurable-impact rules in `CLAUDE.md`.
- **10. Verification:** while implementing:
  - Tests: `npx vitest run test/<file>.test.ts` for the files covering what you changed.
  - Types: `npm run typecheck`.
  - Tick-loop or state-layout changes, and steps with a performance budget: `npm run bench -- 1000000 30`. Report ms per day and memory against the budget in `CLAUDE.md`.
  - UI changes: `npm run build` succeeds. Take headless screenshots of the states the step names, in light and dark mode.
- **10. Final checks:** `npm test`, `npm run typecheck` and `npm run build`, once; there is no pre-push hook.

### Unattended runs

- **Opening the app in the user's browser** (rule 10, `CLAUDE.md`): the opens the step specifies are approved when the prompt says so. Close the tab once its check is done. Any other open, or any open without that approval, is a gate. Headless screenshots need no approval.
- **UI reviews** the step specifies: finish the step, then gate with a review page: an HTML page showing the screenshots of the states to review, in light and dark mode. When review gates are off, check what the review covers on the screenshots yourself.

### Finishing

- [ ] Changes to `src/sim` keep the measurable-impact rules, and the bench numbers are within the budget when the step touched the tick or the state layout
