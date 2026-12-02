/** The player's ongoing commitments, their weekly hours budget, and the tick's player phases that run them.
 * Player phases cost O(contacts + commitments + introductions), never a pass over everyone. */
import type { ActionResult } from './actions.ts';
import {
  ADVOCACY_P,
  BUSINESS_HOURS,
  CAMPAIGN_COST_PER_DAY,
  CAMPAIGN_HOURS,
  CAMPAIGN_REACH,
  IDEA_BASE_P,
  INTRO_IDEA_P,
  INTRO_JOB_P,
  JOB_HELP_HOURS,
  JOB_HELP_TIES,
  LAYOFF_RATE,
  LOAN_REPAY_SHARE,
  MENTOR_DAYS,
  MENTOR_HOURS,
  OCCUPATION_HOURS,
  PROMOTE_IDEA_HOURS,
  RETIRE_AGE,
  SPEND_TIME_HOURS,
  WEEK_FREE_HOURS,
  WORK_AGE,
} from './config.ts';
import { loseJob, playerEntity } from './player.ts';
import { ageOn, nameOf, pickInCell } from './population.ts';
import { P, rnd } from './rng.ts';
import { LINK, TOP_EDU, type Player, type World } from './world.ts';

export type Commitment =
  | { id: number; kind: 'promoteIdea'; since: number }
  | { id: number; kind: 'support'; since: number; person: number; perWeek: number }
  | { id: number; kind: 'loan'; since: number; person: number; remaining: number }
  | { id: number; kind: 'spendTime'; since: number; person: number }
  | { id: number; kind: 'mentor'; since: number; person: number; /** Days mentored toward their next education level. */ days: number }
  | { id: number; kind: 'jobHelp'; since: number; person: number }
  | { id: number; kind: 'campaign'; since: number; cell: number };

/** Tick phases a commitment can act in besides idea spreading: after spending, and after the labor market. */
export type PlayerPhase = 'money' | 'labor';

export interface CommitmentView {
  id: number;
  kind: Commitment['kind'];
  label: string;
  detail: string;
  person: number | null;
  cell: number | null;
  hoursPerWeek: number;
  costPerDay: number;
}

/** An amount in whole dollars, for messages and events. */
export function money(v: number): string {
  return `$${Math.round(v).toLocaleString('en-US')}`;
}

function hoursOf(c: Commitment): number {
  switch (c.kind) {
    case 'promoteIdea':
      return PROMOTE_IDEA_HOURS;
    case 'support':
    case 'loan':
      return 0;
    case 'spendTime':
      return SPEND_TIME_HOURS;
    case 'mentor':
      return MENTOR_HOURS;
    case 'jobHelp':
      return JOB_HELP_HOURS;
    case 'campaign':
      return CAMPAIGN_HOURS;
  }
}

function phaseOf(c: Commitment): PlayerPhase | null {
  switch (c.kind) {
    case 'promoteIdea':
    case 'spendTime':
      return null;
    case 'support':
    case 'loan':
    case 'campaign':
      return 'money';
    case 'mentor':
    case 'jobHelp':
      return 'labor';
  }
}

/** Weekly hours taken by your occupation, the businesses you run and your commitments. */
export function hoursUsed(player: Player): number {
  let hours = OCCUPATION_HOURS[player.spec.occupation] + BUSINESS_HOURS * player.firms.length;
  for (const c of player.commitments) hours += hoursOf(c);
  return hours;
}

/** Weekly hours left; actions that cost hours are unavailable when they don't fit, so this never goes negative. */
export function freeHours(player: Player): number {
  return WEEK_FREE_HOURS - hoursUsed(player);
}

/** Whether you have a commitment of this kind to this person. */
export function committedTo(player: Player, kind: Commitment['kind'], person: number): boolean {
  return player.commitments.some((c) => c.kind === kind && 'person' in c && c.person === person);
}

/** Ends one of the player's commitments, freeing its hours; ending time spent together clears their CLOSE link. */
export function endCommitment(world: World, id: number): ActionResult {
  const player = world.player;
  const index = player ? player.commitments.findIndex((c) => c.id === id) : -1;
  if (!player || index < 0) return { ok: false, message: `You have no commitment ${id}.` };
  const [c] = player.commitments.splice(index, 1);
  switch (c.kind) {
    case 'promoteIdea':
      return { ok: true, message: 'You stopped promoting your idea. It now lives or dies on its own.' };
    case 'support':
      return { ok: true, message: `You stopped supporting ${nameOf(world.pop.seed, c.person)}.` };
    case 'loan':
      return { ok: true, message: `You forgave the ${money(c.remaining)} ${nameOf(world.pop.seed, c.person)} still owed you.` };
    case 'spendTime':
      world.s.link[c.person] &= ~LINK.CLOSE;
      return { ok: true, message: `You stopped spending time with ${nameOf(world.pop.seed, c.person)}.` };
    case 'mentor':
      return { ok: true, message: `You stopped mentoring ${nameOf(world.pop.seed, c.person)}.` };
    case 'jobHelp':
      return { ok: true, message: `You stopped helping ${nameOf(world.pop.seed, c.person)} find a job.` };
    case 'campaign':
      return { ok: true, message: 'You ended your idea campaign in that neighborhood.' };
  }
}

