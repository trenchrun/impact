# Step 1: Action catalog, commitments and the hours budget

## Goal

The existing actions run through a typed catalog that parses raw input, validates it and checks availability. Ongoing commitments exist, with idea promotion as the first kind. A weekly hours budget limits what you take on, and contacts are unique and capped. The current hand-built UI keeps working on top of this.

## Files affected

| File | Change |
|---|---|
| `src/sim/actions.ts` (new) | `PlayerAction` union, parameter specs, the `ACTIONS` catalog, `parseAction`, `applyAction`, `performAction`, `whyUnavailable` |
| `src/sim/commitments.ts` (new) | `Commitment` union, hours accounting, `endCommitment`, `commitmentView`, the player-phase hooks the tick calls |
| `src/sim/ideas.ts` (new) | `shareIdea`, moved from `player.ts` (no longer starts promotion), and `promoteIdea` |
| `src/sim/player.ts` | Character and contacts only: unique capped contacts, a meeting counter, the occupation hours; action handlers move out |
| `src/sim/world.ts` | `Player` gains commitments and the meeting counter, loses `advocating`; `WorldState.friend` becomes `link`; the tick calls the player-phase hooks |
| `src/sim/config.ts` | Hours constants, `MAX_CONTACTS`, the idea constants that were inline in `shareIdea` |
| `src/protocol.ts` | `action` carries a `RawAction`; `PlayerView` gains `freeHours` and `commitments`, loses `advocating` |
| `src/worker.ts` | Calls `performAction`; builds the new `PlayerView` fields |
| `src/ui/main.ts` | Idea row: share, then promote daily or stop promoting; free-time row in the player stats |
| `scripts/bench.ts` | Imports from `actions.ts`; adds `promoteIdea` after `shareIdea`, so the benchmark keeps doing what it did before |
| `test/helpers.ts` (new) | `run`, `exactDiff` and the test character, moved from `test/sim.test.ts` |
| `test/actions.test.ts` (new) | Catalog, validation, availability, commitments, hours, contacts |
| `test/sim.test.ts` | Imports `applyAction` from `actions.ts` and the helpers from `helpers.ts`; assertions unchanged |
| `CLAUDE.md` | Architecture: add `actions.ts`, `commitments.ts`, `ideas.ts`; `player.ts` becomes "the character and their contacts" |

## Change surface

### Action union and catalog (`actions.ts`)

```ts
export type PlayerAction =
  | { type: 'startBusiness'; investment: number }
  | { type: 'donate'; amount: number }
  | { type: 'shareIdea'; text: string }
  | { type: 'promoteIdea' }
  | { type: 'makeFriends' }
  | { type: 'endCommitment'; id: number };
export type ActionType = PlayerAction['type'];
export type RawAction = Readonly<Record<string, unknown>>;
export interface Point { x: number; y: number }
export type ActionContext = 'self' | 'person' | 'place' | 'business' | 'firm' | 'commitment';
export interface ContextTargets { person?: number; cell?: number; place?: Point; firm?: number; commitment?: number }
```

`ParamSpec` is a union keyed by `kind`:
- `person`, with `source: 'context' | 'contacts'`
- `cell` and `place`, filled from the context
- `firm`, with `source: 'context' | 'ownedFirms'`
- `commitment`, filled from the context
- `money`: `presets: number[]` and `spend: 'now' | 'perWeek'`. A `now` amount must not exceed your savings.
- `number`: `min`, `max`, `step`, `unit`
- `choice`: `options: readonly { value: V; label: string }[]`
- `text`: `maxLength`

Every spec has a `label`.

`ActionSpec<A>` has:
- `label`
- `description`: one sentence on the effect and the cost, written for a player and for a future model
- `context: ActionContext`
- `duration: 'once' | 'ongoing' | 'setting'`
- `hoursPerWeek` (from `config.ts`)
- `params`: one spec per field of `A` except `type`, with a kind that fits the field's type. Numbers take person, cell, firm, commitment, money or number specs. A string-literal union takes a choice spec listing exactly its values. A free string takes text. A `Point` takes place.
- `unavailable(world, targets): string | null`: preconditions that don't depend on values the user enters. Examples: a character exists, you have an idea, you have enough free hours.

