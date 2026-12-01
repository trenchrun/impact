---
name: tdd
description: Test-driven development and the testing policy - what is tested, at which level and at what cost, and how to write tests before the code. Use when writing or changing tests.
---

# Test-Driven Development

Tests come before the code, one behavior at a time. The policy decides what must be covered, what isn't, the levels, the cost rules and the retirement rule; the method applies it.

## Policy

### Levels

A test lives at the lowest level that can observe its behavior.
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
8. Regressions: a fixed bug gets a test at the lowest level that reproduces it.

### Not covered

- **Look:** colors, sizes, positions, CSS, layout. They are judged by eye on screenshots.
- **Plumbing:** worker message passing, DOM wiring, event handlers without logic.
- **Tuned values:** a test never asserts a calibrated number (an employment rate of 95.0%). It asserts directions and bounds, so retuning `config.ts` doesn't break it.
- **Wording** of messages and labels.
- **A behavior already covered at a lower level.**

### Cost

- A test file runs in about 3 s or less; `npm test` stays under 15 s.
- Worlds in tests have at most 20,000 people. A file builds its population once, and a world per test only when the test changes it.
- No test depends on the clock, timing, the locale or `Math.random()`.

### Retiring tests

- A test may be removed or merged when:
  - the behavior it covers is removed or redesigned, and the plan step names it;
  - it falls under Not covered;
  - another test covers the same behavior at a lower level.
- The change that retires tests lists each retired or merged test with its reason, for the user to approve.
- No test is weakened, skipped or deleted to make a change pass. A new behavior that conflicts with an existing test stops the work for the user's decision, unless the plan step names that test for retirement.

## Method

### What a good test is

Tests verify behavior through public interfaces, not implementation details. Code can change entirely; tests shouldn't. A good test reads like a specification: "a shared idea exists only in the world with you" tells you exactly what capability exists, and it survives refactors because it doesn't care about internal structure.

- Tests behavior callers care about, through the public API only
- Name describes WHAT, not HOW
- One logical assertion per test

### Choosing the seams

Test only from the public API. When the plan step names the contracts and the tests to add, those are the seams: test them without re-confirming. When it doesn't, or the shape of the interface is itself in question, propose the seams and confirm them with the user using `AskUserQuestion` before writing tests.

Before writing a test, check its behavior against Must be covered and Not covered. Write it only if it falls under the first and not the second.

### Choosing the level

1. A rule, a calculation or an aggregation: a unit test through `src/sim`'s public functions (`World.tick`, `applyAction`, `measureImpact`, `buildView`, and the like). When the logic sits in the worker or a view, move it into `src/sim` or a pure `src/ui` helper first (`CLAUDE.md`, Architecture) and test it there.
2. A view state: no test; make sure a screenshot of the running app shows it.
3. A speed or memory budget: `npm run bench`, with the numbers in the step's report.

### Keeping tests cheap

- Build worlds with `generatePopulation(n, seed)` and `World.create(pop)`, small and seeded. Never build the default 1M world in a test.
- To compare worlds, clone (`world.clone()`) and tick both. Set up a case by changing the state by hand, not by searching for a seed that happens to produce it.
- Shared setup that tests leave unchanged is built once per file; a test builds only what it changes.

### Anti-patterns

- **Implementation-coupled**: tests private helpers, reads internal scratch arrays (the per-tick job boards) instead of the state a caller observes, or mocks the world's internals. The tell: the test breaks when you refactor but behavior hasn't changed.
- **Tautological**: the assertion recomputes the expected value the way the code does (a wage rebuilt with `wageMultiplier`, impact counted with the same loop `measureImpact` uses, a constant asserted equal to itself), so it passes by construction. Expected values come from an independent source of truth: a known-good literal, a worked example, a hand-built world whose answer is obvious.
- **Seed hunting**: a test that passes only for the seed someone tried until it worked. Set the case up by hand, or assert something that holds for any seed.
- **Horizontal slicing**: writing every test for the step before any implementation. Tests written that far ahead verify imagined behavior and lock in structure before the implementation is understood. Work in vertical slices instead.

### The loop

A slice is one behavior: a public function or a coherent rule, with its test cases (the main case plus each boundary that changes the outcome).

1. Write the slice's tests.
2. Write only the code those tests need. No speculative features.
3. Run the slice's test file once (`npx vitest run test/<file>.test.ts`), and fix until green.

- Run the tests red first only when they target existing code and could pass by accident, or reproduce a bug. For new code, skip the red run.
- If a new behavior conflicts with an existing test, stop and ask the user using `AskUserQuestion`, unless the plan step names that test for retirement. Never edit the existing test just to make it pass.
