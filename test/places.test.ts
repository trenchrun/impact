import { describe, expect, it } from 'vitest';
import { applyAction, whyUnavailable } from '../src/sim/actions.ts';
import { CAMPAIGN_COST_PER_DAY, GIVE_AREA_RECIPIENTS, MOVE_COST, WORK_AGE } from '../src/sim/config.ts';
import { describePlayer } from '../src/sim/inspect.ts';
import { enterWorld, type CharacterSpec } from '../src/sim/player.ts';
import { ageOn, cellOf, generatePopulation } from '../src/sim/population.ts';
import { World, type Player } from '../src/sim/world.ts';
import { exactDiff, run, testCharacter } from './helpers.ts';

const N = 20_000;
const pop = generatePopulation(N, 19);

function playing(overrides: Partial<CharacterSpec> = {}): { world: World; player: Player } {
  const world = World.create(pop);
  return { world, player: enterWorld(world, testCharacter(pop, overrides)) };
}

function both(overrides: Partial<CharacterSpec> = {}): { world: World; without: World; player: Player } {
  const world = World.create(pop);
  const without = world.clone();
  return { world, without, player: enterWorld(world, testCharacter(pop, overrides)) };
}

const residentsOf = (cell: number) => Array.from(pop.cellAgents.subarray(pop.cellStart[cell], pop.cellStart[cell + 1]));
const holdersIn = (world: World, cell: number) => residentsOf(cell).filter((i) => world.s.idea[i]).length;
const cityAt = (k: number) => ({ x: pop.cities[k].x, y: pop.cities[k].y });
const cityCell = (k: number) => cellOf(pop.cities[k].x, pop.cities[k].y);

function busiestCell(): number {
  let cell = 0;
  for (let c = 1; c < pop.cellStart.length - 1; c++) {
    if (pop.cellStart[c + 1] - pop.cellStart[c] > pop.cellStart[cell + 1] - pop.cellStart[cell]) cell = c;
  }
  return cell;
}

function emptyCell(): number {
  let cell = 0;
  while (pop.cellStart[cell + 1] > pop.cellStart[cell]) cell++;
  return cell;
}

describe('giveToNeighbourhood', () => {
  it('reaches at most GIVE_AREA_RECIPIENTS residents of the cell, none richer before than an adult left out', () => {
    const { world, player } = playing();
    const cell = cityCell(1);
    const before = world.s.wealth.slice();
    expect(applyAction(world, { type: 'giveToNeighbourhood', cell, amount: 10_000 }).ok).toBe(true);
    const reached = Array.from({ length: N }, (_, i) => i).filter((i) => world.s.wealth[i] !== before[i]);
    expect(reached.length).toBeGreaterThan(0);
    expect(reached.length).toBeLessThanOrEqual(GIVE_AREA_RECIPIENTS);
    expect(reached.every((i) => pop.cell[i] === cell && ageOn(pop, i, world.s.day) >= WORK_AGE)).toBe(true);
    expect(reached.reduce((sum, i) => sum + world.s.wealth[i] - before[i], 0)).toBeCloseTo(10_000, 3);
    const richestReached = Math.max(...reached.map((i) => before[i]));
    const leftOut = residentsOf(cell).filter((i) => !reached.includes(i) && ageOn(pop, i, world.s.day) >= WORK_AGE);
    expect(leftOut.every((i) => before[i] >= richestReached)).toBe(true);
    expect(player.wealth).toBe(200_000 - 10_000);
    expect(player.given).toBe(10_000);
  });

  it('is refused beyond your savings', () => {
    const { world, player } = playing({ wealth: 1_000 });
    const before = world.s.wealth.slice();
    expect(applyAction(world, { type: 'giveToNeighbourhood', cell: cityCell(1), amount: 2_000 }).ok).toBe(false);
    expect(world.s.wealth).toEqual(before);
    expect(player.wealth).toBe(1_000);
  });

  it('is unavailable where no adults live', () => {
    const { world, player } = playing();
    const cell = emptyCell();
    expect(whyUnavailable(world, 'giveToNeighbourhood', { cell })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'giveToNeighbourhood', cell, amount: 2_000 }).ok).toBe(false);
    expect(player.wealth).toBe(200_000);
  });
});

describe('moveHome', () => {
  it('moves you to the place and pays MOVE_COST, keeping your contacts', () => {
    const { world, player } = playing();
    const place = cityAt(1);
    const ties = player.ties.slice();
    expect(applyAction(world, { type: 'moveHome', place }).ok).toBe(true);
    expect(player.cell).toBe(cellOf(place.x, place.y));
    expect({ x: player.x, y: player.y }).toEqual(place);
    expect(player.wealth).toBe(200_000 - MOVE_COST);
    expect(player.ties).toEqual(ties);
    expect(describePlayer(world)).toMatchObject(place);
  });

  it("moving to a cell with a higher wage raises an abstract occupation's income", () => {
    const last = pop.cities.length - 1;
    const { world, player } = playing({ occupation: 'employee', home: cityAt(last) });
    const target = cityAt(0);
    expect(world.s.cellWage[cellOf(target.x, target.y)]).toBeGreaterThan(world.s.cellWage[player.cell]);
    const before = player.income;
    expect(applyAction(world, { type: 'moveHome', place: target }).ok).toBe(true);
    expect(player.income).toBeGreaterThan(before);
  });

  it('is refused with savings below MOVE_COST', () => {
    const { world, player } = playing({ wealth: MOVE_COST - 1 });
    const cell = player.cell;
    expect(whyUnavailable(world, 'moveHome', { place: cityAt(1) })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'moveHome', place: cityAt(1) }).ok).toBe(false);
    expect(player.cell).toBe(cell);
    expect(player.wealth).toBe(MOVE_COST - 1);
  });
});

