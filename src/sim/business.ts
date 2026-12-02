/** Player actions on the businesses you run: opening, expanding, wages, hiring, firing and closing. */
import type { ActionResult } from './actions.ts';
import { money } from './commitments.ts';
import {
  BUSINESS_AMBITION_SLOTS,
  BUSINESS_BASE_SLOTS,
  BUSINESS_EXT_PER_DOLLAR,
  BUSINESS_WAGE_BASE,
  BUSINESS_WAGE_GENEROSITY,
  BUSINESS_WEIGHT_PER_SLOT,
  DOLLARS_PER_SLOT,
  FIRM_MAX_CAPACITY,
  LABOR_SHARE,
  RETIRE_AGE,
  WAGE_LEVELS,
  WORK_AGE,
} from './config.ts';
import { ageOn, nameOf } from './population.ts';
import { wageMultiplier, type Player, type World } from './world.ts';

/** How a new business's wage compares with the market wage (see WAGE_LEVELS). */
export type WageLevel = keyof typeof WAGE_LEVELS;

function employ(world: World, person: number, firm: number): void {
  const F = world.s.firms;
  const old = world.s.employer[person];
  if (old >= 0) F.headcount[old]--;
  world.s.employer[person] = firm;
  F.headcount[firm]++;
  if (F.vacancies[firm] > 0) F.vacancies[firm]--;
}

/** Opens a business in `cell` that hires your unemployed contacts first; its wage follows the local wage, the level and your generosity. */
export function startBusiness(world: World, player: Player, cell: number, investment: number, wageLevel: WageLevel): ActionResult {
  const { pop, s } = world;
  const F = s.firms;
  const { ambition, generosity } = player.spec.traits;
  const f = F.count++;
  player.wealth -= investment;
  F.cell[f] = cell;
  F.capacity[f] = Math.min(FIRM_MAX_CAPACITY, Math.round(BUSINESS_BASE_SLOTS + ambition * BUSINESS_AMBITION_SLOTS + investment / DOLLARS_PER_SLOT));
  F.wage[f] = s.cellWage[cell] * WAGE_LEVELS[wageLevel] * (BUSINESS_WAGE_BASE + BUSINESS_WAGE_GENEROSITY * generosity);
  F.unitCost[f] = F.wage[f];
  // A new business takes part of local demand from existing ones (displacement)
  // and brings in some new demand from outside, scaled by investment and drive.
  F.weight[f] = F.capacity[f] * BUSINESS_WEIGHT_PER_SLOT;
  F.ext[f] = investment * BUSINESS_EXT_PER_DOLLAR * (0.5 + ambition);
  F.playerOwned[f] = 1;
  s.cellWeight[cell] += F.weight[f];
  s.cellFirms[cell].push(f);
  const localShare = (s.cellDemand[cell] * F.weight[f]) / s.cellWeight[cell];
  F.revEma[f] = F.ext[f] + localShare;
  F.revenue[f] = F.revEma[f];
  F.vacancies[f] = Math.min(F.capacity[f], Math.floor((F.revEma[f] * LABOR_SHARE) / F.unitCost[f]));
  player.firms.push(f);

  const hiredNames: string[] = [];
  for (const t of player.ties) {
    if (F.vacancies[f] <= 0) break;
    const age = ageOn(pop, t, s.day);
    if (s.employer[t] >= 0 || age < WORK_AGE || age >= RETIRE_AGE) continue;
    employ(world, t, f);
    hiredNames.push(nameOf(pop.seed, t));
  }
  const hiredText = hiredNames.length
    ? ` You hired ${hiredNames.length === 1 ? 'someone you know' : `${hiredNames.length} people you know`}: ${hiredNames.slice(0, 2).join(' and ')}${hiredNames.length > 2 ? ' and others' : ''}.`
    : ' None of the people you know needed a job.';
  return {
    ok: true,
    message: `You invested ${money(investment)} in a business paying ${money(F.wage[f])} a day, with room for ${F.capacity[f]} workers and ${F.vacancies[f]} open positions left.${hiredText}`,
  };
}

