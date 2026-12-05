### Levels

- **Simulation unit tests** (`test/*.test.ts`, Vitest) cover `src/sim`: keyed randomness, population generation, the tick's rules, player actions, impact measurement and view aggregation. They run on small worlds the test builds and touch no DOM.
- **UI helper tests** cover the pure helpers in `src/ui` (number formatting, color ramps, map domains), with no DOM.
- **Views, the worker and the page** have no automated tests. They are checked by eye on screenshots of the running app (`npm run dev`, headless Chrome), in light and dark mode.
- **Speed and memory** are measured by `npm run bench`, not by tests.

### Must be covered

1. Determinism: the same seed builds the same population, and the same world after any number of days.
2. Measurable impact: a world without a player produces zero impact, and a local change stays local after a day. A new system keeps both; extend those tests so they exercise it.
3. Equilibrium: day 0 is an equilibrium, and a world nobody touches stays within bounds for a simulated year (employment, savings).
4. Model rules, as directions and bounds: a rule's effect has the right sign and stays in range (a layoff lowers income the next day; nobody spends money they don't have; wellbeing stays in [0, 1]).
5. Player actions: each action's effect, in the factual world only, and each refusal (not enough money, missing input, limits).
6. Impact measurement: touched, better off, worse off, jobs gained and lost, on worlds the test changes by hand.
7. Pure UI rules with cases: number formatting, color domains, ramp endpoints.

### Not covered

- **Plumbing:** worker message passing, DOM wiring, event handlers without logic.
- **Tuned values:** a test never asserts a calibrated number (an employment rate of 95.0%).
- **Wording** of messages and labels.

### Cost

- A test file runs in about 3 s or less; `npm test` stays under 15 s.
- Worlds in tests have at most 20,000 people. A file builds its population once, and a world per test only when the test changes it.
- No test depends on timing or `Math.random()`.

### Choosing the level

1. A rule, a calculation or an aggregation: a unit test through `src/sim`'s public functions (`World.tick`, `applyAction`, `measureImpact`, `buildView`, and the like). When the logic sits in the worker or a view, move it into `src/sim` or a pure `src/ui` helper first (`CLAUDE.md`, Architecture) and test it there.
2. A view state: no test; make sure a screenshot of the running app shows it.
3. A speed or memory budget: `npm run bench`, with the numbers in the step's report.

### Keeping tests cheap

- Build worlds with `generatePopulation(n, seed)` and `World.create(pop)`, small and seeded. Never build the default 1M world in a test.
- To compare worlds, clone (`world.clone()`) and tick both.

### The loop

- The narrowest test command is `npx vitest run test/<file>.test.ts`.
