import { describe, expect, it } from 'vitest';
import { applyAction, parseAction, performAction, whyUnavailable } from '../src/sim/actions.ts';
import { freeHours } from '../src/sim/commitments.ts';
import { BUSINESS_HOURS, MAX_CONTACTS, PROMOTE_IDEA_HOURS } from '../src/sim/config.ts';
import { generatePopulation } from '../src/sim/population.ts';
import { enterWorld, type CharacterSpec } from '../src/sim/player.ts';
import { World, type Player } from '../src/sim/world.ts';
import { exactDiff, run, testCharacter } from './helpers.ts';

const N = 20_000;
const pop = generatePopulation(N, 11);

function playing(overrides: Partial<CharacterSpec> = {}): { world: World; player: Player } {
  const world = World.create(pop);
  return { world, player: enterWorld(world, testCharacter(pop, overrides)) };
}

describe('parseAction', () => {
  it('returns the typed action for well-formed input, without extra fields', () => {
    expect(parseAction({ type: 'giveToContacts', amount: 2000, who: 'poorest', note: 'x' })).toEqual({
      type: 'giveToContacts',
      amount: 2000,
      who: 'poorest',
    });
    expect(parseAction({ type: 'makeFriends' })).toEqual({ type: 'makeFriends' });
  });

  it('refuses an unknown type with a message', () => {
    expect(parseAction({ type: 'fly' })).toEqual(expect.stringMatching(/\S/));
    expect(parseAction({})).toEqual(expect.stringMatching(/\S/));
  });

  it('refuses a missing field with a message', () => {
    expect(parseAction({ type: 'startBusiness' })).toEqual(expect.stringMatching(/\S/));
  });

  it('refuses a wrongly typed field with a message', () => {
    expect(parseAction({ type: 'giveToContacts', amount: '2000', who: 'poorest' })).toEqual(expect.stringMatching(/\S/));
    expect(parseAction({ type: 'shareIdea', text: 42 })).toEqual(expect.stringMatching(/\S/));
  });

  it('feeds performAction, which refuses malformed input without changing anything', () => {
    const { world, player } = playing();
    const before = player.wealth;
    expect(performAction(world, { type: 'giveToContacts', amount: '2000', who: 'poorest' }).ok).toBe(false);
    expect(player.wealth).toBe(before);
    expect(performAction(world, { type: 'giveToContacts', amount: 2000, who: 'poorest' }).ok).toBe(true);
    expect(player.wealth).toBe(before - 2000);
  });
});

describe('applyAction validation', () => {
  it('refuses money that is NaN, zero or negative', () => {
    const { world, player } = playing();
    for (const amount of [NaN, 0, -500]) {
      const result = applyAction(world, { type: 'giveToContacts', amount, who: 'poorest' });
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/\S/);
    }
    expect(applyAction(world, { type: 'startBusiness', cell: player.cell, investment: Infinity, wageLevel: 'market' }).ok).toBe(false);
    expect(player.wealth).toBe(200_000);
  });

  it('refuses money beyond your savings', () => {
    const { world, player } = playing({ wealth: 1_000 });
    expect(applyAction(world, { type: 'giveToContacts', amount: 1_001, who: 'poorest' }).ok).toBe(false);
    expect(applyAction(world, { type: 'startBusiness', cell: player.cell, investment: 5_000, wageLevel: 'market' }).ok).toBe(false);
    expect(player.wealth).toBe(1_000);
  });

  it('refuses text that is empty after trimming, or too long', () => {
    const { world, player } = playing();
    expect(applyAction(world, { type: 'shareIdea', text: '   ' }).ok).toBe(false);
    expect(applyAction(world, { type: 'shareIdea', text: 'x'.repeat(81) }).ok).toBe(false);
    expect(player.idea).toBeNull();
  });

  it('refuses an unknown commitment id', () => {
    const { world, player } = playing();
    applyAction(world, { type: 'shareIdea', text: 'Plant trees' });
    applyAction(world, { type: 'promoteIdea' });
    expect(applyAction(world, { type: 'endCommitment', id: 999 }).ok).toBe(false);
    expect(player.commitments).toHaveLength(1);
  });

  it('refuses every action before a character exists', () => {
    const world = World.create(pop);
    expect(applyAction(world, { type: 'makeFriends' }).ok).toBe(false);
    expect(whyUnavailable(world, 'makeFriends', {})).toEqual(expect.stringMatching(/\S/));
  });
});