/** What the UI shows for a commitment. */
export function commitmentView(world: World, c: Commitment): CommitmentView {
  const base = { id: c.id, kind: c.kind, person: null, cell: null, hoursPerWeek: hoursOf(c), costPerDay: 0 };
  switch (c.kind) {
    case 'promoteIdea':
      return { ...base, label: 'Promoting your idea', detail: `"${world.player?.idea ?? ''}", since day ${c.since}` };
    case 'support':
      return {
        ...base,
        label: `Supporting ${nameOf(world.pop.seed, c.person)}`,
        detail: `${money(c.perWeek)} a week, since day ${c.since}`,
        person: c.person,
        costPerDay: c.perWeek / 7,
      };
    case 'loan':
      return {
        ...base,
        label: `Loan to ${nameOf(world.pop.seed, c.person)}`,
        detail: `${money(c.remaining)} left to repay, since day ${c.since}`,
        person: c.person,
      };
    case 'spendTime':
      return { ...base, label: `Spending time with ${nameOf(world.pop.seed, c.person)}`, detail: `Since day ${c.since}`, person: c.person };
    case 'mentor':
      return {
        ...base,
        label: `Mentoring ${nameOf(world.pop.seed, c.person)}`,
        detail: `Next education level in ${MENTOR_DAYS - c.days} days, since day ${c.since}`,
        person: c.person,
      };
    case 'jobHelp':
      return { ...base, label: `Helping ${nameOf(world.pop.seed, c.person)} find a job`, detail: `Since day ${c.since}`, person: c.person };
    case 'campaign':
      return {
        ...base,
        label: 'Idea campaign',
        detail: `"${world.player?.idea ?? ''}", since day ${c.since}`,
        cell: c.cell,
        costPerDay: CAMPAIGN_COST_PER_DAY,
      };
  }
}

function hire(world: World, person: number, f: number): void {
  const F = world.s.firms;
  world.s.employer[person] = f;
  F.vacancies[f]--;
  F.headcount[f]++;
}

/** One day of job help: an opening at one of your businesses, else at the employer of a contact you ask; false once it ends. */
function helpFindJob(world: World, player: Player, person: number, day: number): boolean {
  const { pop, s } = world;
  const F = s.firms;
  const name = nameOf(pop.seed, person);
  if (s.employer[person] >= 0) {
    player.events.push({ day, ok: true, text: `${name} found a job, so you stopped asking around for them.` });
    return false;
  }
  if (ageOn(pop, person, day) >= RETIRE_AGE) {
    player.events.push({ day, ok: false, text: `${name} has retired, so you stopped looking for a job for them.` });
    return false;
  }
  const own = player.firms.find((f) => F.vacancies[f] > 0);
  if (own !== undefined) {
    hire(world, person, own);
    player.events.push({ day, ok: true, text: `You hired ${name} at your business.` });
    return false;
  }
  const ties = player.ties;
  for (let k = 0; k < JOB_HELP_TIES && ties.length > 0; k++) {
    const t = ties[Math.floor(rnd(pop.seed, person, day, P.JOB_HELP, k) * ties.length)];
    const f = s.employer[t];
    if (f < 0 || F.vacancies[f] <= 0) continue;
    hire(world, person, f);
    player.events.push({ day, ok: true, text: `${name} got a job where ${nameOf(pop.seed, t)} works, thanks to your asking around.` });
    return false;
  }
  return true;
}

/** Runs one day of a commitment in its phase, logging what happened; false when it has ended. */
function runDay(world: World, player: Player, c: Commitment, day: number): boolean {
  const s = world.s;
  switch (c.kind) {
    case 'promoteIdea':
      return true;
    case 'support': {
      const due = c.perWeek / 7;
      if (player.wealth < due) {
        const name = nameOf(world.pop.seed, c.person);
        player.events.push({ day, ok: false, text: `You could no longer afford ${money(due)} a day for ${name}, so your support ended.` });
        return false;
      }
      player.wealth -= due;
      s.wealth[c.person] += due;
      player.given += due;
      return true;
    }
    case 'loan': {
      if (s.employer[c.person] < 0) return true;
      const repaid = Math.min(c.remaining, LOAN_REPAY_SHARE * s.income[c.person], Math.max(0, s.wealth[c.person]));
      s.wealth[c.person] -= repaid;
      player.wealth += repaid;
      c.remaining -= repaid;
      if (c.remaining > 0) return true;
      player.events.push({ day, ok: true, text: `${nameOf(world.pop.seed, c.person)} has repaid your loan in full.` });
      return false;
    }
    case 'spendTime':
      return true;
    case 'mentor': {
      if (++c.days < MENTOR_DAYS) return true;
      c.days = 0;
      const level = ++s.edu[c.person];
      const name = nameOf(world.pop.seed, c.person);
      if (level < TOP_EDU) {
        player.events.push({ day, ok: true, text: `Your mentoring raised ${name}'s education a level.` });
        return true;
      }
      player.events.push({ day, ok: true, text: `Your mentoring brought ${name} to the highest education level, so it is complete.` });
      return false;
    }
    case 'jobHelp':
      return helpFindJob(world, player, c.person, day);
    case 'campaign':
      if (player.wealth < CAMPAIGN_COST_PER_DAY) {
        player.events.push({ day, ok: false, text: `You could no longer afford ${money(CAMPAIGN_COST_PER_DAY)} a day, so your idea campaign ended.` });
        return false;
      }
      player.wealth -= CAMPAIGN_COST_PER_DAY;
      return true;
  }
}

