/** The player's character and actions. The player exists only in the factual world; the counterfactual is
 * a copy taken when they arrive. */
import { LABOR_SHARE, MAX_PLAYER_FIRMS, RETIRE_AGE, WORK_AGE } from './config.ts';
import { ageOn, cellOf, nameOf, pickContact } from './population.ts';
import { P, rnd } from './rng.ts';
import type { Player, World } from './world.ts';

export interface Traits {
  sociability: number;
  ambition: number;
  generosity: number;
  charisma: number;
}

export const OCCUPATIONS = {
  student: { label: 'Student', wageFactor: 0.3 },
  employee: { label: 'Employee', wageFactor: 1.0 },
  professional: { label: 'Professional', wageFactor: 1.8 },
  entrepreneur: { label: 'Entrepreneur', wageFactor: 1.3 },
  retired: { label: 'Retired', wageFactor: 0.6 },
  unemployed: { label: 'Between jobs', wageFactor: 0.4 },
} as const;

export type Occupation = keyof typeof OCCUPATIONS;

export interface CharacterSpec {
  name: string;
  age: number;
  /** Free text. Not interpreted yet; reserved for an optional model that turns it into traits. */
  description: string;
  occupation: Occupation;
  traits: Traits;
  wealth: number;
  home: { x: number; y: number };
}

export type PlayerAction =
  | { type: 'startBusiness'; investment: number }
  | { type: 'donate'; amount: number }
  | { type: 'shareIdea'; text: string }
  | { type: 'stopAdvocating' }
  | { type: 'makeFriends' };

export interface ActionResult {
  ok: boolean;
  message: string;
}

const money = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;

/** The player's entity id for keyed randomness: one past the last person. */
function playerEntity(world: World): number {
  return world.pop.n;
}

function addFriends(world: World, player: Player, count: number): number {
  const { pop, s } = world;
  const entity = playerEntity(world);
  const start = player.ties.length;
  for (let k = start; k < start + count; k++) {
    // Draw three candidates and keep the one closest to your age.
    let best = -1;
    let bestGap = Infinity;
    for (let c = 0; c < 3; c++) {
      const t = pickContact(pop, entity, player.cell, P.PLAYER_TIE, 3 * k + c);
      const gap = Math.abs(ageOn(pop, t, s.day) - player.spec.age);
      if (gap < bestGap) {
        best = t;
        bestGap = gap;
      }
    }
    player.ties.push(best);
    s.friend[best] = 1;
  }
  return count;
}

/** Place a character into the world. Call on the factual world only. */
export function enterWorld(world: World, spec: CharacterSpec): Player {
  const cell = cellOf(spec.home.x, spec.home.y);
  const player: Player = {
    spec,
    x: spec.home.x,
    y: spec.home.y,
    cell,
    ties: [],
    wealth: spec.wealth,
    income: world.s.cellWage[cell] * OCCUPATIONS[spec.occupation].wageFactor,
    spend: 0,
    firms: [],
    idea: null,
    advocating: false,
    given: 0,
  };
  world.player = player;
  addFriends(world, player, Math.round(10 + spec.traits.sociability * 40));
  return player;
}

export function applyAction(world: World, action: PlayerAction): ActionResult {
  const player = world.player;
  if (!player) return { ok: false, message: 'Create a character first.' };
  switch (action.type) {
    case 'startBusiness':
      return startBusiness(world, player, action.investment);
    case 'donate':
      return donate(world, player, action.amount);
    case 'shareIdea':
      return shareIdea(world, player, action.text);
    case 'stopAdvocating':
      player.advocating = false;
      return { ok: true, message: 'You stopped promoting your idea. It now lives or dies on its own.' };
    case 'makeFriends': {
      const added = addFriends(world, player, Math.round(4 + player.spec.traits.sociability * 8));
      return { ok: true, message: `You got to know ${added} new people. You now know ${player.ties.length}.` };
    }
  }
}