/** Adds a position per DOLLARS_PER_SLOT invested, up to FIRM_MAX_CAPACITY, with the demand weight and outside demand a new business gets. */
export function expandBusiness(world: World, player: Player, firm: number, investment: number): ActionResult {
  const s = world.s;
  const F = s.firms;
  const slots = Math.round(investment / DOLLARS_PER_SLOT);
  if (slots <= 0) return { ok: false, message: `Each new position takes about ${money(DOLLARS_PER_SLOT)}, more than ${money(investment)}.` };
  const added = Math.min(slots, FIRM_MAX_CAPACITY - F.capacity[firm]);
  const weight = added * BUSINESS_WEIGHT_PER_SLOT;
  player.wealth -= investment;
  F.capacity[firm] += added;
  F.weight[firm] += weight;
  s.cellWeight[F.cell[firm]] += weight;
  F.ext[firm] += investment * BUSINESS_EXT_PER_DOLLAR * (0.5 + player.spec.traits.ambition);
  return { ok: true, message: `You invested ${money(investment)} in ${added} more positions; the business now has room for ${F.capacity[firm]} workers.` };
}

/** Sets the business's base wage to `relative` times the local wage, from tomorrow's pay. */
export function setWage(world: World, firm: number, relative: number): ActionResult {
  const s = world.s;
  const F = s.firms;
  F.wage[firm] = s.cellWage[F.cell[firm]] * relative;
  F.unitCost[firm] = F.wage[firm];
  return { ok: true, message: `From tomorrow the business pays ${money(F.wage[firm])} a day before education, ${relative}× the local wage.` };
}

/** Hires the person at your business: the unemployed accept, and someone employed accepts if they would earn more than where they are. */
export function hire(world: World, person: number, firm: number): ActionResult {
  const s = world.s;
  const F = s.firms;
  const name = nameOf(world.pop.seed, person);
  const old = s.employer[person];
  const pay = F.wage[firm] * wageMultiplier(s.edu[person]);
  if (old >= 0 && pay <= F.wage[old] * wageMultiplier(s.edu[person])) {
    return { ok: false, message: `${name} earns more where they are than the ${money(pay)} a day you would pay.` };
  }
  employ(world, person, firm);
  const left = old >= 0 ? ' They left their old job for it.' : '';
  return { ok: true, message: `You hired ${name} at ${money(pay)} a day.${left}` };
}

/** Lets the person go from your business. */
export function fire(world: World, person: number): ActionResult {
  const s = world.s;
  s.firms.headcount[s.employer[person]]--;
  s.employer[person] = -1;
  return { ok: true, message: `You let ${nameOf(world.pop.seed, person)} go.` };
}

/** Closes the business: its workers lose their jobs and it stops trading, keeping its slot; O(people), once. */
export function closeBusiness(world: World, player: Player, firm: number): ActionResult {
  const s = world.s;
  const F = s.firms;
  const cell = F.cell[firm];
  let lost = 0;
  for (let i = 0; i < world.pop.n; i++) {
    if (s.employer[i] !== firm) continue;
    s.employer[i] = -1;
    lost++;
  }

  s.cellWeight[cell] -= F.weight[firm];
  const listed = s.cellFirms[cell].indexOf(firm);
  if (listed >= 0) s.cellFirms[cell].splice(listed, 1);
  F.capacity[firm] = 0;
  F.weight[firm] = 0;
  F.ext[firm] = 0;
  F.headcount[firm] = 0;
  F.vacancies[firm] = 0;
  F.playerOwned[firm] = 0;
  player.firms.splice(player.firms.indexOf(firm), 1);
  const jobs = lost === 1 ? '1 person lost their job' : `${lost} people lost their jobs`;
  return { ok: true, message: `You closed the business; ${jobs}.` };
}
