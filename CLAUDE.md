# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Impact is a world simulation that runs in the browser. A player describes a character and places it among about a million simulated people. The player then acts, and sees whose lives differ because they exist, measured against an identical world that runs without them. It is built with TypeScript and Vite. The whole simulation runs client-side in a Web Worker, with no server, account or API key. The repository is `github.com/trenchrun/impact`.

Implementation plans live in `feature-plans/<feature-id>/`: a `summary.md` and one `step<n>.md` per step.

## Commands

- Install dependencies: `npm install` (`npm ci` in CI and in plan worktrees)
- Run the app: `npm run dev`, then open the URL it prints. `?people=<n>&seed=<n>` picks the world.
- Tests: `npm test`, or `npx vitest run test/<file>.test.ts`
- Type-check: `npm run typecheck`
- Production build into `dist/`: `npm run build` (type-checks first). Serve it with `npm run preview`.
- Headless benchmark: `npm run bench -- <people> <days>` (defaults: 1,000,000 people, 90 days). It reports build time, ms per simulated day for both worlds, memory and a sample impact.
- Implement a plan's steps unattended with the shared `run-plan` skill (claude-tools, linked into the user skill folders): it runs `run_plan.sh` and relays its gates. This repo's gate, launch option and sessions are in `.claude/run-plan.toml`.

## CI

`.github/workflows/deploy.yml` runs `npm test` and `npm run build` on pull requests and on pushes to `main`. Pushes to `main` also deploy `dist/` to GitHub Pages.

## Architecture

- `src/sim/`: the simulation. Pure TypeScript with no DOM, so it runs in the worker, in Node (`scripts/bench.ts`) and in tests.
  - `rng.ts`: keyed randomness and the purpose ids
  - `population.ts`: the static population (people, places, ties), shared by both worlds
  - `world.ts`: the dynamic state and the daily tick (economy, labor market, wellbeing, ideas)
  - `player.ts`: the character and their contacts. The player exists only in the factual world.
  - `actions.ts`: the action catalog (`ACTIONS`), and parsing, validating and applying actions
  - `commitments.ts`: ongoing commitments, the weekly hours budget and the tick's player phases
  - `ideas.ts`: sharing and promoting the player's idea
  - `people.ts`: actions aimed at specific people: gifts, regular support and loans
  - `places.ts`: actions aimed at a neighborhood or your home: gifts to its poorest, moving, where you shop and how much you spend
  - `business.ts`: actions on the businesses you run: opening, expanding, wages, hiring, firing and closing
  - `impact.ts`: compares the world with the player against the world without
  - `view.ts`: aggregates a world into the fixed-size map grid and headline stats
  - `inspect.ts`: what the views show of the player, a person and a neighborhood in both worlds, with capped lists and action availability
  - `config.ts`: tuning constants, with units
- `src/worker.ts`: owns both worlds and the clock, and sends the UI aggregated frames.
- `src/protocol.ts`: the messages between the UI and the worker.
- `src/ui/`: the page: map canvas, panels and controls. `format.ts`, `colors.ts`, `forms.ts` (catalog actions as menus and form fields) and the domain functions in `map.ts` are pure.
- `scripts/bench.ts` is the headless benchmark. Vitest suites live in `test/`.