/** Lays you off your job at a firm with the chance a worker there has today, with an event. */
function layoffCheck(world: World, player: Player, day: number): void {
  const f = player.employer;
  const pressure = f >= 0 ? world.s.firms.firePressure[f] : 0;
  if (pressure <= 0 || rnd(world.pop.seed, playerEntity(world), day, P.PLAYER_LAYOFF) >= LAYOFF_RATE * pressure) return;
  loseJob(world, player);
  player.events.push({ day, ok: false, text: `Firm ${f} cut staff and laid you off. Your income is now ${money(player.income)} a day.` });
}

/** Each introduced pair passes openings both ways: an unemployed one of working age may be hired where the other works, with an event. */
function introductionJobs(world: World, player: Player, day: number): void {
  const { pop, s } = world;
  const F = s.firms;
  for (let slot = 0; slot < player.introductions.length; slot++) {
    const { a, b } = player.introductions[slot];
    for (let dir = 0; dir < 2; dir++) {
      const r = dir ? b : a;
      const g = dir ? a : b;
      const f = s.employer[g];
      if (s.employer[r] >= 0 || f < 0 || F.vacancies[f] <= 0) continue;
      const age = ageOn(pop, r, day);
      // Sub-keys 4 * slot + 0..3 keep the draws unique for someone in several introductions.
      if (age < WORK_AGE || age >= RETIRE_AGE || rnd(pop.seed, r, day, P.INTRO, 4 * slot + dir) >= INTRO_JOB_P) continue;
      hire(world, r, f);
      player.events.push({ day, ok: true, text: `${nameOf(pop.seed, r)} got a job where ${nameOf(pop.seed, g)} works, thanks to your introduction.` });
    }
  }
}

/** Runs this phase's commitments in id order, dropping the ones that end; the labor phase checks your layoff first and runs introductions last. */
export function runPlayerPhase(world: World, day: number, phase: PlayerPhase): void {
  const player = world.player;
  if (!player) return;
  if (phase === 'labor') layoffCheck(world, player, day);
  const kept: Commitment[] = [];
  for (const c of player.commitments) {
    if (phaseOf(c) !== phase || runDay(world, player, c, day)) kept.push(c);
  }
  player.commitments = kept;
  if (phase === 'labor') introductionJobs(world, player, day);
}

/** Adds today's adoptions caused by the player into `next`; returns how many. */
export function runIdeaPhase(world: World, day: number, next: Uint8Array): number {
  const { pop, s, player } = world;
  if (!player) return 0;
  let adopted = 0;
  for (const c of player.commitments) {
    switch (c.kind) {
      case 'promoteIdea':
        for (const t of player.ties) {
          if (!next[t] && rnd(pop.seed, t, day, P.ADVOCACY) < ADVOCACY_P * s.ideaStrength * pop.openness[t]) {
            next[t] = 1;
            adopted++;
          }
        }
        break;
      case 'campaign':
        // Draws keyed by the cell; one campaign per cell keeps the sub-keys unique.
        for (let j = 0; j < CAMPAIGN_REACH; j++) {
          const r = pickInCell(pop, c.cell, rnd(pop.seed, c.cell, day, P.CAMPAIGN, 2 * j));
          if (r < 0) break;
          if (s.idea[r] || next[r]) continue;
          if (rnd(pop.seed, c.cell, day, P.CAMPAIGN, 2 * j + 1) < ADVOCACY_P * s.ideaStrength * pop.openness[r]) {
            next[r] = 1;
            adopted++;
          }
        }
        break;
    }
  }
  // An introduced pair passes the idea both ways, like a tie: read from yesterday's holders, written into today's.
  const pIntro = INTRO_IDEA_P * IDEA_BASE_P * s.ideaStrength;
  for (let slot = 0; slot < player.introductions.length; slot++) {
    const { a, b } = player.introductions[slot];
    for (let dir = 0; dir < 2; dir++) {
      const r = dir ? b : a;
      const g = dir ? a : b;
      if (!s.idea[g] || s.idea[r] || next[r]) continue;
      if (rnd(pop.seed, r, day, P.INTRO, 4 * slot + 2 + dir) < pIntro * pop.openness[r]) {
        next[r] = 1;
        adopted++;
      }
    }
  }
  return adopted;
}

/** Whether any commitment spreads the player's idea, so idea spreading runs even with no holders left. */
export function spreadsIdeas(player: Player): boolean {
  return player.commitments.some((c) => c.kind === 'promoteIdea' || c.kind === 'campaign');
}
