import { describe, expect, it } from 'vitest';
import { applyAction, whyUnavailable } from '../src/sim/actions.ts';
import { freeHours } from '../src/sim/commitments.ts';
import { BUSINESS_HOURS, DOLLARS_PER_SLOT, FIRM_MAX_CAPACITY, RETIRE_AGE, SET_WAGE_MAX, SET_WAGE_MIN, WORK_AGE } from '../src/sim/config.ts';
import { describePlace, describePlayer } from '../src/sim/inspect.ts';
import { OCCUPATIONS, enterWorld, type CharacterSpec } from '../src/sim/player.ts';
import { ageOn, cellOf, generatePopulation } from '../src/sim/population.ts';
import { World, type Player } from '../src/sim/world.ts';
import { exactDiff, run, testCharacter } from './helpers.ts';

const N = 20_000;
const pop = generatePopulation(N, 23);
const someReason = expect.stringMatching(/\S/);

function playing(overrides: Partial<CharacterSpec> = {}): { world: World; player: Player } {
  const world = World.create(pop);
  return { world, player: enterWorld(world, testCharacter(pop, overrides)) };
}

const age = (world: World, i: number) => ageOn(pop, i, world.s.day);
const workingAge = (world: World, i: number) => age(world, i) >= WORK_AGE && age(world, i) < RETIRE_AGE - 1;
const cityCell = (k: number) => cellOf(pop.cities[k].x, pop.cities[k].y);

function employedStranger(world: World, player: Player, from = 0): number {
  let i = from;
  while (player.ties.includes(i) || !workingAge(world, i) || world.s.employer[i] < 0 || player.firms.includes(world.s.employer[i])) i++;
  return i;
}

function makeUnemployed(world: World, i: number): void {
  world.s.firms.headcount[world.s.employer[i]]--;
  world.s.employer[i] = -1;
}

function jobSeeker(world: World, player: Player): number {
  const i = employedStranger(world, player);
  makeUnemployed(world, i);
  return i;
}

function employAt(world: World, i: number, f: number): void {
  if (world.s.employer[i] >= 0) world.s.firms.headcount[world.s.employer[i]]--;
  world.s.employer[i] = f;
  world.s.firms.headcount[f]++;
}

function business(world: World, player: Player): number {
  expect(applyAction(world, { type: 'startBusiness', cell: player.cell, investment: 25_000, wageLevel: 'market' }).ok).toBe(true);
  return player.firms[player.firms.length - 1];
}

function withOpenings(world: World, f: number, room = 10): void {
  const F = world.s.firms;
  F.capacity[f] = F.headcount[f] + room;
  F.ext[f] += 50_000;
  F.revEma[f] += 50_000;
  F.vacancies[f] = room;
}

function otherFirm(world: World, player: Player): number {
  return world.s.employer[employedStranger(world, player)];
}

function residentOf(cell: number): { x: number; y: number } {
  const i = pop.cellAgents[pop.cellStart[cell]];
  return { x: pop.x[i], y: pop.y[i] };
}

