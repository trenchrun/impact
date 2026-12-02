# Step 6: Work and business

## Goal

You manage your businesses in detail: open them in any neighbourhood at a chosen wage level, set the wage, hire or fire a named person, expand, close. You can also take a job yourself at a real firm with an opening, which can crowd out someone who would have been hired, and you can quit it or be laid off.

## Files affected

| File | Change |
|---|---|
| `src/sim/business.ts` (new) | `startBusiness` (moved from `player.ts` and reshaped), `expandBusiness`, `setWage`, `hire`, `fire`, `closeBusiness` |
| `src/sim/player.ts` | `takeJob`, `quitJob`; `occupationIncome` covers a real employer |
| `src/sim/actions.ts` | Catalog entries for the eight actions; `startBusiness` moves to the place context |
| `src/sim/commitments.ts` | Your layoff in the labor phase |
| `src/sim/world.ts` | `Player.employer`; the player's money block pays your wage into your employer's bill; `initState` uses `FIRM_MAX_CAPACITY` instead of the literal 400 |
| `src/sim/config.ts` | Constants below |
| `src/sim/rng.ts` | `P.PLAYER_LAYOFF = 65` |
| `src/sim/inspect.ts` | `PlayerView.job`; `FirmRow.youWorkHere` |
| `test/work.test.ts` (new) | Every action below, its refusals, its locality, your layoff |
| `test/sim.test.ts` | The two `startBusiness` calls gain `cell` (the test character's home cell) and `wageLevel: 'market'`; the assertions are unchanged |
| `scripts/bench.ts` | Same change to its `startBusiness` call |
| `CLAUDE.md` | Architecture: add `business.ts` |

## Change surface

### Actions

| Action | Fields | Context | Available when | Effect |
|---|---|---|---|---|
| `startBusiness` | `cell`, `investment` (money, now, presets 25k / 50k / 100k / 250k), `wageLevel: 'low' \| 'market' \| 'high'` | place | `BUSINESS_HOURS` free; a firm slot left | As today, in `cell` rather than your home cell. Wage = `cellWage[cell] × WAGE_LEVELS[wageLevel] × (BUSINESS_WAGE_BASE + BUSINESS_WAGE_GENEROSITY × generosity)`, so `market` reproduces today's wage. You hire your contacts first, as now. |
| `expandBusiness` | `firm` (context), `investment` (money, now, same presets) | business | Capacity below `FIRM_MAX_CAPACITY` | Adds `round(investment / DOLLARS_PER_SLOT)` positions (refused when that rounds to 0), up to the maximum. Weight (and the cell's weight) and outside demand rise by the same formulas as `startBusiness`. |
| `setWage` | `firm` (context), `relative` (number, `SET_WAGE_MIN`–`SET_WAGE_MAX`, step 0.05, unit "× local wage") | business | Always | `wage = unitCost = cellWage × relative` |
| `hire` | `person` (context), `firm` (`ownedFirms`) | person | You own a business; they are of working age and don't already work there; it has room below capacity | An unemployed person accepts. An employed person accepts only if `wage × wageMultiplier(edu) > income`; otherwise "… earns more where they are." They leave their old employer (whose headcount drops), then join yours (headcount +1, openings −1 down to 0). |
| `fire` | `person` (context) | person | They work at one of your businesses | They become unemployed; headcount −1 |
| `closeBusiness` | `firm` (context) | business | Always | Every worker becomes unemployed (one O(people) scan, at action time only). Capacity, weight, outside demand, headcount and openings become 0. The firm leaves its cell's list and your businesses, and `playerOwned` is cleared. The message gives the number of jobs lost. |
| `takeJob` | `firm` (context) | firm | Working age; the firm has an opening and isn't yours; the new job's hours fit your free hours plus your current job's hours | Leaves any current employer. `player.employer = firm`, headcount +1, openings −1. Occupation becomes `employee`, or stays `professional`. |
| `quitJob` | — | self | You have a real employer, or an abstract `student`, `employee` or `professional` occupation | Leaves your employer; occupation becomes `unemployed` |

- `closeBusiness` frees `BUSINESS_HOURS`.
- A closed firm keeps its slot: `F.count` doesn't shrink, and its zero weight and outside demand keep it inert in the tick.

### Your job in the tick

- **Money block** (`world.ts`, before your spending): `player.income = occupationIncome(world, player)`. With a real employer that is `F.wage[employer] × OCCUPATIONS[occupation].wageFactor`, added to `F.bill[employer]`.
- **Labor phase** (`commitments.ts`): if you have an employer with `firePressure > 0` and `rnd(seed, pop.n, day, P.PLAYER_LAYOFF) < LAYOFF_RATE × firePressure`, you lose the job and become `unemployed`, with an event (`ok: false`).
- Because you count in your employer's headcount, its hiring and layoffs take you into account.

### State and view

- `Player.employer: number` (−1 = none; the job you start with is abstract).
- `PlayerView.job: { firm: number; wage: number } | null`.
- `FirmRow.youWorkHere: boolean`.

### Tuning constants (`config.ts`)

| Name | Unit | Value | Reason |
|---|---|---|---|
| `FIRM_MAX_CAPACITY` | workers | 400 | The literal in `initState` and `startBusiness` today |
| `BUSINESS_BASE_SLOTS` | workers | 3 | Inline in `startBusiness` today |
| `BUSINESS_AMBITION_SLOTS` | workers at ambition 1 | 20 | Inline today |
| `DOLLARS_PER_SLOT` | $ per position | 25,000 | Inline today |
| `BUSINESS_WEIGHT_PER_SLOT` | demand weight per position | 0.5 | Inline today |
| `BUSINESS_EXT_PER_DOLLAR` | $/day of outside demand per $ invested | 0.012 | Inline today |
| `BUSINESS_WAGE_BASE` | × local wage | 0.9 | Inline today |
| `BUSINESS_WAGE_GENEROSITY` | × local wage at generosity 1 | 0.3 | Inline today |
| `WAGE_LEVELS` | multiplier | low 0.85, market 1, high 1.2 | ±15–20% sits within the spread of firm wages at generation (σ 0.15 log) |
| `SET_WAGE_MIN`, `SET_WAGE_MAX` | × local wage | 0.5, 2.0 | From well below benefits-plus to twice the local wage |

All the inline values move unchanged, so worlds and existing playthroughs stay the same.

### Measurable impact

- Every change is to the factual world's firms, employment and `Player`.
- Hiring and firing a named person are local by construction.
- Your layoff draw is keyed by the player entity under the new purpose 65.
- Your job adds O(1) work to the money and labor phases.

## Verification

Tests in `test/work.test.ts`. To create an opening that survives the tick's firm phase, raise the firm's `ext` and `revEma` by hand and keep its capacity above its headcount.
- `startBusiness`:
  - in a cell other than home, creates a firm in that cell;
  - `high` pays more than `market`, which pays more than `low`;
  - refused without free hours.
- `expandBusiness`: raises capacity; refused at `FIRM_MAX_CAPACITY` (set by hand) and for an investment below `DOLLARS_PER_SLOT`.
- `setWage`: raising it raises your workers' income the next day; values outside the range are refused.
- `hire`:
  - an unemployed person is hired;
  - an employed person earning less accepts, and their old employer's headcount drops by one;
  - one earning more refuses;
  - refused at capacity.
- `fire`: the person is unemployed; refused for someone who doesn't work for you.
- `closeBusiness`: every former worker is unemployed, the business is gone from your list, its cell's weight fell by its weight, and your free hours rose by `BUSINESS_HOURS`.
- `takeJob`:
  - your employer's headcount rises by one;
  - the next day your income equals that firm's wage times your occupation factor;
  - refused at your own business, at a firm without openings, and when the hours don't fit.
- `quitJob`: occupation `unemployed`, the employer's headcount drops by one, and the next day's income is below what the job paid.
- Layoff: after your employer's `ext` and `revEma` are cut by hand so it is over budget, you are laid off within 200 days, with an event.
- Locality: after one day, `hire` of one person changes fewer than 2% of people (`exactDiff`).

Existing: `test/sim.test.ts` passes with the updated `startBusiness` calls.

Bench: within 3% of the step's baseline (median of 3 runs before and after).

Screenshots (default 1M world, light and dark mode):
- the neighbourhood panel with "Start a business" and firm rows with "Take this job";
- the businesses list with wage, expand and close forms;
- a person card with hire and fire;
- the You card while employed at a firm.
