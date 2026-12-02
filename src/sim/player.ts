/** The player's character and their contacts. The player exists only in the factual world; the counterfactual is
 * a copy taken when they arrive. */
import type { ActionResult } from './actions.ts';
import { endCommitment, money, type Commitment } from './commitments.ts';
import { BEFRIEND_P, MAX_CONTACTS } from './config.ts';
import { ageOn, cellOf, nameOf, pickContact } from './population.ts';
import { P, rnd } from './rng.ts';
import { LINK, type Player, type World } from './world.ts';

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

/** The player's entity id for keyed randomness: one past the last person. */
export function playerEntity(world: World): number {
  return world.pop.n;
}

/** Your age in years today. */
export function playerAge(world: World, player: Player): number {
  return player.spec.age + Math.floor(world.s.day / 365);
}

/** Adds a contact and sets their FRIEND flag; false if already a contact or at MAX_CONTACTS. */
export function addContact(world: World, player: Player, person: number): boolean {
  if (player.ties.length >= MAX_CONTACTS || player.ties.includes(person)) return false;
  player.ties.push(person);
  world.s.link[person] |= LINK.FRIEND;
  return true;
}

/** Removes a contact and clears their link flags; false if they weren't one. */
export function removeContact(world: World, player: Player, person: number): boolean {
  const index = player.ties.indexOf(person);
  if (index < 0) return false;
  player.ties.splice(index, 1);
  world.s.link[person] = 0;
  return true;
}

/** Tries to befriend the person; the chance grows with both your sociabilities, and a retry on the same day gets the same answer. */
export function befriend(world: World, player: Player, person: number): ActionResult {
  const { pop, s } = world;
  const name = nameOf(pop.seed, person);
  const chance = Math.min(1, BEFRIEND_P * (0.5 + player.spec.traits.sociability) * (0.5 + pop.sociability[person]));
  if (rnd(pop.seed, person, s.day, P.BEFRIEND) >= chance) return { ok: false, message: `${name} wasn't interested today.` };
  addContact(world, player, person);
  return { ok: true, message: `You and ${name} became friends. You now know ${player.ties.length} people.` };
}

/** What unfriending someone stops doing for them; a loan to them stays. */
const ENDED_BY_UNFRIEND: Partial<Record<Commitment['kind'], string>> = {
  spendTime: 'spending time with them',
  mentor: 'mentoring them',
  jobHelp: 'helping them find a job',
};

/** Stops being friends with a contact, ending the commitments that need the friendship. */
export function unfriend(world: World, player: Player, person: number): ActionResult {
  const ended: string[] = [];
  for (const c of player.commitments.slice()) {
    const stopped = ENDED_BY_UNFRIEND[c.kind];
    if (stopped && 'person' in c && c.person === person && endCommitment(world, c.id).ok) ended.push(stopped);
  }
  removeContact(world, player, person);
  const also = ended.length ? ` You also stopped ${ended.join(' and ')}.` : '';
  return { ok: true, message: `You are no longer friends with ${nameOf(world.pop.seed, person)}.${also}` };
}

/** Meets up to `count` people near home, stopping at MAX_CONTACTS; returns how many were new contacts. */
export function meetPeople(world: World, player: Player, count: number): number {
  const { pop, s } = world;
  const entity = playerEntity(world);
  let added = 0;
  for (let met = 0; met < count && player.ties.length < MAX_CONTACTS; met++) {
    const k = player.metCount++;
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
    if (addContact(world, player, best)) added++;
  }
  return added;
}

/** Daily income from your occupation: your employer's wage, or else the local wage where you live, times the occupation's wage factor. */
export function occupationIncome(world: World, player: Player): number {
  const base = player.employer >= 0 ? world.s.firms.wage[player.employer] : world.s.cellWage[player.cell];
  return base * OCCUPATIONS[player.spec.occupation].wageFactor;
}

function leaveEmployer(world: World, player: Player): void {
  if (player.employer >= 0) world.s.firms.headcount[player.employer]--;
  player.employer = -1;
}

/** Leaves your job, real or abstract: you become unemployed, on the unemployed income from now on. */
export function loseJob(world: World, player: Player): void {
  leaveEmployer(world, player);
  player.spec.occupation = 'unemployed';
  player.income = occupationIncome(world, player);
}

/** Leaves any current employer for an opening at `firm` as an employee, or still a professional, paid its wage times that factor. */
export function takeJob(world: World, player: Player, firm: number): ActionResult {
  const F = world.s.firms;
  leaveEmployer(world, player);
  player.employer = firm;
  if (player.spec.occupation !== 'professional') player.spec.occupation = 'employee';
  F.headcount[firm]++;
  if (F.vacancies[firm] > 0) F.vacancies[firm]--;
  player.income = occupationIncome(world, player);
  return { ok: true, message: `You took a job at firm ${firm}, paying ${money(player.income)} a day.` };
}

/** Quits your job, real or abstract. */
export function quitJob(world: World, player: Player): ActionResult {
  const firm = player.employer;
  loseJob(world, player);
  const where = firm >= 0 ? ` at firm ${firm}` : '';
  return { ok: true, message: `You quit your job${where}. Your income is now ${money(player.income)} a day.` };
}

/** Place a character into the world. Call on the factual world only. */
export function enterWorld(world: World, spec: CharacterSpec): Player {
  const cell = cellOf(spec.home.x, spec.home.y);
  const player: Player = {
    spec: { ...spec },
    x: spec.home.x,
    y: spec.home.y,
    cell,
    ties: [],
    metCount: 0,
    wealth: spec.wealth,
    income: 0,
    spend: 0,
    shopCell: null,
    spendLevel: 'normal',
    firms: [],
    employer: -1,
    idea: null,
    introductions: [],
    commitments: [],
    nextCommitmentId: 1,
    given: 0,
    events: [],
  };
  player.income = occupationIncome(world, player);
  world.player = player;
  meetPeople(world, player, Math.round(10 + spec.traits.sociability * 40));
  return player;
}