describe('startBusiness', () => {
  it('opens the business in the neighborhood you pick, which need not be your own', () => {
    const { world, player } = playing();
    const cell = cityCell(1);
    expect(cell).not.toBe(player.cell);
    expect(applyAction(world, { type: 'startBusiness', cell, investment: 50_000, wageLevel: 'market' }).ok).toBe(true);
    const [f] = player.firms;
    expect(world.s.firms.cell[f]).toBe(cell);
    expect(world.s.cellFirms[cell]).toContain(f);
    expect(world.s.cellFirms[player.cell]).not.toContain(f);
    expect(player.wealth).toBe(200_000 - 50_000);
  });

  it('pays more at a high wage level than at the market level, and more at the market level than a low one', () => {
    const base = World.create(pop);
    const wages = (['low', 'market', 'high'] as const).map((wageLevel) => {
      const world = base.clone();
      const player = enterWorld(world, testCharacter(pop));
      expect(applyAction(world, { type: 'startBusiness', cell: player.cell, investment: 25_000, wageLevel }).ok).toBe(true);
      return world.s.firms.wage[player.firms[0]];
    });
    expect(wages[0]).toBeLessThan(wages[1]);
    expect(wages[1]).toBeLessThan(wages[2]);
  });

  it('is refused without the free hours a business takes', () => {
    const { world, player } = playing({ occupation: 'professional' });
    business(world, player);
    expect(freeHours(player)).toBeLessThan(BUSINESS_HOURS);
    const wealth = player.wealth;
    expect(whyUnavailable(world, 'startBusiness', { cell: player.cell })).toEqual(someReason);
    expect(applyAction(world, { type: 'startBusiness', cell: player.cell, investment: 25_000, wageLevel: 'market' }).ok).toBe(false);
    expect(player.firms).toHaveLength(1);
    expect(player.wealth).toBe(wealth);
  });
});

describe('expandBusiness', () => {
  it('adds a position per DOLLARS_PER_SLOT invested, and raises its demand weight and outside demand', () => {
    const { world, player } = playing();
    const f = business(world, player);
    const F = world.s.firms;
    const [capacity, ext, cellWeight, wealth] = [F.capacity[f], F.ext[f], world.s.cellWeight[F.cell[f]], player.wealth];
    expect(applyAction(world, { type: 'expandBusiness', firm: f, investment: 4 * DOLLARS_PER_SLOT }).ok).toBe(true);
    expect(F.capacity[f]).toBe(capacity + 4);
    expect(F.ext[f]).toBeGreaterThan(ext);
    expect(world.s.cellWeight[F.cell[f]]).toBeGreaterThan(cellWeight);
    expect(player.wealth).toBe(wealth - 4 * DOLLARS_PER_SLOT);
  });

  it('is refused at FIRM_MAX_CAPACITY, and for an investment too small for one position', () => {
    const { world, player } = playing();
    const f = business(world, player);
    const F = world.s.firms;
    const wealth = player.wealth;
    F.capacity[f] = FIRM_MAX_CAPACITY;
    expect(whyUnavailable(world, 'expandBusiness', { firm: f })).toEqual(someReason);
    expect(applyAction(world, { type: 'expandBusiness', firm: f, investment: DOLLARS_PER_SLOT }).ok).toBe(false);
    F.capacity[f] = 20;
    expect(whyUnavailable(world, 'expandBusiness', { firm: f })).toBeNull();
    expect(applyAction(world, { type: 'expandBusiness', firm: f, investment: DOLLARS_PER_SLOT / 4 }).ok).toBe(false);
    expect(F.capacity[f]).toBe(20);
    expect(player.wealth).toBe(wealth);
  });
});

describe('setWage', () => {
  it("raising it raises your workers' income the next day", () => {
    const { world, player } = playing();
    const f = business(world, player);
    withOpenings(world, f);
    const worker = employedStranger(world, player);
    employAt(world, worker, f);
    world.tick();
    const before = world.s.income[worker];
    expect(applyAction(world, { type: 'setWage', firm: f, relative: SET_WAGE_MAX }).ok).toBe(true);
    world.tick();
    expect(world.s.income[worker]).toBeGreaterThan(before);
  });

  it('refuses a value outside its range', () => {
    const { world, player } = playing();
    const f = business(world, player);
    const wage = world.s.firms.wage[f];
    for (const relative of [SET_WAGE_MIN - 0.01, SET_WAGE_MAX + 0.01, NaN]) {
      expect(applyAction(world, { type: 'setWage', firm: f, relative }).ok).toBe(false);
    }
    expect(world.s.firms.wage[f]).toBe(wage);
  });
});

