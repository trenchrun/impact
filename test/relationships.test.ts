import { describe, expect, it } from 'vitest';
import { applyAction, whyUnavailable } from '../src/sim/actions.ts';
import { freeHours, runPlayerPhase } from '../src/sim/commitments.ts';
import { JOB_HELP_HOURS, MAX_CONTACTS, MENTOR_DAYS, MENTOR_HOURS, RETIRE_AGE, SPEND_TIME_HOURS, WORK_AGE } from '../src/sim/config.ts';
import { measureImpact } from '../src/sim/impact.ts';
import { describePerson, describePlayer } from '../src/sim/inspect.ts';
import { addContact, enterWorld, type CharacterSpec } from '../src/sim/player.ts';
import { ageOn, generatePopulation } from '../src/sim/population.ts';
import { LINK, World, type Player } from '../src/sim/world.ts';
import { exactDiff, run, testCharacter } from './helpers.ts';

const N = 20_000;
const pop = generatePopulation(N, 17);

function playing(overrides: Partial<CharacterSpec> = {}): { world: World; player: Player } {
  const world = World.create(pop);
  return { world, player: enterWorld(world, testCharacter(pop, overrides)) };
}

function both(overrides: Partial<CharacterSpec> = {}): { world: World; without: World; player: Player } {
  const world = World.create(pop);
  const without = world.clone();
  return { world, without, player: enterWorld(world, testCharacter(pop, overrides)) };
}

const age = (world: World, i: number) => ageOn(pop, i, world.s.day);
const workingAge = (world: World, i: number) => age(world, i) >= WORK_AGE && age(world, i) < RETIRE_AGE - 1;

function stranger(player: Player, from = 0): number {
  let i = from;
  while (player.ties.includes(i) || ageOn(pop, i, 0) < WORK_AGE) i++;
  return i;
}

function employedContacts(world: World, player: Player): number[] {
  return player.ties.filter((t) => workingAge(world, t) && world.s.employer[t] >= 0);
}

function makeUnemployed(world: World, i: number): void {
  world.s.firms.headcount[world.s.employer[i]]--;
  world.s.employer[i] = -1;
}

function employAt(world: World, i: number, f: number): void {
  if (world.s.employer[i] >= 0) world.s.firms.headcount[world.s.employer[i]]--;
  world.s.employer[i] = f;
  world.s.firms.headcount[f]++;
}

function jobSeeker(world: World, player: Player): number {
  const [t] = employedContacts(world, player);
  if (t === undefined) throw new Error('No employed contact');
  makeUnemployed(world, t);
  return t;
}

const kindsFor = (player: Player, person: number) =>
  player.commitments.filter((c) => 'person' in c && c.person === person).map((c) => c.kind);

describe('befriend', () => {
  it('succeeds between two of the most sociable people', () => {
    const { world, player } = playing({ traits: { sociability: 1, ambition: 0.5, generosity: 0.5, charisma: 0.5 } });
    const p = stranger(player);
    const saved = pop.sociability[p];
    try {
      pop.sociability[p] = 1;
      expect(whyUnavailable(world, 'befriend', { person: p })).toBeNull();
      expect(applyAction(world, { type: 'befriend', person: p }).ok).toBe(true);
    } finally {
      pop.sociability[p] = saved;
    }
    expect(player.ties).toContain(p);
    expect(world.s.link[p] & LINK.FRIEND).toBeTruthy();
  });

  it('is refused for someone you already know', () => {
    const { world, player } = playing();
    const t = player.ties[0];
    const known = player.ties.length;
    expect(whyUnavailable(world, 'befriend', { person: t })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'befriend', person: t }).ok).toBe(false);
    expect(player.ties).toHaveLength(known);
  });

  it('is refused at MAX_CONTACTS', () => {
    const { world, player } = playing();
    for (let i = 0; player.ties.length < MAX_CONTACTS; i++) addContact(world, player, i);
    const p = stranger(player);
    expect(whyUnavailable(world, 'befriend', { person: p })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'befriend', person: p }).ok).toBe(false);
    expect(player.ties).not.toContain(p);
  });
});

describe('unfriend', () => {
  it('removes the contact and their link flags, ends time and mentoring for them, and keeps a loan', () => {
    const { world, player } = playing();
    const t = player.ties[0];
    world.s.edu[t] = 0;
    for (const type of ['spendTime', 'mentor'] as const) expect(applyAction(world, { type, person: t }).ok).toBe(true);
    expect(applyAction(world, { type: 'lendMoney', person: t, amount: 1_000 }).ok).toBe(true);
    expect(applyAction(world, { type: 'unfriend', person: t }).ok).toBe(true);
    expect(player.ties).not.toContain(t);
    expect(world.s.link[t]).toBe(0);
    expect(kindsFor(player, t)).toEqual(['loan']);
  });

  it('is refused for someone you do not know', () => {
    const { world, player } = playing();
    expect(applyAction(world, { type: 'unfriend', person: stranger(player) }).ok).toBe(false);
  });
});

