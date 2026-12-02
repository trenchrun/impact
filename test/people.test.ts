import { describe, expect, it } from 'vitest';
import { applyAction, whyUnavailable } from '../src/sim/actions.ts';
import type { Commitment } from '../src/sim/commitments.ts';
import { DONATE_RECIPIENTS, RETIRE_AGE, WORK_AGE } from '../src/sim/config.ts';
import { enterWorld, type CharacterSpec } from '../src/sim/player.ts';
import { ageOn, generatePopulation } from '../src/sim/population.ts';
import { World, type Player } from '../src/sim/world.ts';
import { exactDiff, run, testCharacter } from './helpers.ts';

const N = 20_000;
const pop = generatePopulation(N, 13);

function playing(overrides: Partial<CharacterSpec> = {}): { world: World; player: Player } {
  const world = World.create(pop);
  return { world, player: enterWorld(world, testCharacter(pop, overrides)) };
}

const age = (world: World, i: number) => ageOn(pop, i, world.s.day);
const workingAge = (world: World, i: number) => age(world, i) >= WORK_AGE && age(world, i) < RETIRE_AGE - 1;

function stranger(player: Player): number {
  let i = 0;
  while (player.ties.includes(i) || ageOn(pop, i, 0) < WORK_AGE) i++;
  return i;
}

function employedContact(world: World, player: Player): number {
  const t = player.ties.find((c) => workingAge(world, c) && world.s.employer[c] >= 0);
  if (t === undefined) throw new Error('No employed contact');
  return t;
}

function makeUnemployed(world: World, i: number): void {
  world.s.firms.headcount[world.s.employer[i]]--;
  world.s.employer[i] = -1;
}

function loan(player: Player): Extract<Commitment, { kind: 'loan' }> | undefined {
  return player.commitments.find((c): c is Extract<Commitment, { kind: 'loan' }> => c.kind === 'loan');
}

function savingsOf(world: World, people: number[]): number[] {
  return people.map((i) => world.s.wealth[i]);
}

describe('giveMoney', () => {
  it('moves the amount from your savings to theirs', () => {
    const { world, player } = playing();
    const p = stranger(player);
    const theirs = world.s.wealth[p];
    expect(applyAction(world, { type: 'giveMoney', person: p, amount: 2_000 }).ok).toBe(true);
    expect(world.s.wealth[p]).toBe(theirs + 2_000);
    expect(player.wealth).toBe(200_000 - 2_000);
    expect(player.given).toBe(2_000);
  });

  it('is refused beyond your savings', () => {
    const { world, player } = playing({ wealth: 1_000 });
    const p = stranger(player);
    const theirs = world.s.wealth[p];
    expect(applyAction(world, { type: 'giveMoney', person: p, amount: 1_001 }).ok).toBe(false);
    expect(world.s.wealth[p]).toBe(theirs);
    expect(player.wealth).toBe(1_000);
  });

  it('stays local after a day', () => {
    const world = World.create(pop);
    const without = world.clone();
    const player = enterWorld(world, testCharacter(pop));
    const p = stranger(player);
    applyAction(world, { type: 'giveMoney', person: p, amount: 10_000 });
    world.tick();
    without.tick();
    expect(world.s.wealth[p]).not.toBe(without.s.wealth[p]);
    expect(exactDiff(world, without)).toBeLessThan(N * 0.02);
  });
});

describe('giveToContacts', () => {
  it('to the unemployed reaches only unemployed contacts', () => {
    const { world, player } = playing();
    const jobless = employedContact(world, player);
    makeUnemployed(world, jobless);
    const before = savingsOf(world, player.ties);
    expect(applyAction(world, { type: 'giveToContacts', amount: 3_000, who: 'unemployed' }).ok).toBe(true);
    const reached = player.ties.filter((t, k) => world.s.wealth[t] !== before[k]);
    expect(reached).toContain(jobless);
    expect(reached.every((t) => world.s.employer[t] < 0 && age(world, t) >= WORK_AGE && age(world, t) < RETIRE_AGE)).toBe(true);
  });

  it('to the poorest reaches at most DONATE_RECIPIENTS, none richer than an adult contact left out', () => {
    const { world, player } = playing();
    const before = savingsOf(world, player.ties);
    expect(applyAction(world, { type: 'giveToContacts', amount: 3_000, who: 'poorest' }).ok).toBe(true);
    const reached = player.ties.filter((t, k) => world.s.wealth[t] !== before[k]);
    expect(reached.length).toBeGreaterThan(0);
    expect(reached.length).toBeLessThanOrEqual(DONATE_RECIPIENTS);
    const richestReached = Math.max(...reached.map((t) => before[player.ties.indexOf(t)]));
    const leftOut = player.ties.filter((t) => !reached.includes(t) && age(world, t) >= WORK_AGE);
    expect(leftOut.every((t) => before[player.ties.indexOf(t)] >= richestReached)).toBe(true);
  });

  it('is refused when nobody you know is in the group', () => {
    const { world, player } = playing();
    for (const t of player.ties) {
      if (age(world, t) < WORK_AGE || age(world, t) >= RETIRE_AGE || world.s.employer[t] >= 0) continue;
      world.s.employer[t] = 0;
      world.s.firms.headcount[0]++;
    }
    const result = applyAction(world, { type: 'giveToContacts', amount: 3_000, who: 'unemployed' });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/\S/);
    expect(player.wealth).toBe(200_000);
  });
});

