import { describe, expect, it } from 'vitest';
import { ACTIONS, applyAction } from '../src/sim/actions.ts';
import { PLACE_FIRM_LIMIT, PLACE_RESIDENT_LIMIT, RETIRE_AGE, WORK_AGE } from '../src/sim/config.ts';
import { describePerson, describePlace, describePlayer } from '../src/sim/inspect.ts';
import { enterWorld } from '../src/sim/player.ts';
import { ageOn, generatePopulation } from '../src/sim/population.ts';
import { World } from '../src/sim/world.ts';
import { run, testCharacter } from './helpers.ts';

const N = 20_000;
const pop = generatePopulation(N, 5);

const workingAge = (i: number) => {
  const age = ageOn(pop, i, 0);
  return age >= WORK_AGE && age < RETIRE_AGE;
};

function busiestCell(): { cell: number; at: { x: number; y: number } } {
  let cell = 0;
  for (let c = 1; c < pop.cellStart.length - 1; c++) {
    if (pop.cellStart[c + 1] - pop.cellStart[c] > pop.cellStart[cell + 1] - pop.cellStart[cell]) cell = c;
  }
  const someone = pop.cellAgents[pop.cellStart[cell]];
  return { cell, at: { x: pop.x[someone], y: pop.y[someone] } };
}

describe('describePerson', () => {
  it('has no world without you before a character enters', () => {
    const world = World.create(pop);
    expect(describePerson(world, null, 42).withoutYou).toBeNull();
  });

  it('shows a change made in the world with you against the world without', () => {
    const world = World.create(pop);
    const without = world.clone();
    enterWorld(world, testCharacter(pop));
    world.s.wealth[42] += 1_000;
    const card = describePerson(world, without, 42);
    expect(card.withoutYou).not.toBeNull();
    expect(card.withYou.wealth - (card.withoutYou?.wealth ?? 0)).toBeCloseTo(1_000);
  });

  it('knows who your contacts are right after you enter', () => {
    const world = World.create(pop);
    const without = world.clone();
    const player = enterWorld(world, testCharacter(pop));
    for (const t of player.ties) expect(describePerson(world, without, t).isContact).toBe(true);
    const stranger = Array.from({ length: N }, (_, i) => i).find((i) => !player.ties.includes(i)) ?? -1;
    expect(describePerson(world, without, stranger).isContact).toBe(false);
  });

  it("lists one row per tie of the person's own", () => {
    const world = World.create(pop);
    for (const i of [0, 777, N - 1]) {
      expect(describePerson(world, null, i).contacts).toHaveLength(pop.tieStart[i + 1] - pop.tieStart[i]);
    }
  });

  it('throws RangeError for an index outside the population', () => {
    const world = World.create(pop);
    expect(() => describePerson(world, null, N)).toThrow(RangeError);
    expect(() => describePerson(world, null, -1)).toThrow(RangeError);
    expect(() => describePerson(world, null, 1.5)).toThrow(RangeError);
  });
});

describe('describePlace', () => {
  it('lists the neediest working-age residents up to the limit, the unemployed first and then by savings', () => {
    const world = World.create(pop);
    const { cell, at } = busiestCell();
    const residents = Array.from(pop.cellAgents.subarray(pop.cellStart[cell], pop.cellStart[cell + 1]));
    const adults = residents.filter(workingAge);
    expect(adults.length).toBeGreaterThan(PLACE_RESIDENT_LIMIT);
    for (const i of adults.slice(0, 5)) world.s.employer[i] = -1;

    const { neediest } = describePlace(world, null, at);
    expect(neediest).toHaveLength(PLACE_RESIDENT_LIMIT);
    expect(neediest.every((p) => adults.includes(p.id))).toBe(true);
    const firstEmployed = neediest.findIndex((p) => p.employed);
    expect(firstEmployed).toBeGreaterThanOrEqual(5);
    expect(neediest.slice(firstEmployed).every((p) => p.employed)).toBe(true);
    for (const group of [neediest.slice(0, firstEmployed), neediest.slice(firstEmployed)]) {
      for (let k = 1; k < group.length; k++) expect(group[k].wealth).toBeGreaterThanOrEqual(group[k - 1].wealth);
    }
  });

  it('lists only firms with openings, highest wage first, up to the limit', () => {
    const world = World.create(pop);
    const { cell, at } = busiestCell();
    const F = world.s.firms;
    for (const f of world.s.cellFirms[cell]) F.vacancies[f] = 2;
    F.vacancies[world.s.cellFirms[cell][0]] = 0;

    const { firms } = describePlace(world, null, at);
    expect(firms.length).toBeGreaterThan(0);
    expect(firms.length).toBeLessThanOrEqual(PLACE_FIRM_LIMIT);
    expect(firms.every((f) => f.vacancies > 0 && F.cell[f.id] === cell)).toBe(true);
    for (let k = 1; k < firms.length; k++) expect(firms[k].wage).toBeLessThanOrEqual(firms[k - 1].wage);
  });

  it('shows the same neighborhood and people in both worlds when nobody entered', () => {
    const world = World.create(pop);
    const clone = world.clone();
    run(world, 3);
    run(clone, 3);
    const place = describePlace(world, clone, busiestCell().at);
    expect(place.withoutYou).toEqual(place.withYou);
    const card = describePerson(world, clone, 42);
    expect(card.withoutYou).toEqual(card.withYou);
  });
});

describe('describePlayer', () => {
  it('is null before a character enters', () => {
    expect(describePlayer(World.create(pop))).toBeNull();
  });

  it('gives the reason an action is unavailable, and null for the available ones', () => {
    const world = World.create(pop);
    enterWorld(world, testCharacter(pop, { occupation: 'employee' }));
    const { actions } = describePlayer(world) ?? { actions: [] };
    expect(actions.every((a) => ACTIONS[a.type].context === 'self')).toBe(true);
    const promote = actions.find((a) => a.type === 'promoteIdea');
    expect(promote?.unavailable).toEqual(expect.stringMatching(/\S/));
    expect(actions.filter((a) => a.type !== 'promoteIdea').every((a) => a.unavailable === null)).toBe(true);

    applyAction(world, { type: 'shareIdea', text: 'Plant trees' });
    expect(describePlayer(world)?.actions.find((a) => a.type === 'promoteIdea')?.unavailable).toBeNull();
  });
});