describe('spendTime', () => {
  it("lifts the person's wellbeing above both their counterfactual and mere friendship within 30 days", () => {
    const { world, without, player } = both();
    const friendOnly = playing().world;
    const t = player.ties[0];
    expect(applyAction(world, { type: 'spendTime', person: t }).ok).toBe(true);
    run(world, 30);
    run(without, 30);
    run(friendOnly, 30);
    expect(world.s.wellbeing[t]).toBeGreaterThan(friendOnly.s.wellbeing[t]);
    expect(world.s.wellbeing[t]).toBeGreaterThan(without.s.wellbeing[t]);
  });

  it('makes them a close friend until you end it', () => {
    const { world, player } = playing();
    const t = player.ties[0];
    applyAction(world, { type: 'spendTime', person: t });
    expect(world.s.link[t] & LINK.CLOSE).toBeTruthy();
    expect(describePlayer(world)?.contacts.find((c) => c.id === t)?.close).toBe(true);
    const [c] = player.commitments;
    expect(applyAction(world, { type: 'endCommitment', id: c.id }).ok).toBe(true);
    expect(world.s.link[t] & LINK.CLOSE).toBe(0);
    expect(world.s.link[t] & LINK.FRIEND).toBeTruthy();
  });

  it('is refused for a stranger, and a second time for the same person', () => {
    const { world, player } = playing();
    expect(applyAction(world, { type: 'spendTime', person: stranger(player) }).ok).toBe(false);
    const t = player.ties[0];
    expect(applyAction(world, { type: 'spendTime', person: t }).ok).toBe(true);
    expect(applyAction(world, { type: 'spendTime', person: t }).ok).toBe(false);
    expect(player.commitments).toHaveLength(1);
  });
});

describe('mentor', () => {
  it('raises their education one level after MENTOR_DAYS, in the world with you only, and keeps going', () => {
    const { world, without, player } = both();
    const t = player.ties[0];
    world.s.edu[t] = 1;
    without.s.edu[t] = 1;
    expect(applyAction(world, { type: 'mentor', person: t }).ok).toBe(true);
    run(world, MENTOR_DAYS - 1);
    expect(world.s.edu[t]).toBe(1);
    world.tick();
    run(without, MENTOR_DAYS);
    expect(world.s.edu[t]).toBe(2);
    expect(without.s.edu[t]).toBe(1);
    expect(player.events.some((e) => e.ok && e.day === world.s.day)).toBe(true);
    expect(kindsFor(player, t)).toEqual(['mentor']);
  });

  it('ends with an event when they reach the highest level', () => {
    const { world, player } = playing();
    const t = player.ties[0];
    world.s.edu[t] = 2;
    applyAction(world, { type: 'mentor', person: t });
    run(world, MENTOR_DAYS);
    expect(world.s.edu[t]).toBe(3);
    expect(kindsFor(player, t)).toEqual([]);
    expect(player.events.some((e) => e.day === world.s.day)).toBe(true);
  });

  it('is refused at the highest level', () => {
    const { world, player } = playing();
    const t = player.ties[0];
    world.s.edu[t] = 3;
    expect(whyUnavailable(world, 'mentor', { person: t })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'mentor', person: t }).ok).toBe(false);
    expect(player.commitments).toHaveLength(0);
  });
});

describe('education', () => {
  it("a higher level raises an employed person's income the next day", () => {
    const world = World.create(pop);
    const without = world.clone();
    const i = Array.from({ length: N }, (_, k) => k).find((k) => workingAge(world, k) && world.s.employer[k] >= 0 && world.s.edu[k] < 3) ?? -1;
    world.s.edu[i]++;
    world.tick();
    without.tick();
    expect(world.s.income[i]).toBeGreaterThan(without.s.income[i]);
  });

  it('shows on the person card as it is in each world', () => {
    const { world, without, player } = both();
    const t = player.ties[0];
    world.s.edu[t] = 3;
    without.s.edu[t] = 1;
    const card = describePerson(world, without, t);
    expect(card.withYou.edu).toBe(3);
    expect(card.withoutYou?.edu).toBe(1);
  });

  it('a changed level counts as a life that differs', () => {
    const world = World.create(pop);
    const without = world.clone();
    world.s.edu[42] = world.s.edu[42] === 3 ? 2 : world.s.edu[42] + 1;
    expect(measureImpact(world, without).touched).toBe(1);
  });
});