describe('supportRegularly', () => {
  it('after 7 days the recipient got the weekly amount', () => {
    const { world, player } = playing();
    const child = Array.from({ length: N }, (_, i) => i).find((i) => ageOn(pop, i, 0) < WORK_AGE - 1) ?? -1;
    const before = world.s.wealth[child];
    expect(applyAction(world, { type: 'supportRegularly', person: child, perWeek: 700 }).ok).toBe(true);
    run(world, 7);
    expect(world.s.wealth[child] - before).toBeCloseTo(700, 6);
    expect(player.given).toBeCloseTo(700, 6);
  });

  it('ends with an event saying so when you can no longer pay', () => {
    const { world, player } = playing();
    expect(applyAction(world, { type: 'supportRegularly', person: stranger(player), perWeek: 700 }).ok).toBe(true);
    player.income = 0;
    player.wealth = 50;
    world.tick();
    expect(player.commitments.some((c) => c.kind === 'support')).toBe(false);
    expect(player.events.some((e) => !e.ok && e.day === world.s.day)).toBe(true);
  });

  it('a second one for the same person is unavailable', () => {
    const { world, player } = playing();
    const p = stranger(player);
    expect(whyUnavailable(world, 'supportRegularly', { person: p })).toBeNull();
    expect(applyAction(world, { type: 'supportRegularly', person: p, perWeek: 100 }).ok).toBe(true);
    expect(whyUnavailable(world, 'supportRegularly', { person: p })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'supportRegularly', person: p, perWeek: 100 }).ok).toBe(false);
    expect(player.commitments).toHaveLength(1);
  });
});

describe('lendMoney', () => {
  it('moves the amount to them, and an employed borrower repays a little every day', () => {
    const { world, player } = playing();
    const b = employedContact(world, player);
    const theirs = world.s.wealth[b];
    expect(applyAction(world, { type: 'lendMoney', person: b, amount: 2_000 }).ok).toBe(true);
    expect(world.s.wealth[b]).toBe(theirs + 2_000);
    expect(player.given).toBe(0);
    let remaining = loan(player)?.remaining ?? 0;
    expect(remaining).toBe(2_000);
    for (let d = 0; d < 3; d++) {
      world.tick();
      const now = loan(player)?.remaining ?? 0;
      expect(now).toBeLessThan(remaining);
      expect(now).toBeGreaterThan(0);
      remaining = now;
    }
  });

  it('is not repaid while the borrower is unemployed', () => {
    const { world, player } = playing();
    const b = employedContact(world, player);
    applyAction(world, { type: 'lendMoney', person: b, amount: 2_000 });
    makeUnemployed(world, b);
    world.tick();
    expect(loan(player)?.remaining).toBe(2_000);
  });

  it('ends with an event once repaid', () => {
    const { world, player } = playing();
    applyAction(world, { type: 'lendMoney', person: employedContact(world, player), amount: 10 });
    for (let d = 0; d < 30 && loan(player); d++) world.tick();
    expect(loan(player)).toBeUndefined();
    expect(player.events.some((e) => e.ok)).toBe(true);
  });

  it('ending it early forgives the rest: the borrower keeps what they owed', () => {
    const kept = playing();
    const forgiven = playing();
    const b = employedContact(kept.world, kept.player);
    applyAction(kept.world, { type: 'lendMoney', person: b, amount: 2_000 });
    applyAction(forgiven.world, { type: 'lendMoney', person: b, amount: 2_000 });
    const id = loan(forgiven.player)?.id ?? -1;
    const result = applyAction(forgiven.world, { type: 'endCommitment', id });
    expect(result.ok).toBe(true);
    expect(result.message).toContain('2,000');
    expect(loan(forgiven.player)).toBeUndefined();
    kept.world.tick();
    forgiven.world.tick();
    expect(forgiven.world.s.wealth[b]).toBeGreaterThan(kept.world.s.wealth[b]);
  });

  it('is refused for someone you do not know', () => {
    const { world, player } = playing();
    const p = stranger(player);
    expect(whyUnavailable(world, 'lendMoney', { person: p })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'lendMoney', person: p, amount: 2_000 }).ok).toBe(false);
    expect(player.wealth).toBe(200_000);
  });

  it('is refused while a loan to the same person is open', () => {
    const { world, player } = playing();
    const b = employedContact(world, player);
    expect(applyAction(world, { type: 'lendMoney', person: b, amount: 2_000 }).ok).toBe(true);
    expect(applyAction(world, { type: 'lendMoney', person: b, amount: 2_000 }).ok).toBe(false);
    expect(player.commitments).toHaveLength(1);
  });
});
