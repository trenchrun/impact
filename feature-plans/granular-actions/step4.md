# Step 4: Relationships and help

## Goal

You can befriend or unfriend a specific person, spend time with them, mentor them, help them find a job, and persuade them of your idea. Mentoring changes their education, so education becomes per-world state.

## Files affected

| File | Change |
|---|---|
| `src/sim/player.ts` | `befriend`, `unfriend`, `removeContact` |
| `src/sim/people.ts` | Handlers: `spendTime`, `mentor`, `helpFindJob` |
| `src/sim/ideas.ts` | `persuade` |
| `src/sim/actions.ts` | Catalog entries for the six actions |
| `src/sim/commitments.ts` | Kinds `spendTime`, `mentor`, `jobHelp`, with their daily rules and cleanup |
| `src/sim/world.ts` | `WorldState.edu` (dynamic education); `LINK.CLOSE` and its wellbeing bonus |
| `src/sim/config.ts` | Constants below |
| `src/sim/rng.ts` | `P.BEFRIEND = 61`, `P.PERSUADE = 62`, `P.JOB_HELP = 63` |
| `src/sim/impact.ts` | A changed education level counts as a life that differs |
| `src/sim/inspect.ts` | `ContactView.close`; `LifeView.edu` read from the dynamic state |
| `test/helpers.ts` | `exactDiff` also compares `edu` |
| `test/relationships.test.ts` (new) | Every action and commitment below, its refusals, its locality |

## Change surface

### Actions

| Action | Fields | Context | Duration | Available when | Effect |
|---|---|---|---|---|---|
| `befriend` | `person` | person | once | Not a contact; below `MAX_CONTACTS` | Succeeds if `rnd(seed, person, day, P.BEFRIEND) < min(1, BEFRIEND_P × (0.5 + your sociability) × (0.5 + theirs))`, then `addContact`. Otherwise "… wasn't interested today." |
| `unfriend` | `person` | person | once | A contact | `removeContact`; ends your `spendTime`, `mentor` and `jobHelp` commitments for them and names them in the message. A loan stays. |
| `spendTime` | `person` | person | ongoing | A contact; none yet; `SPEND_TIME_HOURS` free | Commitment `spendTime`; sets `LINK.CLOSE` |
| `mentor` | `person` | person | ongoing | A contact; their `edu < 3`; none yet; `MENTOR_HOURS` free | Commitment `mentor` |
| `helpFindJob` | `person` | person | ongoing | A contact; working age; unemployed; none yet; `JOB_HELP_HOURS` free | Commitment `jobHelp` |
| `persuade` | `person` | person | once | A contact; you have an idea; they don't hold it | Succeeds if `rnd(seed, person, day, P.PERSUADE) < SHARE_CONVINCE_P × ideaStrength × openness`. Sets their `idea` in the current buffer and increments `ideaCount`, as `shareIdea` does. |

`befriend` and `persuade` draw keyed by the target person, with sub-key 0. Repeating an attempt on the same day gives the same answer.

```ts
/** Removes a contact and clears their link flags; false if they weren't one. */
export function removeContact(world: World, player: Player, person: number): boolean
```

### Commitment rules (`commitments.ts`)

| Kind | Fields | Phase | Daily rule | Ends |
|---|---|---|---|---|
| `spendTime` | `person` | — | None. `LINK.CLOSE` stays set while it lasts. | By you or `unfriend`; clears `LINK.CLOSE` |
| `mentor` | `person`, `days` | labor | `days + 1`. At `MENTOR_DAYS`, their `edu + 1` and `days = 0`, with an event. | Their `edu` reaches 3: event |
| `jobHelp` | `person` | labor | See below | They are employed (by any route) or past working age: event |

The `jobHelp` daily rule runs after the labor-market loop:
1. If one of your businesses has an opening, they are hired there.
2. Otherwise, for `k` in `0 … JOB_HELP_TIES − 1`, pick a contact `t = ties[⌊rnd(seed, person, day, P.JOB_HELP, k) × ties.length⌋]`. If `t`'s employer has an opening, hire them there and stop.
3. A hire updates the employer's headcount and openings like the labor market does, and the event names the contact who helped.

### State (`world.ts`)

- `WorldState.edu: Uint8Array`:
  - education level 0–3, dynamic;
  - `initState` copies it from `Population.edu`, so day 0 doesn't change;
  - the income loop reads `s.edu` where it read `pop.edu`;
  - `cloneState` copies it;
  - `Population.edu` stays as the generated value.
- `LINK.CLOSE = 2`. The bonus table gives `CLOSE_FRIEND_BONUS` when `CLOSE` is set, otherwise `FRIEND_BONUS` when `FRIEND` is set.

### Tuning constants (`config.ts`)

| Name | Unit | Value | Reason |
|---|---|---|---|
| `BEFRIEND_P` | probability | 0.6 | Chance between two average-sociability people; ranges from 0.15 to 1 |
| `SPEND_TIME_HOURS` | h/week | 3 | An evening a week |
| `CLOSE_FRIEND_BONUS` | wellbeing | 0.08 | Twice `FRIEND_BONUS`: close friendships matter most to wellbeing |
| `MENTOR_HOURS` | h/week | 4 | One session a week, plus preparation |
| `MENTOR_DAYS` | days per level | 180 | Six months of steady mentoring per level; one level is +0.15 on the wage multiplier |
| `JOB_HELP_HOURS` | h/week | 2 | Asking around |
| `JOB_HELP_TIES` | contacts asked per day | 5 | More than the 3 a person asks alone (`JOB_SEARCH_TIES`): your network adds to theirs |

### Measurable impact

- `edu` and `link` change only in the factual world.
- The income loop reads `s.edu` where it read `pop.edu`, at the same cost, so the per-person loops get no extra work.
- New purposes 61–63, keyed by the target person, with distinct sub-keys within each purpose.

## Verification

Tests in `test/relationships.test.ts`:
- `befriend`:
  - set up by hand with both sociabilities at the maximum: succeeds;
  - a contact can't be befriended;
  - at `MAX_CONTACTS`, refused.
- `unfriend`: removes the contact, clears their link flags, ends their `spendTime` and `mentor` commitments, and keeps a loan to them.
- `spendTime`: the person's wellbeing rises above their counterfactual within 30 days; ending it clears `CLOSE`.
- `mentor`: after `MENTOR_DAYS` days, `edu` is one higher in the factual world and unchanged in the counterfactual; refused at `edu` 3.
- `helpFindJob`: with an unemployed contact and an opening set up by hand at one of your businesses (raise its `ext` and `revEma` and keep its capacity above its headcount, so the opening survives the firm phase), they are employed the next day, the commitment has ended, and an event is in `player.events`. Refused for an employed contact.
- `persuade`: refused without an idea, or when the person already holds it. With openness and idea strength set by hand to 1, it succeeds, and the person holds the idea only in the factual world.
- The hours budget: `spendTime`, `mentor` and `helpFindJob` are refused when they don't fit your free hours.
- `measureImpact` counts a person whose `edu` was changed by hand as touched.
- Zero impact: a world without a player still has zero impact (`test/sim.test.ts`, unchanged). The equilibrium test still holds with `edu` read from the state.

Bench: within 3% of the step's baseline (median of 3 runs before and after).

Screenshots (default 1M world, light and dark mode):
- a contact's person card with the relationship forms and their education in both columns;
- a stranger's card, where `befriend` is enabled and the contact-only actions are disabled with reasons;
- the commitments list with mentoring and job help.
