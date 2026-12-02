import { describe, expect, it } from 'vitest';
import { applyAction, whyUnavailable } from '../src/sim/actions.ts';
import { freeHours } from '../src/sim/commitments.ts';
import { MAX_CONTACTS, MAX_INTRODUCTIONS, RETIRE_AGE, WORK_AGE } from '../src/sim/config.ts';
import { describePerson } from '../src/sim/inspect.ts';
import { addContact, enterWorld } from '../src/sim/player.ts';
import { ageOn, generatePopulation } from '../src/sim/population.ts';
import { World, type Player } from '../src/sim/world.ts';
import { exactDiff, testCharacter } from './helpers.ts';

const N = 20_000;
const pop = generatePopulation(N, 31);

function playing(): { world: World; player: Player } {
  const world = World.create(pop);
  return { world, player: enterWorld(world, testCharacter(pop)) };
}

function knowingMany(): { world: World; player: Player } {
  const { world, player } = playing();
  for (let i = 0; player.ties.length < MAX_CONTACTS; i++) addContact(world, player, i);
  return { world, player };
}

const staticTies = (i: number) => Array.from(pop.ties.subarray(pop.tieStart[i], pop.tieStart[i + 1]));
const tied = (a: number, b: number) => staticTies(a).includes(b) || staticTies(b).includes(a);
const workingAge = (world: World, i: number) => ageOn(pop, i, world.s.day) >= WORK_AGE && ageOn(pop, i, world.s.day) < RETIRE_AGE - 1;

function pairs(player: Player, count: number): [number, number][] {
  const half = Math.floor(player.ties.length / 2);
  const givers = player.ties.slice(0, half);
  const out: [number, number][] = [];
  for (const r of player.ties.slice(half)) {
    const g = givers.find((g) => !tied(g, r));
    if (g !== undefined) out.push([g, r]);
    if (out.length === count) return out;
  }
  throw new Error('Not enough untied contacts');
}

function jobSeekerAndGiver(world: World, player: Player): [number, number] {
  const { s } = world;
  const g = player.ties.find((t) => workingAge(world, t) && s.employer[t] >= 0);
  const r = player.ties.find((t) => g !== undefined && t !== g && workingAge(world, t) && !tied(g, t));
  if (g === undefined || r === undefined) throw new Error('No job seeker and giver');
  return [r, g];
}

function makeUnemployed(world: World, i: number): void {
  if (world.s.employer[i] >= 0) world.s.firms.headcount[world.s.employer[i]]--;
  world.s.employer[i] = -1;
}

function addOpenings(world: World, f: number): void {
  const F = world.s.firms;
  F.capacity[f] = F.headcount[f] + 30;
  F.ext[f] += 50_000;
  F.revEma[f] += 50_000;
}

const introduce = (world: World, person: number, other: number) => applyAction(world, { type: 'introduce', person, other });

describe('introduce', () => {
  it('records the pair at no cost in hours, and it lasts when you unfriend either of them', () => {
    const { world, player } = playing();
    const [[a, b]] = pairs(player, 1);
    const hours = freeHours(player);
    expect(whyUnavailable(world, 'introduce', { person: a })).toBeNull();
    expect(introduce(world, a, b).ok).toBe(true);
    expect(freeHours(player)).toBe(hours);
    applyAction(world, { type: 'unfriend', person: a });
    applyAction(world, { type: 'unfriend', person: b });
    expect(player.introductions).toEqual([{ a, b }]);
  });

  it('lists the people you introduced someone to on their card', () => {
    const { world, player } = playing();
    const [[a, b]] = pairs(player, 1);
    introduce(world, a, b);
    expect(describePerson(world, null, a).introducedTo.map((p) => p.id)).toEqual([b]);
    expect(describePerson(world, null, b).introducedTo.map((p) => p.id)).toEqual([a]);
  });

  it('is refused when either person is someone you do not know', () => {
    const { world, player } = playing();
    let stranger = 0;
    while (player.ties.includes(stranger)) stranger++;
    const t = player.ties[0];
    expect(whyUnavailable(world, 'introduce', { person: stranger })).toEqual(expect.stringMatching(/\S/));
    expect(introduce(world, stranger, t).ok).toBe(false);
    expect(introduce(world, t, stranger).ok).toBe(false);
    expect(player.introductions).toEqual([]);
  });

  it('is refused for the same person twice', () => {
    const { world, player } = playing();
    expect(introduce(world, player.ties[0], player.ties[0]).ok).toBe(false);
    expect(player.introductions).toEqual([]);
  });

  it('is refused for two people who already know each other', () => {
    const { world, player } = playing();
    const t = player.ties.find((c) => staticTies(c).length > 0);
    if (t === undefined) throw new Error('No contact with ties');
    const [u] = staticTies(t);
    addContact(world, player, u);
    expect(introduce(world, t, u).ok).toBe(false);
    expect(introduce(world, u, t).ok).toBe(false);
    expect(player.introductions).toEqual([]);
  });

  it('is refused for a pair already introduced, in either order', () => {
    const { world, player } = playing();
    const [[a, b]] = pairs(player, 1);
    expect(introduce(world, a, b).ok).toBe(true);
    expect(introduce(world, a, b).ok).toBe(false);
    expect(introduce(world, b, a).ok).toBe(false);
    expect(player.introductions).toHaveLength(1);
  });

  it('is refused at MAX_INTRODUCTIONS', () => {
    const { world, player } = knowingMany();
    const all = pairs(player, MAX_INTRODUCTIONS + 1);
    for (const [a, b] of all.slice(0, MAX_INTRODUCTIONS)) expect(introduce(world, a, b).ok).toBe(true);
    const [a, b] = all[MAX_INTRODUCTIONS];
    expect(whyUnavailable(world, 'introduce', { person: a })).toEqual(expect.stringMatching(/\S/));
    expect(introduce(world, a, b).ok).toBe(false);
    expect(player.introductions).toHaveLength(MAX_INTRODUCTIONS);
  });
});

