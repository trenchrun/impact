/** Player actions aimed at a neighborhood or at your own home and household budget. */
import type { ActionResult, Point } from './actions.ts';
import { money } from './commitments.ts';
import { GIVE_AREA_RECIPIENTS, MOVE_COST, SPEND_LEVELS, WORK_AGE } from './config.ts';
import { occupationIncome } from './player.ts';
import { ageOn, cellOf, nameOf } from './population.ts';
import type { Player, SpendLevel, World } from './world.ts';

function adultsIn(world: World, cell: number): number[] {
  const { pop, s } = world;
  const adults: number[] = [];
  for (let j = pop.cellStart[cell]; j < pop.cellStart[cell + 1]; j++) {
    const i = pop.cellAgents[j];
    if (ageOn(pop, i, s.day) >= WORK_AGE) adults.push(i);
  }
  return adults;
}

/** Whether any adult lives in the cell; O(residents of the cell). */
export function hasAdults(world: World, cell: number): boolean {
  const { pop, s } = world;
  for (let j = pop.cellStart[cell]; j < pop.cellStart[cell + 1]; j++) if (ageOn(pop, pop.cellAgents[j], s.day) >= WORK_AGE) return true;
  return false;
}

/** Splits `amount` equally among the GIVE_AREA_RECIPIENTS adults in the cell with the least savings. */
export function giveToNeighbourhood(world: World, player: Player, cell: number, amount: number): ActionResult {
  const s = world.s;
  const recipients = adultsIn(world, cell)
    .sort((a, b) => s.wealth[a] - s.wealth[b])
    .slice(0, GIVE_AREA_RECIPIENTS);
  if (!recipients.length) return { ok: false, message: 'No adults live in this neighborhood.' };
  const each = amount / recipients.length;
  for (const i of recipients) s.wealth[i] += each;
  player.wealth -= amount;
  player.given += amount;
  const first = nameOf(world.pop.seed, recipients[0]);
  if (recipients.length === 1) return { ok: true, message: `You gave ${money(amount)} to ${first}, the only adult in this neighborhood.` };
  return {
    ok: true,
    message: `You gave ${money(each)} each to the ${recipients.length} adults with the least savings in this neighborhood, including ${first}.`,
  };
}

/** Moves your home to `place` for MOVE_COST; your contacts stay, and your occupation's income follows the new local wage. */
export function moveHome(world: World, player: Player, place: Point): ActionResult {
  player.wealth -= MOVE_COST;
  player.x = place.x;
  player.y = place.y;
  player.cell = cellOf(place.x, place.y);
  if (player.shopCell === player.cell) player.shopCell = null;
  player.income = occupationIncome(world, player);
  return {
    ok: true,
    message: `You moved here for ${money(MOVE_COST)}. You still know the same ${player.ties.length} people; your income is now ${money(player.income)} a day.`,
  };
}

/** Makes `cell` where your daily spending goes from tomorrow; your home cell means wherever you live. */
export function shopIn(player: Player, cell: number): ActionResult {
  player.shopCell = cell === player.cell ? null : cell;
  if (player.shopCell === null) return { ok: true, message: 'From tomorrow you do your shopping where you live.' };
  return { ok: true, message: "From tomorrow you do your shopping in this neighborhood, so your spending becomes its businesses' revenue." };
}

/** Sets how much of your usual daily spending you spend, from tomorrow. */
export function setSpending(player: Player, level: SpendLevel): ActionResult {
  player.spendLevel = level;
  const share = Math.round(SPEND_LEVELS[level] * 100);
  return { ok: true, message: `From tomorrow you spend ${share}% of what someone with your income and savings usually spends.` };
}
