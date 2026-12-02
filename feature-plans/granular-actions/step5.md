# Step 5: Neighbourhood and home

## Goal

You can act on a neighbourhood: give to its poorest adults, run an idea campaign there, or move there. You choose where you do your shopping and how much you spend.

## Files affected

| File | Change |
|---|---|
| `src/sim/places.ts` (new) | Handlers: `giveToNeighbourhood`, `moveHome`, `shopIn`, `setSpending` |
| `src/sim/ideas.ts` | `campaign` |
| `src/sim/player.ts` | `occupationIncome` |
| `src/sim/actions.ts` | Catalog entries for the five actions |
| `src/sim/commitments.ts` | Kind `campaign`: daily cost (money phase) and exposure (idea phase); `spreadsIdeas` includes campaigns |
| `src/sim/world.ts` | `Player.shopCell`, `Player.spendLevel`; the player's spending block uses them |
| `src/sim/config.ts` | Constants below |
| `src/sim/rng.ts` | `P.CAMPAIGN = 64` |
| `src/sim/inspect.ts` | `PlayerView.spendLevel` and `PlayerView.shopCell` |
| `test/places.test.ts` (new) | Every action below, its refusals, its locality |
| `CLAUDE.md` | Architecture: add `places.ts` |

## Change surface

### Actions

| Action | Fields | Context | Duration | Available when | Effect |
|---|---|---|---|---|---|
| `giveToNeighbourhood` | `cell`, `amount` (money, now, presets 2k / 10k / 50k) | place | once | The cell has adult residents | Splits `amount` equally among the `GIVE_AREA_RECIPIENTS` adults in the cell with the lowest savings |
| `moveHome` | `place` | place | once | `MOVE_COST` ≤ your savings | Pays `MOVE_COST`. Sets your `x`, `y` and `cell`. Income from an abstract occupation follows the new cell's wage. Contacts stay. |
| `shopIn` | `cell` | place | setting | Always | Your daily spending becomes demand in `cell`. Choosing your home cell resets `shopCell` to `null`, which means "wherever you live". |
| `setSpending` | `level: 'frugal' \| 'normal' \| 'generous'` | self | setting | Always | Your daily spend is `dailySpend × SPEND_LEVELS[level]`, never more than your savings plus income |
| `campaign` | `cell` | place | ongoing | You have an idea; no campaign in this cell yet; `CAMPAIGN_HOURS` free; `CAMPAIGN_COST_PER_DAY` ≤ your savings | Commitment `campaign` |

```ts
/** Daily income from your occupation: the local wage where you live times the occupation's wage factor. */
export function occupationIncome(world: World, player: Player): number
```

Step 6 extends it to a real employer.

### Commitment rule: `campaign` (`commitments.ts`)

- **Money phase.** Pays `CAMPAIGN_COST_PER_DAY`. If you can't, the campaign ends with an event (`ok: false`).
- **Idea phase**, for `j` in `0 … CAMPAIGN_REACH − 1`:
  1. Pick a resident: `r = pickInCell(pop, cell, rnd(seed, cell, day, P.CAMPAIGN, 2j))`.
  2. If `r` holds the idea neither yesterday (`idea`) nor today (`next`), they adopt it if `rnd(seed, cell, day, P.CAMPAIGN, 2j + 1) < ADVOCACY_P × ideaStrength × openness[r]`. Their adoption is written into `next`.
- Draws are keyed by the cell. One campaign per cell keeps sub-keys unique.

### State (`world.ts`)

- `Player.shopCell: number | null` (`null` = home cell).
- `Player.spendLevel: 'frugal' | 'normal' | 'generous'`, `'normal'` on entry.
- The player's spending block, after the income loop, adds today's spend to `cellDemand[shopCell ?? cell]`.

### Tuning constants (`config.ts`)

| Name | Unit | Value | Reason |
|---|---|---|---|
| `GIVE_AREA_RECIPIENTS` | people | 20 | Visible on the neighbourhood list and still a targeted gift |
| `MOVE_COST` | $ | 5,000 | Moving costs plus a deposit: about 6 weeks of an average wage (`BASE_WAGE` 120 $/day) |
| `SPEND_LEVELS` | multiplier on daily spend | frugal 0.7, normal 1, generous 1.3 | ±30% is a noticeable change in lifestyle |
| `CAMPAIGN_HOURS` | h/week | 10 | Canvassing and events most evenings |
| `CAMPAIGN_COST_PER_DAY` | $/day | 100 | Flyers, a venue, materials |
| `CAMPAIGN_REACH` | residents per day | 50 | One person can talk to about this many in a day of canvassing |

### Measurable impact

- Moving and shopping shift your demand between cells, which is local by construction.
- The `poorest` ranking happens once, when you act, within one cell.
- Campaign draws are keyed by the cell, under the new purpose 64.
- Everything is O(`CAMPAIGN_REACH`) per campaign per day, outside the per-person loops.

## Verification

Tests in `test/places.test.ts`:
- `giveToNeighbourhood`:
  - every recipient lives in the cell, and there are at most `GIVE_AREA_RECIPIENTS`;
  - no adult in the cell who got nothing has less in savings than a recipient had before the gift;
  - refused beyond your savings.
- `moveHome`:
  - your cell changes and `MOVE_COST` is paid;
  - moving to a cell with a higher `cellWage` raises an abstract occupation's income;
  - refused with savings below `MOVE_COST`.
- `shopIn`: after one day, the chosen cell's demand is higher in the factual world than in the counterfactual, and your home cell's demand is lower.
- `setSpending`: over one day, `generous` spends more than `normal`, which spends more than `frugal` (three factual worlds from one clone). Spending never exceeds savings plus income.
- `campaign`:
  - after 30 days, the campaign cell has more idea holders than in an identical world without the campaign;
  - the daily cost is paid;
  - with savings set below one day's cost, it ends with an event;
  - refused without an idea, or for a cell that already has a campaign.
- Locality: after one day, `giveToNeighbourhood` changes fewer than 2% of people (`exactDiff`).

Bench: within 3% of the step's baseline (median of 3 runs before and after).

Screenshots (default 1M world, light and dark mode):
- a neighbourhood panel with the place forms, before and after moving home (the home marker moves);
- the commitments list with a campaign;
- the You card showing the spending level.