describe('helpFindJob', () => {
  it('gets them hired at an opening in your business the next day, then ends with an event', () => {
    const { world, player } = playing();
    expect(applyAction(world, { type: 'startBusiness', cell: player.cell, investment: 25_000, wageLevel: 'market' }).ok).toBe(true);
    const [f] = player.firms;
    const F = world.s.firms;
    const u = jobSeeker(world, player);
    expect(applyAction(world, { type: 'helpFindJob', person: u }).ok).toBe(true);
    F.capacity[f] = F.headcount[f] + 10;
    F.ext[f] += 10_000;
    F.revEma[f] += 10_000;
    const events = player.events.length;
    world.tick();
    expect(world.s.employer[u]).toBe(f);
    expect(kindsFor(player, u)).toEqual([]);
    expect(player.events.length).toBeGreaterThan(events);
  });

  it("hires them where a contact of yours works when that employer has an opening, updating its staff and openings", () => {
    const { world, player } = playing();
    const F = world.s.firms;
    const u = jobSeeker(world, player);
    const f = world.s.employer[employedContacts(world, player)[0]];
    for (const t of player.ties) if (t !== u) employAt(world, t, f);
    F.vacancies.fill(0);
    F.vacancies[f] = 1;
    const staff = F.headcount[f];
    expect(applyAction(world, { type: 'helpFindJob', person: u }).ok).toBe(true);
    runPlayerPhase(world, world.s.day + 1, 'labor');
    expect(world.s.employer[u]).toBe(f);
    expect(F.headcount[f]).toBe(staff + 1);
    expect(F.vacancies[f]).toBe(0);
    expect(kindsFor(player, u)).toEqual([]);
    expect(player.events).toHaveLength(1);
  });

  it('ends with an event once they find a job some other way', () => {
    const { world, player } = playing();
    const u = jobSeeker(world, player);
    applyAction(world, { type: 'helpFindJob', person: u });
    employAt(world, u, 0);
    world.s.firms.vacancies.fill(0);
    runPlayerPhase(world, world.s.day + 1, 'labor');
    expect(kindsFor(player, u)).toEqual([]);
    expect(player.events).toHaveLength(1);
  });

  it('is refused for an employed contact', () => {
    const { world, player } = playing();
    const [t] = employedContacts(world, player);
    expect(whyUnavailable(world, 'helpFindJob', { person: t })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'helpFindJob', person: t }).ok).toBe(false);
    expect(player.commitments).toHaveLength(0);
  });
});

describe('persuade', () => {
  it('is refused before you have an idea', () => {
    const { world, player } = playing();
    expect(applyAction(world, { type: 'persuade', person: player.ties[0] }).ok).toBe(false);
  });

  it('is refused when the person already holds your idea', () => {
    const { world, player } = playing();
    player.idea = 'Plant trees';
    const t = player.ties[0];
    world.s.idea[t] = 1;
    expect(whyUnavailable(world, 'persuade', { person: t })).toEqual(expect.stringMatching(/\S/));
    expect(applyAction(world, { type: 'persuade', person: t }).ok).toBe(false);
  });

  it('with openness and idea strength at 1, convinces people, who hold the idea only in the world with you', () => {
    const { world, without, player } = both();
    player.idea = 'Plant trees';
    world.s.ideaStrength = 1;
    const saved = player.ties.map((t) => pop.openness[t]);
    let persuaded: number[] = [];
    try {
      for (const t of player.ties) pop.openness[t] = 1;
      persuaded = player.ties.filter((t) => applyAction(world, { type: 'persuade', person: t }).ok);
    } finally {
      player.ties.forEach((t, k) => (pop.openness[t] = saved[k]));
    }
    expect(persuaded.length).toBeGreaterThan(0);
    expect(player.ties.every((t) => world.s.idea[t] === (persuaded.includes(t) ? 1 : 0) && without.s.idea[t] === 0)).toBe(true);
    expect(world.s.ideaCount).toBe(persuaded.length);
  });
});

describe('hours budget', () => {
  it('spending time, mentoring and job help are refused when they do not fit your free hours', () => {
    const { world, player } = playing({ occupation: 'professional' });
    const types = ['spendTime', 'mentor', 'helpFindJob'] as const;
    const eligible = player.ties.filter((t) => workingAge(world, t));
    for (const t of eligible) {
      if (world.s.employer[t] >= 0) makeUnemployed(world, t);
      world.s.edu[t] = 0;
    }
    const [u, ...others] = eligible;
    for (const type of types) expect(whyUnavailable(world, type, { person: u })).toBeNull();
    for (const t of others) for (const type of types) applyAction(world, { type, person: t });
    expect(freeHours(player)).toBeLessThan(Math.min(SPEND_TIME_HOURS, MENTOR_HOURS, JOB_HELP_HOURS));
    const before = player.commitments.length;
    for (const type of types) {
      expect(whyUnavailable(world, type, { person: u })).toEqual(expect.stringMatching(/\S/));
      expect(applyAction(world, { type, person: u }).ok).toBe(false);
    }
    expect(player.commitments).toHaveLength(before);
  });
});

describe('locality', () => {
  it('spending time with, mentoring and persuading a contact stay local after a day', () => {
    const { world, without, player } = both();
    const t = player.ties[0];
    world.s.edu[t] = 0;
    applyAction(world, { type: 'spendTime', person: t });
    applyAction(world, { type: 'mentor', person: t });
    player.idea = 'Plant trees';
    world.s.ideaStrength = 1;
    applyAction(world, { type: 'persuade', person: t });
    world.tick();
    without.tick();
    expect(exactDiff(world, without)).toBeLessThan(N * 0.02);
  });
});
