/** Player actions aimed at specific people: money, time and help. */
import type { ActionResult } from './actions.ts';
import { money } from './commitments.ts';
import { DONATE_RECIPIENTS, JOB_HELP_HOURS, MENTOR_DAYS, MENTOR_HOURS, RETIRE_AGE, SPEND_TIME_HOURS, WORK_AGE } from './config.ts';
import { ageOn, nameOf } from './population.ts';
import { LINK, type Player, type World } from './world.ts';

/** Which of your adult contacts a gift to your contacts reaches. */
export type GiftGroup = 'poorest' | 'unemployed' | 'everyone';

const NO_ADULTS = 'You do not know any adults to give to yet.';

const WHO: Record<GiftGroup, { none: string; whom: (n: number) => string }> = {
  poorest: { none: NO_ADULTS, whom: (n) => `the ${n} people you know who were struggling most` },
  unemployed: { none: 'None of the people you know is out of work.', whom: (n) => `the ${n} people you know who are out of work` },
  everyone: { none: NO_ADULTS, whom: (n) => `the ${n} adults you know` },
};

/** Splits `amount` equally among your adult contacts in the group; the poorest are the DONATE_RECIPIENTS with the least savings. */
export function giveToContacts(world: World, player: Player, amount: number, who: GiftGroup): ActionResult {
  const { pop, s } = world;
  let recipients = player.ties.filter((t) => ageOn(pop, t, s.day) >= WORK_AGE);
  if (who === 'unemployed') recipients = recipients.filter((t) => s.employer[t] < 0 && ageOn(pop, t, s.day) < RETIRE_AGE);
  if (who === 'poorest') recipients = recipients.sort((a, b) => s.wealth[a] - s.wealth[b]).slice(0, DONATE_RECIPIENTS);
  if (!recipients.length) return { ok: false, message: WHO[who].none };
  const each = amount / recipients.length;
  for (const t of recipients) s.wealth[t] += each;
  player.wealth -= amount;
  player.given += amount;
  const first = nameOf(pop.seed, recipients[0]);
  if (recipients.length === 1) return { ok: true, message: `You gave ${money(amount)} to ${first}.` };
  return { ok: true, message: `You gave ${money(each)} each to ${WHO[who].whom(recipients.length)}, including ${first}.` };
}

/** Moves `amount` from your savings to the person's. */
export function giveMoney(world: World, player: Player, person: number, amount: number): ActionResult {
  world.s.wealth[person] += amount;
  player.wealth -= amount;
  player.given += amount;
  return { ok: true, message: `You gave ${money(amount)} to ${nameOf(world.pop.seed, person)}.` };
}

/** Starts paying the person `perWeek`, a seventh of it every day. */
export function supportRegularly(world: World, player: Player, person: number, perWeek: number): ActionResult {
  player.commitments.push({ id: player.nextCommitmentId++, kind: 'support', since: world.s.day, person, perWeek });
  return { ok: true, message: `You will send ${nameOf(world.pop.seed, person)} ${money(perWeek)} every week, starting tomorrow.` };
}

/** Moves `amount` to the person, who repays it from their income while employed. */
export function lendMoney(world: World, player: Player, person: number, amount: number): ActionResult {
  world.s.wealth[person] += amount;
  player.wealth -= amount;
  player.commitments.push({ id: player.nextCommitmentId++, kind: 'loan', since: world.s.day, person, remaining: amount });
  return {
    ok: true,
    message: `You lent ${money(amount)} to ${nameOf(world.pop.seed, person)}, who will repay it a little each day while employed.`,
  };
}

/** Starts spending time with the person every week, which makes them a close friend while it lasts. */
export function spendTime(world: World, player: Player, person: number): ActionResult {
  player.commitments.push({ id: player.nextCommitmentId++, kind: 'spendTime', since: world.s.day, person });
  world.s.link[person] |= LINK.CLOSE;
  return { ok: true, message: `You will spend an evening a week with ${nameOf(world.pop.seed, person)}, ${SPEND_TIME_HOURS} hours a week.` };
}

/** Starts mentoring the person, which raises their education a level every MENTOR_DAYS. */
export function mentor(world: World, player: Player, person: number): ActionResult {
  player.commitments.push({ id: player.nextCommitmentId++, kind: 'mentor', since: world.s.day, person, days: 0 });
  const name = nameOf(world.pop.seed, person);
  return { ok: true, message: `You started mentoring ${name}, ${MENTOR_HOURS} hours a week; it takes ${MENTOR_DAYS} days to raise their education a level.` };
}

/** Starts asking around every day for a job for the person, until they are hired. */
export function helpFindJob(world: World, player: Player, person: number): ActionResult {
  player.commitments.push({ id: player.nextCommitmentId++, kind: 'jobHelp', since: world.s.day, person });
  const name = nameOf(world.pop.seed, person);
  return { ok: true, message: `You will ask around for a job for ${name} every day, ${JOB_HELP_HOURS} hours a week, until they are hired.` };
}

function tied(world: World, a: number, b: number): boolean {
  const { tieStart, ties } = world.pop;
  for (let j = tieStart[a]; j < tieStart[a + 1]; j++) if (ties[j] === b) return true;
  for (let j = tieStart[b]; j < tieStart[b + 1]; j++) if (ties[j] === a) return true;
  return false;
}

/** Why two people can't be introduced (the same person, either has the other among their ties, introduced already), or null. */
export function introductionProblem(world: World, player: Player, a: number, b: number): string | null {
  const seed = world.pop.seed;
  if (a === b) return `You can't introduce ${nameOf(seed, a)} to themselves.`;
  if (tied(world, a, b)) return `${nameOf(seed, a)} and ${nameOf(seed, b)} already know each other.`;
  const done = player.introductions.some((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
  return done ? `You already introduced ${nameOf(seed, a)} and ${nameOf(seed, b)}.` : null;
}

/** Introduces two of your contacts, who from then on pass each other job openings and your idea like a tie. */
export function introduce(world: World, player: Player, person: number, other: number): ActionResult {
  const problem = introductionProblem(world, player, person, other);
  if (problem) return { ok: false, message: problem };
  player.introductions.push({ a: person, b: other });
  const seed = world.pop.seed;
  return {
    ok: true,
    message: `You introduced ${nameOf(seed, person)} to ${nameOf(seed, other)}. From now on each can help the other find a job and pass on your idea.`,
  };
}