describe('hire', () => {
  it('hires an unemployed person', () => {
    const { world, player } = playing();
    const f = business(world, player);
    withOpenings(world, f);
    const p = jobSeeker(world, player);
    const headcount = world.s.firms.headcount[f];
    expect(whyUnavailable(world, 'hire', { person: p })).toBeNull();
    expect(applyAction(world, { type: 'hire', person: p, firm: f }).ok).toBe(true);
    expect(world.s.employer[p]).toBe(f);
    expect(world.s.firms.headcount[f]).toBe(headcount + 1);
  });

  it('hires someone employed who would earn more with you, and their old employer loses a worker', () => {
    const { world, player } = playing();
    const F = world.s.firms;
    const f = business(world, player);
    withOpenings(world, f);
    const p = employedStranger(world, player);
    const g = world.s.employer[p];
    F.wage[f] = F.wage[g] * 2;
    const [ours, theirs] = [F.headcount[f], F.headcount[g]];
    expect(applyAction(world, { type: 'hire', person: p, firm: f }).ok).toBe(true);
    expect(world.s.employer[p]).toBe(f);
    expect(F.headcount[g]).toBe(theirs - 1);
    expect(F.headcount[f]).toBe(ours + 1);
  });

  it('is turned down by someone who earns more where they are', () => {
    const { world, player } = playing();
    const F = world.s.firms;
    const f = business(world, player);
    withOpenings(world, f);
    const p = employedStranger(world, player);
    const g = world.s.employer[p];
    F.wage[f] = F.wage[g] / 2;
    const [ours, theirs] = [F.headcount[f], F.headcount[g]];
    const result = applyAction(world, { type: 'hire', person: p, firm: f });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/\S/);
    expect(world.s.employer[p]).toBe(g);
    expect([F.headcount[f], F.headcount[g]]).toEqual([ours, theirs]);
  });

  it('is refused when the business is full', () => {
    const { world, player } = playing();
    const f = business(world, player);
    const p = jobSeeker(world, player);
    world.s.firms.capacity[f] = world.s.firms.headcount[f];
    expect(whyUnavailable(world, 'hire', { person: p, firm: f })).toEqual(someReason);
    expect(applyAction(world, { type: 'hire', person: p, firm: f }).ok).toBe(false);
    expect(world.s.employer[p]).toBe(-1);
  });

  it('is unavailable without a business, and for someone not of working age', () => {
    const { world, player } = playing();
    const p = jobSeeker(world, player);
    expect(whyUnavailable(world, 'hire', { person: p })).toEqual(someReason);
    const f = business(world, player);
    withOpenings(world, f);
    let child = 0;
    while (age(world, child) >= WORK_AGE) child++;
    expect(whyUnavailable(world, 'hire', { person: child })).toEqual(someReason);
    expect(applyAction(world, { type: 'hire', person: child, firm: f }).ok).toBe(false);
    expect(world.s.employer[child]).toBe(-1);
  });
});

describe('fire', () => {
  it('leaves the person unemployed, with one worker fewer', () => {
    const { world, player } = playing();
    const f = business(world, player);
    withOpenings(world, f);
    const p = employedStranger(world, player);
    employAt(world, p, f);
    const headcount = world.s.firms.headcount[f];
    expect(applyAction(world, { type: 'fire', person: p }).ok).toBe(true);
    expect(world.s.employer[p]).toBe(-1);
    expect(world.s.firms.headcount[f]).toBe(headcount - 1);
  });

  it("is refused for someone who doesn't work for you", () => {
    const { world, player } = playing();
    business(world, player);
    const p = employedStranger(world, player);
    const g = world.s.employer[p];
    expect(whyUnavailable(world, 'fire', { person: p })).toEqual(someReason);
    expect(applyAction(world, { type: 'fire', person: p }).ok).toBe(false);
    expect(world.s.employer[p]).toBe(g);
  });
});

