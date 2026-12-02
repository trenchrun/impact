# Step 3: Money for people

## Goal

You can give money to a specific person, support them every week, or lend to them and get repaid from their income. Giving to your contacts gets a choice of who receives. What commitments do during the tick reaches the activity log as player events.

## Files affected

| File | Change |
|---|---|
| `src/sim/people.ts` (new) | Handlers: `giveToContacts`, `giveMoney`, `supportRegularly`, `lendMoney` |
| `src/sim/actions.ts` | Catalog entries for these actions; `donate` is replaced by `giveToContacts` |
| `src/sim/commitments.ts` | Kinds `support` and `loan`, with their daily rules |
| `src/sim/world.ts` | `Player.events` |
| `src/sim/config.ts` | Constants below |
| `src/worker.ts` | After each simulated day, sends `player.events` as `log` messages and clears them |
| `scripts/bench.ts` | `donate` → `giveToContacts` with `who: 'poorest'` |
| `test/people.test.ts` (new) | Every action and commitment below, its refusals, its locality |
| `test/sim.test.ts` | "cannot spend money you do not have" uses `giveToContacts` instead of `donate`; the assertion is unchanged |
| `CLAUDE.md` | Architecture: add `people.ts` |

## Change surface

### Actions

| Action | Fields | Context | Duration | Available when | Effect |
|---|---|---|---|---|---|
| `giveToContacts` | `amount` (money, now, presets 500 / 2k / 10k / 50k), `who: 'poorest' \| 'unemployed' \| 'everyone'` | self | once | You know at least one adult in that group | Splits `amount` equally among your adult contacts in the group. For `poorest`, the `DONATE_RECIPIENTS` with the lowest savings. |
| `giveMoney` | `person`, `amount` (money, now, presets 100 / 500 / 2k / 10k) | person | once | Always | Moves `amount` from your savings to theirs |
| `supportRegularly` | `person`, `perWeek` (money, perWeek, presets 50 / 100 / 250 / 500) | person | ongoing | No support for them yet | Commitment `support` |
| `lendMoney` | `person`, `amount` (money, now, presets 500 / 2k / 10k) | person | once | They are a contact, and no loan to them is open | Moves `amount` to them; commitment `loan` with `remaining = amount` |

`player.given` counts gifts and support, but not loans.

### Commitment rules (`commitments.ts`)

| Kind | Fields | Phase | Daily rule | Ends |
|---|---|---|---|---|
| `support` | `person`, `perWeek` | money | Moves `perWeek / 7` from you to them | When you can't pay: event `ok: false` |
| `loan` | `person`, `remaining` | money | If they are employed, they repay `min(remaining, LOAN_REPAY_SHARE × income, max(0, savings))` from their savings to yours | When `remaining` reaches 0: event. Ending it yourself forgives the rest; the message gives the amount. |

Neither costs hours.

### Player events

```ts
export interface PlayerEvent { day: number; text: string; ok: boolean }
// Player: events: PlayerEvent[] — appended by the tick's player phases, drained by the worker
```

### Tuning constants (`config.ts`)

| Name | Unit | Value | Reason |
|---|---|---|---|
| `DONATE_RECIPIENTS` | people | 5 | The value inline in `donate` today |
| `LOAN_REPAY_SHARE` | share of daily income | 0.1 | Repaying a few months of savings takes about a year at a typical wage |

### Measurable impact

- Transfers change only the factual world's `wealth` and `Player`.
- The daily rules cost O(commitments).
- The `poorest` ranking happens once, when you act, over your own contacts.
- No randomness is added.

## Verification

Tests in `test/people.test.ts`:
- `giveMoney`: raises the recipient's savings by the amount and lowers yours by the same; refused beyond your savings.
- `giveToContacts`:
  - `unemployed` reaches only unemployed contacts;
  - `poorest` reaches at most `DONATE_RECIPIENTS`;
  - refused when nobody in the group exists (set up by hand: make every contact employed).
- `supportRegularly`:
  - after 7 days the recipient got `perWeek`;
  - with your savings set below one day's amount, the commitment ends and an event with `ok: false` is in `player.events`;
  - a second one for the same person is unavailable.
- `lendMoney`:
  - with the borrower employed, `remaining` falls each day;
  - with the borrower made unemployed by hand, it stays the same;
  - when repaid, the commitment ends with an event;
  - ending it early forgives the rest;
  - refused for a non-contact.
- Locality: after one day, `giveMoney` to one person changes the recipient and fewer than 2% of people (`exactDiff`).

Bench: within 3% of the step's baseline (median of 3 runs before and after).

Screenshots (default 1M world, light and dark mode):
- a contact's person card with the money forms;
- the commitments list with support and a loan;
- the activity log showing a support event.