`ACTIONS` has one entry per `ActionType`, enforced by a mapped type over the union.

| Action | Context | Duration | Params |
|---|---|---|---|
| `startBusiness` | self | once | `investment`: money, now, presets 25k / 50k / 100k / 250k |
| `donate` | self | once | `amount`: money, now, presets 500 / 2k / 10k / 50k |
| `shareIdea` | self | once | `text`: text, 80 |
| `promoteIdea` | self | ongoing | — |
| `makeFriends` | self | once | — |
| `endCommitment` | commitment | once | `id`: commitment |

### Entry points (`actions.ts`)

```ts
/** Checks a raw action's type and field types against the catalog, or returns why it is malformed. */
export function parseAction(raw: RawAction): PlayerAction | string
/** Validates values (finite, in range, existing indices, affordable), checks availability, then applies. */
export function applyAction(world: World, action: PlayerAction): ActionResult
/** parseAction, then applyAction. */
export function performAction(world: World, raw: RawAction): ActionResult
/** Why an action can't be taken with these targets right now, or null. */
export function whyUnavailable(world: World, type: ActionType, targets: ContextTargets): string | null

const result = performAction(world, { type: 'donate', amount: 2000 });
```

- Every refusal returns `ok: false` with a message that says why. Nothing is thrown for user input.
- `parseAction` builds the typed action without `any` or double casts.
- Dispatch is exhaustive over `ActionType`: a missing handler is a type error.

### Commitments (`commitments.ts`)

```ts
export type Commitment = { id: number; kind: 'promoteIdea'; since: number };
export type PlayerPhase = 'money' | 'labor';
export interface CommitmentView { id: number; kind: Commitment['kind']; label: string; detail: string; person: number | null; cell: number | null; hoursPerWeek: number; costPerDay: number }

export function hoursUsed(player: Player): number
export function freeHours(player: Player): number
export function endCommitment(world: World, id: number): ActionResult
export function commitmentView(world: World, c: Commitment): CommitmentView
export function runPlayerPhase(world: World, day: number, phase: PlayerPhase): void
/** Adds today's adoptions caused by the player into `next`; returns how many. */
export function runIdeaPhase(world: World, day: number, next: Uint8Array): number
export function spreadsIdeas(player: Player): boolean
```

- `Player` gains `commitments: Commitment[]` and `nextCommitmentId: number`. Ids increase and are never reused.
- `hoursUsed` is your occupation's hours, plus `BUSINESS_HOURS` per business you own, plus each commitment's hours.
- `freeHours` is `WEEK_FREE_HOURS − hoursUsed`. It can't go negative: actions that cost hours are unavailable when they don't fit.
- At most one commitment of a kind per target. For `promoteIdea` there is no target, so at most one.
- Commitments run in id order.

### Tick order (`world.ts`)

The per-person loops don't change. Player work happens at these points:
1. After the income and spending loop: the player's own spending (as now), then `runPlayerPhase(…, 'money')`. Empty in this step.
2. Firm decisions: player-owned profit, as now.
3. After the labor-market loop: `runPlayerPhase(…, 'labor')`. Empty in this step.
4. Wellbeing: unchanged, except the bonus lookup (below).
5. Idea spreading runs when `ideaCount > 0 || spreadsIdeas(player)`. After the per-person loop, `runIdeaPhase` writes into `next`.
   - The `promoteIdea` rule is the current advocacy block, unchanged: for each contact `t` not holding the idea in `next`, adopt if `rnd(seed, t, day, P.ADVOCACY) < ADVOCACY_P × ideaStrength × openness[t]`.
   - A player who promoted daily before this step gets the same draws and results.

### Link flags (`world.ts`)

```ts
export const LINK = { FRIEND: 1 } as const;
// WorldState: link: Uint8Array — per person, bit flags of their relationship with the player (dynamic; factual world only)
```