describe('closeBusiness', () => {
  it('lays off every worker, leaves your businesses, takes its weight out of its neighborhood and frees its hours', () => {
    const { world, player } = playing();
    const F = world.s.firms;
    const f = business(world, player);
    withOpenings(world, f);
    for (let k = 0; k < 3; k++) employAt(world, employedStranger(world, player), f);
    const staff = Array.from({ length: N }, (_, i) => i).filter((i) => world.s.employer[i] === f);
    const cell = F.cell[f];
    const [cellWeight, weight, free] = [world.s.cellWeight[cell], F.weight[f], freeHours(player)];
    expect(staff.length).toBeGreaterThanOrEqual(3);
    expect(applyAction(world, { type: 'closeBusiness', firm: f }).ok).toBe(true);
    expect(staff.every((i) => world.s.employer[i] === -1)).toBe(true);
    expect(player.firms).not.toContain(f);
    expect(describePlayer(world)?.businesses).toEqual([]);
    expect(world.s.cellWeight[cell]).toBeCloseTo(cellWeight - weight, 6);
    expect(freeHours(player)).toBe(free + BUSINESS_HOURS);
    run(world, 5);
    expect(F.headcount[f]).toBe(0);
  });

  it("refuses to act on a business you don't run", () => {
    const { world, player } = playing();
    const g = otherFirm(world, player);
    const [capacity, wage] = [world.s.firms.capacity[g], world.s.firms.wage[g]];
    expect(whyUnavailable(world, 'closeBusiness', { firm: g })).toEqual(someReason);
    expect(applyAction(world, { type: 'closeBusiness', firm: g }).ok).toBe(false);
    expect(applyAction(world, { type: 'setWage', firm: g, relative: SET_WAGE_MAX }).ok).toBe(false);
    expect(applyAction(world, { type: 'expandBusiness', firm: g, investment: DOLLARS_PER_SLOT }).ok).toBe(false);
    expect([world.s.firms.capacity[g], world.s.firms.wage[g]]).toEqual([capacity, wage]);
  });
});

describe('takeJob', () => {
  it("puts you on the firm's staff as an employee", () => {
    const { world, player } = playing({ occupation: 'unemployed' });
    const g = otherFirm(world, player);
    withOpenings(world, g);
    const headcount = world.s.firms.headcount[g];
    expect(whyUnavailable(world, 'takeJob', { firm: g })).toBeNull();
    expect(applyAction(world, { type: 'takeJob', firm: g }).ok).toBe(true);
    expect(world.s.firms.headcount[g]).toBe(headcount + 1);
    expect(player.employer).toBe(g);
    expect(player.spec.occupation).toBe('employee');
  });

  it("pays you the firm's wage times your occupation's factor the next day, and a professional stays one", () => {
    const { world, player } = playing({ occupation: 'professional' });
    const g = otherFirm(world, player);
    withOpenings(world, g);
    expect(applyAction(world, { type: 'takeJob', firm: g }).ok).toBe(true);
    world.tick();
    expect(player.spec.occupation).toBe('professional');
    expect(player.income).toBeCloseTo(world.s.firms.wage[g] * OCCUPATIONS.professional.wageFactor, 6);
  });

  it('is refused at your own business, at a firm without openings, and when its hours do not fit', () => {
    const { world, player } = playing();
    const F = world.s.firms;
    const f = business(world, player);
    withOpenings(world, f);
    expect(whyUnavailable(world, 'takeJob', { firm: f })).toEqual(someReason);
    expect(applyAction(world, { type: 'takeJob', firm: f }).ok).toBe(false);
    const g = otherFirm(world, player);
    F.vacancies[g] = 0;
    expect(whyUnavailable(world, 'takeJob', { firm: g })).toEqual(someReason);
    expect(applyAction(world, { type: 'takeJob', firm: g }).ok).toBe(false);
    withOpenings(world, g);
    expect(whyUnavailable(world, 'takeJob', { firm: g })).toBeNull();
    business(world, player);
    business(world, player);
    expect(whyUnavailable(world, 'takeJob', { firm: g })).toEqual(someReason);
    expect(applyAction(world, { type: 'takeJob', firm: g }).ok).toBe(false);
    expect(player.employer).toBe(-1);
  });
});