function startBusiness(world: World, player: Player, investment: number): ActionResult {
  const { pop, s } = world;
  const F = s.firms;
  if (!(investment > 0)) return { ok: false, message: 'Choose how much to invest.' };
  if (investment > player.wealth) return { ok: false, message: `You only have ${money(player.wealth)}.` };
  if (F.count >= F.cell.length) return { ok: false, message: 'You already run as many businesses as this world supports.' };
  if (player.firms.length >= MAX_PLAYER_FIRMS) return { ok: false, message: 'Too many businesses.' };

  const { ambition, generosity } = player.spec.traits;
  const c = player.cell;
  const f = F.count++;
  player.wealth -= investment;
  F.cell[f] = c;
  F.capacity[f] = Math.min(400, Math.round(3 + ambition * 20 + investment / 25000));
  F.wage[f] = s.cellWage[c] * (0.9 + 0.3 * generosity);
  F.unitCost[f] = F.wage[f];
  // A new business takes part of local demand from existing ones (displacement)
  // and brings in some new demand from outside, scaled by investment and drive.
  F.weight[f] = F.capacity[f] * 0.5;
  F.ext[f] = investment * 0.012 * (0.5 + ambition);
  F.playerOwned[f] = 1;
  s.cellWeight[c] += F.weight[f];
  s.cellFirms[c].push(f);
  const localShare = (s.cellDemand[c] * F.weight[f]) / s.cellWeight[c];
  F.revEma[f] = F.ext[f] + localShare;
  F.revenue[f] = F.revEma[f];
  F.vacancies[f] = Math.min(F.capacity[f], Math.floor((F.revEma[f] * LABOR_SHARE) / F.unitCost[f]));
  player.firms.push(f);

  // You hire people you know first.
  const hiredNames: string[] = [];
  for (const t of player.ties) {
    if (F.vacancies[f] <= 0) break;
    const age = ageOn(pop, t, s.day);
    if (s.employer[t] >= 0 || age < WORK_AGE || age >= RETIRE_AGE) continue;
    s.employer[t] = f;
    F.headcount[f]++;
    F.vacancies[f]--;
    hiredNames.push(nameOf(pop.seed, t));
  }
  const hiredText = hiredNames.length
    ? ` You hired ${hiredNames.length === 1 ? 'someone you know' : `${hiredNames.length} people you know`}: ${hiredNames.slice(0, 2).join(' and ')}${hiredNames.length > 2 ? ' and others' : ''}.`
    : ' None of the people you know needed a job.';
  return {
    ok: true,
    message: `You invested ${money(investment)} in a business with room for ${F.capacity[f]} workers and ${F.vacancies[f]} open positions left.${hiredText}`,
  };
}

function donate(world: World, player: Player, amount: number): ActionResult {
  const { pop, s } = world;
  if (!(amount > 0)) return { ok: false, message: 'Choose an amount to give.' };
  if (amount > player.wealth) return { ok: false, message: `You only have ${money(player.wealth)}.` };
  const adults = [...new Set(player.ties)].filter((t) => ageOn(pop, t, s.day) >= WORK_AGE);
  if (adults.length === 0) return { ok: false, message: 'You do not know any adults to give to yet.' };
  adults.sort((a, b) => s.wealth[a] - s.wealth[b]);
  const recipients = adults.slice(0, 5);
  const each = amount / recipients.length;
  for (const t of recipients) s.wealth[t] += each;
  player.wealth -= amount;
  player.given += amount;
  return {
    ok: true,
    message: `You gave ${money(each)} each to the ${recipients.length} people you know who were struggling most, including ${nameOf(pop.seed, recipients[0])}.`,
  };
}

function shareIdea(world: World, player: Player, text: string): ActionResult {
  const { pop, s } = world;
  const idea = text.trim();
  if (!idea) return { ok: false, message: 'Write the idea down first.' };
  if (player.idea) return { ok: false, message: `You are already spreading "${player.idea}". One cause at a time for now.` };
  player.idea = idea;
  player.advocating = true;
  s.ideaStrength = 0.25 + 0.75 * player.spec.traits.charisma;
  let convinced = 0;
  for (const t of player.ties) {
    if (!s.idea[t] && rnd(pop.seed, t, s.day, P.IDEA_SEED) < 0.8 * s.ideaStrength * pop.openness[t]) {
      s.idea[t] = 1;
      convinced++;
    }
  }
  s.ideaCount += convinced;
  return {
    ok: true,
    message: `You told the people you know about "${idea}". ${convinced} of them were convinced right away.`,
  };
}