Rules:
- **Impact stays measurable.**
  - No `Math.random()` in `src/sim`. Every draw is `rnd(seed, entity, tick, purpose, k)`. A new kind of decision gets a new purpose id in `P`. Within one purpose, no two draws share a sub-key `k`.
  - No global coupling: no world-wide price, average or ranking feeds back into individual decisions. Effects travel through ties and local cells, one hop per tick. Whatever people read from each other is double-buffered: they read yesterday's values and write today's.
  - Day 0 is an exact equilibrium (`initState` calibrates firms' outside demand). A world without a player produces zero impact.
  - The counterfactual is a clone of the state taken when the player arrives. Whatever the player changes lives only in the factual world's state.
- **Scale.**
  - State is one typed array per attribute, never an object per person.
  - A tick costs O(people × ties).
  - The UI receives aggregates whose size doesn't depend on the population.
  - Budget: 1M people at about 150 ms per simulated day, both worlds together, on an M3 Pro (`npm run bench`).
- **Runs anywhere Node and a browser do.**
  - `src/sim` uses no DOM APIs and no Node-only APIs.
  - Imports between `.ts` files carry the `.ts` extension.
  - Code uses erasable syntax only (no enums, namespaces or parameter properties), so Node runs it without a build.
- **No runtime dependencies, no network.** The page loads nothing from other origins and sends nothing anywhere. The only dev dependencies are Vite, TypeScript, Vitest and `@types/node`.
- Logic a view needs goes into `src/sim` or a pure `src/ui` helper, not the view.
- Tuning constants live in `config.ts` with their unit, never inline.
- Changing a generation rule or a purpose id changes the world every seed produces, which breaks shared `?seed=` links. Plans state when they do this.

## Guidelines

- TypeScript `strict`. Never loosen `tsconfig.json` without asking, and never add `any`, `as unknown as`, `@ts-ignore` or `@ts-expect-error` to get around an error.
- Tests come first; the testing policy is in `.claude/skill-notes/tdd.md`, which the shared `tdd` skill inserts with its method. Never weaken, skip or delete a test to make a change pass.
- Tests build their own small seeded worlds and assert directions and bounds, not tuned values, so retuning `config.ts` doesn't break them.
- Never fail silently.
  - A worker error reaches the UI as a visible error.
  - An action that can't happen returns a message saying why.
  - If something can't be done as asked, ask instead of removing code or adding stubs.
- Ask before adding a dependency or tool.
- Commit, push or change git config only when asked.
- **Always ask before opening the app in the user's browser** (`open` on the dev server or a build), because it takes focus.
  - An approval covers only the opens it named.
  - `--launch` (the run-plan skill's option for this repo) approves the opens a plan's steps specify.
  - Headless checks need no approval: `node` scripts, and headless Chrome screenshots driven from the scratchpad.
- Check visual changes by eye on screenshots of the running app, in light and dark mode, at 1M people unless the change concerns smaller worlds.
- When asked to review code, review the code itself. Don't run tests, builds or tools unless asked.
- Review pages and previews go to local files (the scratchpad unless a path is given), opened with `open`. Publish an Artifact only when asked. The exception: the `run-plan` skill publishes its gates' review pages.
- When a change alters a decision recorded here or in the README, update it.
- Unless explicitly told to, do not modify this file.

## Documenting

Comments and docs are short and objective, written for a future reader without the context of the current conversation. Unless explicitly needed or asked, they describe the current state only, without:
- history, or the request that led to the change
- justification or rejected alternatives (those belong in the commit message)
- duplicated code (point to the code instead)
- verbosity

Limits: comment lines ≤160 characters, module and type doc ≤2 lines, member doc 1 line, plain comment block ≤2 lines. Docs use `/** … */`. Details are in the `autonomous-developer` skill's Documenting section.

**BAD:**
```ts
/** Finds a job for a person. We first used one global job board, but then every hire depended on the player,
 * so per the discussion boards are per cell now. Checks three ties first because that felt more realistic. */
```

**GOOD:**
```ts
/** Hires an unemployed person through their ties or the local job board, or returns -1. */
```

## Mindful Limits

- Flag tasks that will result in a high effort or workload before starting them.
- If a task hits a roadblock that requires reverting and changing approach, ask for guidance first, explaining why and suggesting a way forward.
- If a session passes 150K tokens, finish the immediate reasoning and check in: warn "Context has reached X tokens (150K threshold)" and ask whether to proceed.
- Ask for confirmation before spawning more than 2 agents in parallel.