describe('shopIn', () => {
  it("after a day, moves your spending from your home cell's demand to the chosen cell's", () => {
    const world = World.create(pop);
    const without = world.clone();
    const atHome = world.clone();
    const player = enterWorld(world, testCharacter(pop));
    enterWorld(atHome, testCharacter(pop));
    const home = player.cell;
    const shop = cityCell(1);
    expect(applyAction(world, { type: 'shopIn', cell: shop }).ok).toBe(true);
    for (const w of [world, without, atHome]) w.tick();
    expect(world.s.cellDemand[shop]).toBeGreaterThan(without.s.cellDemand[shop]);
    expect(world.s.cellDemand[home]).toBeLessThan(atHome.s.cellDemand[home]);
  });

  it('choosing your home cell shops where you live again', () => {
    const { world, player } = playing();
    applyAction(world, { type: 'shopIn', cell: cityCell(1) });
    expect(describePlayer(world)?.shopCell).toBe(cityCell(1));
    expect(applyAction(world, { type: 'shopIn', cell: player.cell }).ok).toBe(true);
    expect(player.shopCell).toBeNull();
    expect(describePlayer(world)?.shopCell).toBeNull();
  });
});

describe('setSpending', () => {
  it('over a day, generous spends more than normal, which spends more than frugal', () => {
    const base = World.create(pop);
    const spent = (['frugal', 'normal', 'generous'] as const).map((level) => {
      const world = base.clone();
      const player = enterWorld(world, testCharacter(pop));
      expect(applyAction(world, { type: 'setSpending', level }).ok).toBe(true);
      expect(describePlayer(world)?.spendLevel).toBe(level);
      world.tick();
      return player.spend;
    });
    expect(spent[0]).toBeLessThan(spent[1]);
    expect(spent[1]).toBeLessThan(spent[2]);
  });

  it('never spends more than your savings plus income', () => {
    const { world, player } = playing();
    applyAction(world, { type: 'setSpending', level: 'generous' });
    player.wealth = -50;
    player.income = 100;
    world.tick();
    expect(player.spend).toBeGreaterThan(0);
    expect(player.spend).toBeLessThanOrEqual(50);
    expect(player.wealth).toBeGreaterThanOrEqual(0);
  });
});

describe('campaign', () => {
  it('after 30 days, the campaign cell has more idea holders than an identical world without the campaign', () => {
    const quiet = playing();
    const { world } = playing();
    const cell = busiestCell();
    for (const w of [quiet.world, world]) applyAction(w, { type: 'shareIdea', text: 'Plant trees' });
    expect(applyAction(world, { type: 'campaign', cell }).ok).toBe(true);
    run(quiet.world, 30);
    run(world, 30);
    expect(holdersIn(world, cell)).toBeGreaterThan(holdersIn(quiet.world, cell));
  });

  it('spreads your idea even when nobody holds it yet', () => {
    const { world, without, player } = both();
    player.idea = 'Plant trees';
    world.s.ideaStrength = 1;
    const cell = busiestCell();
    expect(applyAction(world, { type: 'campaign', cell }).ok).toBe(true);
    run(world, 10);
    run(without, 10);
    expect(holdersIn(world, cell)).toBeGreaterThan(0);
    expect(without.s.ideaCount).toBe(0);
  });

  it('pays its daily cost', () => {
    const quiet = playing();
    const { world, player } = playing();
    for (const w of [quiet.world, world]) applyAction(w, { type: 'shareIdea', text: 'Plant trees' });
    applyAction(world, { type: 'campaign', cell: busiestCell() });
    quiet.world.tick();
    world.tick();
    expect(quiet.player.wealth - player.wealth).toBeCloseTo(CAMPAIGN_COST_PER_DAY, 6);
  });

  it('ends with an event when you can no longer pay for it', () => {
    const { world, player } = playing();
    applyAction(world, { type: 'shareIdea', text: 'Plant trees' });
    expect(applyAction(world, { type: 'campaign', cell: busiestCell() }).ok).toBe(true);
    player.wealth = CAMPAIGN_COST_PER_DAY / 10;
    player.income = 0;
    world.tick();
    expect(player.commitments.some((c) => c.kind === 'campaign')).toBe(false);
    expect(player.events.some((e) => !e.ok && e.day === world.s.day)).toBe(true);
  });

  it('is refused without an idea, for a cell that already has one, with savings below a day, and where nobody lives', () => {
    const { world, player } = playing();
    const cell = busiestCell();
    expect(whyUnavailable(world, 'campaign', { cell })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'campaign', cell }).ok).toBe(false);
    applyAction(world, { type: 'shareIdea', text: 'Plant trees' });
    expect(whyUnavailable(world, 'campaign', { cell })).toBeNull();
    expect(applyAction(world, { type: 'campaign', cell }).ok).toBe(true);
    expect(whyUnavailable(world, 'campaign', { cell })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'campaign', cell }).ok).toBe(false);
    expect(whyUnavailable(world, 'campaign', { cell: emptyCell() })).toEqual(expect.stringMatching(/\S/));
    const other = cityCell(1);
    player.wealth = CAMPAIGN_COST_PER_DAY - 1;
    expect(whyUnavailable(world, 'campaign', { cell: other })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'campaign', cell: other }).ok).toBe(false);
    expect(player.commitments).toHaveLength(1);
  });
});

describe('locality', () => {
  it('giving to a neighborhood stays local after a day', () => {
    const { world, without } = both();
    applyAction(world, { type: 'giveToNeighbourhood', cell: cityCell(1), amount: 50_000 });
    world.tick();
    without.tick();
    expect(exactDiff(world, without)).toBeGreaterThan(0);
    expect(exactDiff(world, without)).toBeLessThan(N * 0.02);
  });
});