describe('availability', () => {
  it('promoting needs an idea, and only one promotion runs at a time', () => {
    const { world } = playing();
    expect(whyUnavailable(world, 'promoteIdea', {})).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'promoteIdea' }).ok).toBe(false);
    applyAction(world, { type: 'shareIdea', text: 'Plant trees' });
    expect(whyUnavailable(world, 'promoteIdea', {})).toBeNull();
    expect(applyAction(world, { type: 'promoteIdea' }).ok).toBe(true);
    expect(whyUnavailable(world, 'promoteIdea', {})).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'promoteIdea' }).ok).toBe(false);
  });
});

describe('hours budget', () => {
  it('an entrepreneur runs four businesses, and a fifth is refused for lack of hours', () => {
    const { world, player } = playing({ wealth: 1_000_000 });
    for (let b = 0; b < 4; b++) expect(applyAction(world, { type: 'startBusiness', cell: player.cell, investment: 25_000, wageLevel: 'market' }).ok).toBe(true);
    expect(freeHours(player)).toBeLessThan(BUSINESS_HOURS);
    expect(applyAction(world, { type: 'startBusiness', cell: player.cell, investment: 25_000, wageLevel: 'market' }).ok).toBe(false);
    expect(player.firms).toHaveLength(4);
    expect(player.wealth).toBe(900_000);
  });

  it('businesses and promotion take hours, and ending the promotion gives them back', () => {
    const { world, player } = playing();
    const start = freeHours(player);
    applyAction(world, { type: 'startBusiness', cell: player.cell, investment: 25_000, wageLevel: 'market' });
    applyAction(world, { type: 'startBusiness', cell: player.cell, investment: 25_000, wageLevel: 'market' });
    expect(start - freeHours(player)).toBe(2 * BUSINESS_HOURS);

    applyAction(world, { type: 'shareIdea', text: 'Plant trees' });
    applyAction(world, { type: 'promoteIdea' });
    expect(start - freeHours(player)).toBe(2 * BUSINESS_HOURS + PROMOTE_IDEA_HOURS);

    const [promotion] = player.commitments;
    expect(applyAction(world, { type: 'endCommitment', id: promotion.id }).ok).toBe(true);
    expect(player.commitments).toHaveLength(0);
    expect(start - freeHours(player)).toBe(2 * BUSINESS_HOURS);
  });
});

describe('promoting an idea', () => {
  it('spreads it to more people than sharing it once', () => {
    const shared = playing();
    const promoted = playing();
    applyAction(shared.world, { type: 'shareIdea', text: 'Plant trees' });
    applyAction(promoted.world, { type: 'shareIdea', text: 'Plant trees' });
    applyAction(promoted.world, { type: 'promoteIdea' });
    run(shared.world, 30);
    run(promoted.world, 30);
    expect(promoted.world.s.ideaCount).toBeGreaterThan(shared.world.s.ideaCount);
  });

  it('stays local after a day', () => {
    const world = World.create(pop);
    const without = world.clone();
    enterWorld(world, testCharacter(pop));
    applyAction(world, { type: 'shareIdea', text: 'Plant trees' });
    applyAction(world, { type: 'promoteIdea' });
    world.tick();
    without.tick();
    const differing = exactDiff(world, without);
    expect(differing).toBeGreaterThan(0);
    expect(differing).toBeLessThan(N * 0.02);
  });
});

describe('contacts', () => {
  it('meeting people never adds someone twice, and stops at the cap', () => {
    const { world, player } = playing();
    let meetings = 0;
    while (applyAction(world, { type: 'makeFriends' }).ok && meetings < 1_000) meetings++;
    expect(new Set(player.ties).size).toBe(player.ties.length);
    expect(player.ties).toHaveLength(MAX_CONTACTS);
    expect(whyUnavailable(world, 'makeFriends', {})).toEqual(expect.stringMatching(/\S/));
  });
});
