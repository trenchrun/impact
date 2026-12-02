# Granular actions

## Goal

Replace the player's five coarse actions with a catalog of about 25 fine-grained ones: each aimed at a specific person, neighbourhood or business, done once or kept up as an ongoing commitment, and paid for in money and weekly hours. The catalog is data (labels, parameters, ranges, costs, availability), so the UI renders its forms from it and a later free-text AI layer can target it as a tool schema.

## Scope

**Foundation**
- An action catalog (`ACTIONS`) typed against the `PlayerAction` union, with generic parameter validation and a per-action availability check that returns the reason an action can't be taken.
- Ongoing commitments: listed, cancellable, processed by the tick in fixed player phases. Some complete on their own (a loan is repaid, a job is found).
- A weekly hours budget: your job, each business you run, and each commitment take hours. Nothing can exceed your free time.
- Player events: what happens to your commitments during the tick reaches the activity log.
- Unique contacts, capped at 150.
- Picking targets: a person card (their life with you and without you, their contacts, the actions you can take on them), a neighbourhood panel opened by clicking the map (statistics in both worlds, firms with openings, the neediest residents), the list of people you know, and the commitments list.

**Actions**

| Group | Action | Target | Duration | Cost |
|---|---|---|---|---|
| Existing, reshaped | Start a business (any neighbourhood, wage level) | neighbourhood | once | money, hours while it runs |
| | Give to people you know (poorest, unemployed, or everyone) | your contacts | once | money |
| | Share an idea (tell your contacts once) | your contacts | once | — |
| | Promote your idea | your contacts | ongoing | hours |
| | Meet new people | — | once | — |
| | End a commitment | commitment | once | — |
| People | Give money | person | once | money |
| | Support regularly | person | ongoing | money per week |
| | Lend money (repaid from their income) | contact | once, then ongoing repayment | money |
| | Befriend (chance-based) / unfriend | person / contact | once | — |
| | Spend time with (close-friend wellbeing bonus) | contact | ongoing | hours |
| | Mentor (raises their education level) | contact | ongoing | hours |
| | Help find a job (through your contacts' employers) | contact | ongoing, ends when hired | hours |
| | Persuade (one-on-one, your idea) | contact | once | — |
| Neighbourhood & home | Give to a neighbourhood (its poorest adults) | neighbourhood | once | money |
| | Move home | place | once | money |
| | Shop in a neighbourhood | neighbourhood | setting | — |
| | Spending level (frugal, normal, generous) | — | setting | — |
| | Idea campaign | neighbourhood | ongoing | hours, money per day |
| Work & business | Set a business's wage | your business | once | — |
| | Hire / fire a named person | your business + person | once | — |
| | Expand / close a business | your business | once | money / — |
| | Take a job at a firm with an opening / quit your job | firm / — | once | hours while employed |
| Introductions | Introduce two contacts (a lasting job-referral and idea channel between them) | two contacts | once | — |

## Out of scope

- The free-text AI layer and AI minds (`docs/roadmap.md`). This plan only makes the catalog ready for them.
- Household targets. The population has no households (roadmap: Richer lives).
- Several ideas at once, and ideas that change behavior.
- Changing the static tie graph. Introductions act as a tie for jobs and ideas, and only in the player phase.
- Shopping at a specific business, selling a business, property, saving a playthrough.
- Pre-existing issues found while researching, left for separate fixes:
  - the tick is already at or over the budget (149–157 ms per day at 1M on an M3 Pro, two runs while planning);
  - people under 18 keep education 0 after they turn 18 (`src/sim/population.ts:180`);
  - `enter` returns silently when a character already exists (`src/worker.ts:110`).

## Approach

- **Catalog-driven actions.** `src/sim/actions.ts` holds the `PlayerAction` union, the `ACTIONS` catalog and `applyAction`. A mapped type gives every action type a catalog entry, with one parameter spec per field. `applyAction` validates parameters against the spec (finite numbers, ranges, person, cell and firm indices) before dispatching, so UI input and future model output go through the same checks. Tuning values the actions use come from `config.ts`.
- **Commitments.** `src/sim/commitments.ts` holds the `Commitment` union and the tick hooks. Each kind runs in one player phase:
  - *money*, after income and spending: support payments, loan repayments, campaign costs, your wage;
  - *labor*, after the labor market: job help, mentoring, introduction referrals, your own layoff;
  - *ideas*, inside idea spreading after the per-person loop: promotion, campaigns, introduction idea channel.

  At most one commitment of a kind per target. One whose cost can't be met ends, with an event saying why.
- **No new per-person work in the tick.** The tick is at its budget, so every new mechanic runs in a player phase that costs O(contacts + commitments + introductions), never inside the loops over all people. The two state changes inside those loops cost the same reads as before:
  - `WorldState.friend` becomes `WorldState.link`, bit flags (friend, close friend) whose wellbeing bonus comes from a precomputed table;
  - education moves from `Population.edu` (static) to `WorldState.edu` (dynamic, copied from the population on day 0), so mentoring can change it in the factual world only.
- **Measurable impact.**
  - New purpose ids 61–66 (61–69 are free; 71 is taken implicitly by `P.NAME + 1`, and `pickContact` uses `purpose + 1000`).
  - Draws are keyed by the affected person (or cell, for campaigns), and sub-keys are unique within a purpose.
  - Ranking "the poorest" happens once, at the player's action time, within one cell or the contact list. It never feeds NPC decisions.
  - Everything the player changes lives in the factual world's state or on `Player`.
- **Picking targets.**
  - The worker keeps one selection (a person, or a place on the map) and adds its detail to every frame, built by pure functions in `src/sim/inspect.ts`.
  - Lists are capped, so frame size doesn't depend on the population.
  - Forms are generated from the catalog: target parameters come from the card the form sits on, or from a list of your contacts or businesses. Unavailable actions are shown disabled, with the reason.

## Dependencies

None added.

## Open questions and defaults

| Question | Default | Why | What would change it |
|---|---|---|---|
| Is the job you start with a real firm job? | No. It stays abstract (income from local wage × occupation) until you take a job at a firm. | Placing you in a firm on arrival changes every existing playthrough on day 0. | You want crowding-out from the moment you arrive. |
| Hours values | 70 free hours a week (168 − 56 sleep − 42 living); job 35–45; 15 per business; commitments 2–10 | Plausible weekly time use. An entrepreneur with no commitments can run 4 businesses. | Playtesting. They are tuning constants. |
| Do introductions give wellbeing support? | No: jobs and ideas only | Support reads the first 8 static ties inside the per-person loop. | A dynamic tie graph (out of scope). |
| Unavailable actions | Shown disabled, with the reason | It teaches the rules, and "never fail silently". | Too much clutter on screenshots. |
| Does sharing an idea keep promoting it? | No. "Promote your idea" is its own commitment. | Makes the two actions granular. Planning experiment at 20k people, charisma 0.9: 27 holders at day 30 without promotion, 55 with. | — |
| Repeating a chance-based try (befriend, persuade) on the same day | Same answer; try another day | The draws are keyed by day, by design. | — |

## Risk and rollback

- **Measurable impact.** No player means no player phases, so a world without a player still produces zero impact. Each action group's tests extend the zero-impact and one-day locality checks to its actions.
- **Performance budget.** The baseline is already at the budget. The per-person loops get no extra reads. Every step that touches the tick compares `npm run bench` before and after in the same session (median of 3 runs each): the median after must stay within 3% of the median before.
- **Existing seeds.**
  - Population generation, `initState` and the world without a player don't change, so `?seed=` links show the same world.
  - Playthroughs do change: contacts are unique, sharing an idea no longer promotes it daily, and the hours budget limits how many businesses you can run.
- **Interfaces.**
  - `PlayerAction` shapes change: `startBusiness` gains `cell` and `wageLevel`, and `stopAdvocating` becomes `endCommitment`. Only the worker protocol, `scripts/bench.ts` and the tests depend on them. No stored data or URL does.
  - Approving this plan also approves the `CLAUDE.md` Architecture edits that steps 1–6 make: one line per new module.
- **Rollback.** One commit per step; revert in reverse order. Only steps 1 (`link`) and 4 (`edu`) change the `WorldState` layout.

## Step index

| Step | Title | Depends on | Verified by |
|---|---|---|---|
| 1 | Action catalog, commitments and the hours budget | — | `test/actions.test.ts`; existing suites; `npm run typecheck`; bench; idea row screenshots |
| 2 | Picking targets: person card, neighbourhood panel, catalog forms | 1 | `test/inspect.test.ts`, `test/forms.test.ts`; `describePlace` timing; screenshots, light and dark, 1M |
| 3 | Money for people (and player events) | 1, 2 | `test/people.test.ts`; bench; person card, commitments and log screenshots |
| 4 | Relationships and help (education becomes per-world) | 1, 2, 3 | `test/relationships.test.ts`; bench; person card screenshots |
| 5 | Neighbourhood and home | 1, 2, 3 | `test/places.test.ts`; bench; neighbourhood panel screenshots |
| 6 | Work and business | 1, 2, 3 | `test/work.test.ts`; bench; business, firm row and person card screenshots |
| 7 | Introductions, README and roadmap | 1, 2, 3 | `test/introductions.test.ts`; bench; person card screenshot; docs read through |

Steps 4–7 depend on step 3 for player events.