describe('job channel', () => {
  it('gets an unemployed person a job at the employer of the one you introduced them to, with an event', () => {
    const { world, player } = playing();
    const [r, g] = jobSeekerAndGiver(world, player);
    const f = world.s.employer[g];
    makeUnemployed(world, r);
    addOpenings(world, f);
    expect(introduce(world, r, g).ok).toBe(true);
    const events = player.events.length;
    for (let d = 0; d < 60 && world.s.employer[r] < 0; d++) world.tick();
    expect(world.s.employer[r]).toBe(f);
    expect(player.events.length).toBeGreaterThan(events);
  });
});

describe('idea channel', () => {
  function ideaWorlds(): { introduced: World; plain: World; receivers: number[] } {
    const worlds = [knowingMany(), knowingMany()];
    const all = pairs(worlds[0].player, MAX_INTRODUCTIONS);
    for (const { world, player } of worlds) {
      player.idea = 'Plant trees';
      world.s.ideaStrength = 1;
      for (const [g] of all) world.s.idea[g] = 1;
      world.s.ideaCount = world.s.idea.reduce((sum, v) => sum + v, 0);
    }
    for (const [g, r] of all) expect(introduce(worlds[0].world, g, r).ok).toBe(true);
    return { introduced: worlds[0].world, plain: worlds[1].world, receivers: all.map(([, r]) => r) };
  }

  function withOpenReceivers<T>(receivers: number[], fn: () => T): T {
    const saved = receivers.map((r) => pop.openness[r]);
    try {
      for (const r of receivers) pop.openness[r] = 1;
      return fn();
    } finally {
      receivers.forEach((r, k) => (pop.openness[r] = saved[k]));
    }
  }

  const holdersOnlyIn = (w: World, other: World) => {
    const only: number[] = [];
    for (let i = 0; i < N; i++) if (w.s.idea[i] && !other.s.idea[i]) only.push(i);
    return only;
  };

  it('gives the world with introductions more idea holders after 30 days', () => {
    const { introduced, plain, receivers } = ideaWorlds();
    withOpenReceivers(receivers, () => {
      for (let d = 0; d < 30; d++) {
        introduced.tick();
        plain.tick();
      }
    });
    expect(introduced.s.ideaCount).toBeGreaterThan(plain.s.ideaCount);
  });

  it('first makes the worlds differ by receivers adopting your idea in the world with introductions', () => {
    const { introduced, plain, receivers } = ideaWorlds();
    const first = withOpenReceivers(receivers, () => {
      for (let d = 0; d < 30; d++) {
        introduced.tick();
        plain.tick();
        const added = holdersOnlyIn(introduced, plain);
        const missing = holdersOnlyIn(plain, introduced);
        if (added.length || missing.length) return { added, missing };
      }
      return null;
    });
    expect(first?.missing).toEqual([]);
    expect(first?.added.every((i) => receivers.includes(i))).toBe(true);
  });
});

describe('locality', () => {
  it('an introduction to someone who holds your idea and has openings at work stays local after a day', () => {
    const world = World.create(pop);
    const without = world.clone();
    const player = enterWorld(world, testCharacter(pop));
    const [r, g] = jobSeekerAndGiver(world, player);
    for (const w of [world, without]) {
      makeUnemployed(w, r);
      addOpenings(w, w.s.employer[g]);
      w.s.idea[g] = 1;
      w.s.ideaCount = 1;
      w.s.ideaStrength = 1;
    }
    player.idea = 'Plant trees';
    expect(introduce(world, r, g).ok).toBe(true);
    world.tick();
    without.tick();
    expect(exactDiff(world, without)).toBeLessThan(N * 0.02);
  });
});