- It replaces `friend` everywhere: the hiring priority for friends at your firms, and the wellbeing bonus.
- The bonus is read from a 256-entry `Float32Array` precomputed from the flags (`FRIEND` gives `FRIEND_BONUS`). The wellbeing loop does one lookup, where it now does one branch.
- `cloneState` copies `link`.

### Contacts (`player.ts`)

```ts
/** Adds a contact and sets their FRIEND flag; false if already a contact or at MAX_CONTACTS. */
export function addContact(world: World, player: Player, person: number): boolean
```

- `player.ties` holds no duplicates and never exceeds `MAX_CONTACTS`.
- `makeFriends` and `enterWorld` draw candidates with sub-keys from `player.metCount`, which increases with every person met. A duplicate counts as "already knew them". At the cap, `makeFriends` is unavailable, with the reason.
- `entity = pop.n` (the player) and `P.PLAYER_TIE` are unchanged.

### Tuning constants (`config.ts`)

| Name | Unit | Value | Reason |
|---|---|---|---|
| `WEEK_FREE_HOURS` | h/week | 70 | 168 − 56 h sleep − 42 h meals, chores, commuting |
| `OCCUPATION_HOURS` | h/week per occupation | student 35, employee 40, professional 45, entrepreneur 0, retired 0, unemployed 0 | Typical weekly hours. An entrepreneur's time goes to their businesses. |
| `BUSINESS_HOURS` | h/week per business | 15 | An owner-manager. With no job and no commitments, 4 businesses fit. |
| `PROMOTE_IDEA_HOURS` | h/week | 3 | A few conversations a day |
| `MAX_CONTACTS` | people | 150 | Dunbar's number (Dunbar, 1992, *Journal of Human Evolution* 22(6)) |
| `SHARE_CONVINCE_P` | probability | 0.8 | The value inline in `shareIdea` today |
| `IDEA_STRENGTH_MIN` | 0–1 | 0.25 | Idea strength at charisma 0, rising linearly to 1 at charisma 1 (inline today) |

`MAX_PLAYER_FIRMS` stays as the size of the firm arrays, and its refusal stays as a guard.

### Worker message and view

- `ToWorker` `action` becomes `{ type: 'action'; action: RawAction }`.
- `PlayerView` gains `freeHours: number` and `commitments: CommitmentView[]`, and loses `advocating`. Whether you are promoting comes from `commitments`.
- Idea row states:
  - no idea: text input and "Share";
  - shared, not promoting: input disabled, showing the idea; "Promote daily";
  - promoting: "Stop promoting", which sends `endCommitment` with that commitment's id.
- The player stats list gains "Free time" in h/week.

## Verification

Tests in `test/actions.test.ts`, on the 20k population built once per file:
- `parseAction` refuses an unknown type, a missing field and a wrongly typed field, each with a message.
- `applyAction` refuses NaN, zero and negative money; text that is empty after trimming; an unknown commitment id; and money beyond your savings.
- `promoteIdea` is unavailable without an idea, and a second one is unavailable.
- The hours budget, for an entrepreneur:
  - after four businesses, a fifth is refused for lack of hours;
  - `freeHours` drops by `BUSINESS_HOURS` per business and by `PROMOTE_IDEA_HOURS` while promoting;
  - ending the promotion gives the hours back and removes it from the list.
- Promotion adds holders. After 30 days, a world that shares and promotes has more idea holders than an identical world that only shares (planning experiment: 55 vs 27).
- Contacts: calling `makeFriends` many times never produces a duplicate, and it is refused at `MAX_CONTACTS`.

Existing suites:
- `test/sim.test.ts` passes unchanged, apart from its imports. The planning experiment showed an idea that is shared but not promoted still has 27 holders at day 30 (charisma 0.9, 20k people), so "a shared idea exists only in the world with you" still holds.
- `npm run typecheck`.

Bench: the median of 3 `npm run bench` runs after the change is within 3% of the median of 3 before it, in the same session.

Screenshot (`npm run dev`, default 1M world): the idea row in each of its three states, plus the free-time row, in light and dark mode.

## Left for later

- Player events (what commitments do during the tick) arrive with their first producers in step 3.
- `startBusiness` and `donate` keep their shapes until steps 6 and 3.
