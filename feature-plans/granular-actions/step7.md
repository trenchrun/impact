# Step 7: Introductions

## Goal

You can introduce two of your contacts who don't know each other. From then on each can get the other a job at their workplace and pass on your idea, like a regular tie. The README and the roadmap describe the finished action set.

## Files affected

| File | Change |
|---|---|
| `src/sim/people.ts` | Handler `introduce` |
| `src/sim/world.ts` | `Player.introductions` |
| `src/sim/actions.ts` | Catalog entry for `introduce` |
| `src/sim/commitments.ts` | The introductions' job rule (labor phase) and idea rule (idea phase) |
| `src/sim/config.ts` | Constants below |
| `src/sim/rng.ts` | `P.INTRO = 66` |
| `src/sim/inspect.ts` | `PersonDetail.introducedTo: PersonRow[]` |
| `test/introductions.test.ts` (new) | The action, its refusals, both channels, locality |
| `README.md` | A short "What you can do" section: the action groups, ongoing commitments, the hours budget |
| `docs/roadmap.md` | Remove the "Granular actions" item. The AI minds item says the free-text layer targets the action catalog (`ACTIONS` in `src/sim/actions.ts`). |

## Change surface

### Action

| Action | Fields | Context | Available when | Effect |
|---|---|---|---|---|
| `introduce` | `person` (context), `other` (person, source `contacts`) | person | Both are contacts and different people; neither has the other among their static ties; not introduced already; fewer than `MAX_INTRODUCTIONS` | Appends `{ a: person, b: other }` to `player.introductions` |

- Introductions last: unfriending either person doesn't remove one.
- Each introduction costs no hours.

```ts
// Player: introductions: { a: number; b: number }[] — in slot order; at most MAX_INTRODUCTIONS
```

### Rules (`commitments.ts`)

For introduction slot `s`, in each direction (`dir` 0: `a` receives from `b`; `dir` 1: `b` receives from `a`):
- **Labor phase**, after the labor-market loop: if the receiver is of working age and unemployed, the giver's employer has an opening, and `rnd(seed, receiver, day, P.INTRO, 4s + dir) < INTRO_JOB_P`, the receiver is hired there, with an event.
- **Idea phase**, after the per-person loop: if the giver held the idea yesterday (`idea`), the receiver holds it in neither `idea` nor `next`, and `rnd(seed, receiver, day, P.INTRO, 4s + 2 + dir) < INTRO_IDEA_P × IDEA_BASE_P × ideaStrength × openness[receiver]`, the receiver adopts into `next`.

Sub-keys `4s + 0…3` keep draws unique for a person who is in several introductions. The cost is O(introductions) per phase.

### Tuning constants (`config.ts`)

| Name | Unit | Value | Reason |
|---|---|---|---|
| `INTRO_JOB_P` | probability per day | 0.15 | The chance a job seeker asks any one given tie: `JOB_SEARCH_TIES` / mean ties (3 / 20) |
| `INTRO_IDEA_P` | probability per day | 0.1 | The chance a person hears from any one given tie: `IDEA_SAMPLES` / mean ties (2 / 20) |
| `MAX_INTRODUCTIONS` | pairs | 50 | One for every three contacts at `MAX_CONTACTS`; bounds the daily cost |

Mean ties = `MIN_TIES + 0.5 × MAX_EXTRA_TIES` = 20.

### Measurable impact

- Introductions live on `Player`, so they exist only in the factual world.
- Draws are keyed by the receiver under the new purpose 66.
- The idea rule reads yesterday's buffer and writes today's.

## Verification

Tests in `test/introductions.test.ts`:
- Refusals:
  - a non-contact;
  - the same person twice;
  - two people already tied (set up by hand: a contact, plus one of their static ties added as a contact with `addContact`);
  - a pair already introduced;
  - the cap reached.
- Job channel: the receiver is made unemployed by hand, and the giver's employer gets an opening by hand (raise its `ext` and `revEma`, keep its capacity above its headcount). Within 60 days the receiver works at the giver's employer.
- Idea channel:
  - Setup: two worlds entered identically; in both, the givers of `MAX_INTRODUCTIONS` introductions hold the idea and `ideaStrength` is 1; only one world has the introductions.
  - After 30 days, that world has more idea holders.
  - Adoption only grows with the number of holders, and draws are keyed, so its holders are a superset of the other world's at every day.
- Locality: after one day, an introduction changes fewer than 2% of people (`exactDiff`).

Bench: within 3% of the step's baseline (median of 3 runs before and after).

Screenshots (default 1M world, light and dark mode):
- a contact's person card with the introduce form (a select of your other contacts) and the people they were introduced to.

Docs: the README section and the roadmap edit read correctly and match the shipped actions.
