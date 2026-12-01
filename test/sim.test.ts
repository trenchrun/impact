import { describe, expect, it } from 'vitest';
import { measureImpact } from '../src/sim/impact.ts';
import { applyAction, enterWorld, type CharacterSpec } from '../src/sim/player.ts';
import { generatePopulation } from '../src/sim/population.ts';
import { buildView } from '../src/sim/view.ts';
import { World } from '../src/sim/world.ts';

const N = 20_000;
const pop = generatePopulation(N, 7);

function run(world: World, days: number): World {
  for (let d = 0; d < days; d++) world.tick();
  return world;
}

function exactDiff(a: World, b: World): number {
  let count = 0;
  for (let i = 0; i < a.pop.n; i++) {
    if (
      a.s.wealth[i] !== b.s.wealth[i] ||
      a.s.employer[i] !== b.s.employer[i] ||
      a.s.wellbeing[i] !== b.s.wellbeing[i] ||
      a.s.idea[i] !== b.s.idea[i]
    ) {
      count++;
    }
  }
  return count;
}

const spec: CharacterSpec = {
  name: 'Test',
  age: 30,
  description: '',
  occupation: 'entrepreneur',
  traits: { sociability: 0.8, ambition: 0.8, generosity: 0.5, charisma: 0.9 },
  wealth: 200_000,
  home: { x: pop.cities[0].x, y: pop.cities[0].y },
};

describe('determinism', () => {
  it('the same seed produces the same population', () => {
    const again = generatePopulation(N, 7);
    expect(again.ties).toEqual(pop.ties);
    expect(again.x).toEqual(pop.x);
  });

  it('two worlds built from the same population stay identical', () => {
    const a = run(World.create(pop), 30);
    const b = run(World.create(pop), 30);
    expect(exactDiff(a, b)).toBe(0);
  });
});

describe('counterfactual impact', () => {
  it('is exactly zero when nobody enters the world', () => {
    const world = World.create(pop);
    const without = world.clone();
    run(world, 60);
    run(without, 60);
    expect(measureImpact(world, without).touched).toBe(0);
  });

  it('stays local: one person changing touches a small neighborhood, not the world', () => {
    const world = World.create(pop);
    const without = world.clone();
    world.s.wealth[123] += 50_000;
    world.tick();
    without.tick();
    const differing = exactDiff(world, without);
    expect(differing).toBeGreaterThan(0);
    expect(differing).toBeLessThan(N * 0.02);
  });

  it('starting a business creates jobs', () => {
    const world = World.create(pop);
    const without = world.clone();
    enterWorld(world, spec);
    expect(applyAction(world, { type: 'startBusiness', investment: 150_000 }).ok).toBe(true);
    run(world, 120);
    run(without, 120);
    const impact = measureImpact(world, without);
    expect(impact.jobsGained).toBeGreaterThan(impact.jobsLost);
    expect(impact.touched).toBeGreaterThan(0);
  });

  it('a shared idea exists only in the world with you', () => {
    const world = World.create(pop);
    const without = world.clone();
    enterWorld(world, spec);
    applyAction(world, { type: 'shareIdea', text: 'Plant trees' });
    run(world, 30);
    run(without, 30);
    expect(without.s.ideaCount).toBe(0);
    expect(measureImpact(world, without).ideaHolders).toBeGreaterThan(0);
  });

  it('cannot spend money you do not have', () => {
    const world = World.create(pop);
    enterWorld(world, { ...spec, wealth: 1_000 });
    expect(applyAction(world, { type: 'donate', amount: 5_000 }).ok).toBe(false);
    expect(applyAction(world, { type: 'startBusiness', investment: 5_000 }).ok).toBe(false);
  });
});

describe('economy', () => {
  it('holds steady for a year with nobody intervening', () => {
    const world = World.create(pop);
    const before = buildView(world, null, 'population').stats;
    run(world, 365);
    const after = buildView(world, null, 'population').stats;
    const rate = (s: typeof before) => s.employed / s.workingAge;
    expect(Math.abs(rate(after) - rate(before))).toBeLessThan(0.03);
    expect(after.meanWealth).toBeGreaterThan(before.meanWealth * 0.9);
  });
});