describe('quitJob', () => {
  it('makes you unemployed, takes you off the staff, and the next day pays less than the job did', () => {
    const { world, player } = playing({ occupation: 'unemployed' });
    const g = otherFirm(world, player);
    withOpenings(world, g);
    applyAction(world, { type: 'takeJob', firm: g });
    world.tick();
    const paid = player.income;
    const headcount = world.s.firms.headcount[g];
    expect(applyAction(world, { type: 'quitJob' }).ok).toBe(true);
    expect(player.spec.occupation).toBe('unemployed');
    expect(player.employer).toBe(-1);
    expect(world.s.firms.headcount[g]).toBe(headcount - 1);
    world.tick();
    expect(player.income).toBeLessThan(paid);
  });

  it('works for a job you started with, and is unavailable with no job to quit', () => {
    const student = playing({ occupation: 'student' });
    expect(applyAction(student.world, { type: 'quitJob' }).ok).toBe(true);
    expect(student.player.spec.occupation).toBe('unemployed');
    expect(whyUnavailable(student.world, 'quitJob', {})).toEqual(someReason);
    const { world } = playing({ occupation: 'entrepreneur' });
    expect(whyUnavailable(world, 'quitJob', {})).toEqual(someReason);
    expect(applyAction(world, { type: 'quitJob' }).ok).toBe(false);
  });
});

describe('your layoff', () => {
  it('comes within 200 days once your employer is over budget, with an event', () => {
    const { world, player } = playing({ occupation: 'unemployed' });
    const F = world.s.firms;
    const g = otherFirm(world, player);
    withOpenings(world, g);
    applyAction(world, { type: 'takeJob', firm: g });
    F.ext[g] = 0;
    F.revEma[g] = -1e6; // below zero, so even a lone worker is over budget
    const events = player.events.length;
    for (let d = 0; d < 200 && player.employer >= 0; d++) world.tick();
    expect(player.employer).toBe(-1);
    expect(player.spec.occupation).toBe('unemployed');
    expect(player.events.slice(events).some((e) => !e.ok)).toBe(true);
  });
});

describe('views', () => {
  it("shows your job and pay on the You card, and marks the firm's row in its neighborhood", () => {
    const { world, player } = playing({ occupation: 'unemployed' });
    const F = world.s.firms;
    const g = otherFirm(world, player);
    withOpenings(world, g);
    expect(describePlayer(world)?.job).toBeNull();
    applyAction(world, { type: 'takeJob', firm: g });
    world.tick();
    for (const h of world.s.cellFirms[F.cell[g]]) F.vacancies[h] = 0;
    withOpenings(world, g);
    const job = describePlayer(world)?.job;
    expect(job?.firm).toBe(g);
    expect(job?.wage).toBeCloseTo(player.income, 6);
    const row = describePlace(world, null, residentOf(F.cell[g])).firms.find((r) => r.id === g);
    expect(row?.youWorkHere).toBe(true);
  });
});

describe('locality', () => {
  it('hiring one person stays local after a day', () => {
    const a = playing();
    const b = playing();
    const p = employedStranger(a.world, a.player);
    for (const { world, player } of [a, b]) {
      withOpenings(world, business(world, player));
      makeUnemployed(world, p);
    }
    expect(applyAction(a.world, { type: 'hire', person: p, firm: a.player.firms[0] }).ok).toBe(true);
    a.world.tick();
    b.world.tick();
    expect(exactDiff(a.world, b.world)).toBeGreaterThan(0);
    expect(exactDiff(a.world, b.world)).toBeLessThan(N * 0.02);
  });
});
