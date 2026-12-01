/** The dynamic world (jobs, money, wellbeing, ideas) and its daily tick. People read only their ties and
 * their cell, and what they read from each other is double-buffered. */
import {
  BASE_WAGE,
  BENEFIT_RATE,
  COLD_SEARCH_P,
  ECON_GRID,
  FIRM_HEADROOM,
  FRIEND_BONUS,
  ADVOCACY_P,
  IDEA_BASE_P,
  IDEA_FORGET,
  IDEA_SAMPLES,
  JOB_SEARCH_TIES,
  LABOR_SHARE,
  LAYOFF_RATE,
  MAX_PLAYER_FIRMS,
  PENSION_RATE,
  RETIRE_AGE,
  REV_SMOOTHING,
  SAVINGS_TARGET_DAYS,
  SPEND_ADJUST,
  SUPPORT_TIES,
  WELLBEING_RATE,
  WORK_AGE,
} from './config.ts';
import type { CharacterSpec } from './player.ts';
import { ageOn, type Population, type ProgressFn } from './population.ts';
import { P, normal, rnd } from './rng.ts';

export interface Firms {
  count: number;
  cell: Uint16Array;
  capacity: Uint16Array;
  headcount: Int32Array;
  vacancies: Int32Array;
  /** Base daily wage; each worker earns wage * wageMultiplier(education). */
  wage: Float32Array;
  /** Expected daily cost of one more worker. */
  unitCost: Float32Array;
  /** Share of local demand this firm captures, relative to the others in its cell. */
  weight: Float32Array;
  /** Net demand from outside the region per day (exports minus imports). */
  ext: Float32Array;
  revEma: Float64Array;
  revenue: Float64Array;
  /** Wages paid today. */
  bill: Float64Array;
  /** Share of the workforce the firm wants to shed (0 = none). */
  firePressure: Float32Array;
  playerOwned: Uint8Array;
}

export interface Player {
  spec: CharacterSpec;
  x: number;
  y: number;
  cell: number;
  /** The people you know (indices into the population). */
  ties: number[];
  wealth: number;
  /** Daily income from your occupation. */
  income: number;
  /** What you spent yesterday, into your local economy. */
  spend: number;
  firms: number[];
  idea: string | null;
  advocating: boolean;
  given: number;
}

export interface WorldState {
  day: number;
  /** Firm index, or -1 if not employed. */
  employer: Int32Array;
  wealth: Float64Array;
  income: Float32Array;
  wellbeing: Float32Array;
  wellbeingNext: Float32Array;
  idea: Uint8Array;
  ideaNext: Uint8Array;
  ideaCount: number;
  ideaStrength: number;
  /** 1 if this person is a friend of the player (only ever set in the factual world). */
  friend: Uint8Array;
  cellWage: Float32Array;
  cellWeight: Float64Array;
  cellDemand: Float64Array;
  cellFirms: number[][];
  firms: Firms;
}

export function wageMultiplier(edu: number): number {
  return 0.8 + 0.15 * edu;
}

function allocFirms(capacity: number): Firms {
  return {
    count: 0,
    cell: new Uint16Array(capacity),
    capacity: new Uint16Array(capacity),
    headcount: new Int32Array(capacity),
    vacancies: new Int32Array(capacity),
    wage: new Float32Array(capacity),
    unitCost: new Float32Array(capacity),
    weight: new Float32Array(capacity),
    ext: new Float32Array(capacity),
    revEma: new Float64Array(capacity),
    revenue: new Float64Array(capacity),
    bill: new Float64Array(capacity),
    firePressure: new Float32Array(capacity),
    playerOwned: new Uint8Array(capacity),
  };
}

function cloneFirms(F: Firms): Firms {
  return {
    count: F.count,
    cell: F.cell.slice(),
    capacity: F.capacity.slice(),
    headcount: F.headcount.slice(),
    vacancies: F.vacancies.slice(),
    wage: F.wage.slice(),
    unitCost: F.unitCost.slice(),
    weight: F.weight.slice(),
    ext: F.ext.slice(),
    revEma: F.revEma.slice(),
    revenue: F.revenue.slice(),
    bill: F.bill.slice(),
    firePressure: F.firePressure.slice(),
    playerOwned: F.playerOwned.slice(),
  };
}

function cloneState(s: WorldState): WorldState {
  return {
    day: s.day,
    employer: s.employer.slice(),
    wealth: s.wealth.slice(),
    income: s.income.slice(),
    wellbeing: s.wellbeing.slice(),
    wellbeingNext: s.wellbeingNext.slice(),
    idea: s.idea.slice(),
    ideaNext: s.ideaNext.slice(),
    ideaCount: s.ideaCount,
    ideaStrength: s.ideaStrength,
    friend: s.friend.slice(),
    cellWage: s.cellWage.slice(),
    cellWeight: s.cellWeight.slice(),
    cellDemand: s.cellDemand.slice(),
    cellFirms: s.cellFirms.map((list) => list.slice()),
    firms: cloneFirms(s.firms),
  };
}

function wellbeingTarget(pop: Population, s: WorldState, i: number, age: number, support: number): number {
  const security = s.employer[i] >= 0 ? 1 : age < WORK_AGE || age >= RETIRE_AGE ? 0.8 : 0.2;
  const w = s.wealth[i];
  const wealthScore = age < WORK_AGE ? 0.6 : Math.min(1, Math.log10(1 + (w > 0 ? w : 0)) / 6);
  const t = 0.35 * security + 0.25 * wealthScore + 0.3 * support + 0.1 * pop.sociability[i] + (s.friend[i] ? FRIEND_BONUS : 0);
  return t > 1 ? 1 : t;
}

function supportOf(pop: Population, wellbeing: Float32Array, i: number): number {
  const start = pop.tieStart[i];
  const end = Math.min(pop.tieStart[i + 1], start + SUPPORT_TIES);
  if (end === start) return 0.5;
  let sum = 0;
  for (let j = start; j < end; j++) sum += wellbeing[pop.ties[j]];
  return sum / (end - start);
}

function dailySpend(income: number, wealth: number): number {
  const spend = income + SPEND_ADJUST * (wealth - SAVINGS_TARGET_DAYS * income);
  const cap = wealth + income > 0 ? wealth + income : 0; // nobody spends money they don't have
  return spend < 0 ? 0 : spend > cap ? cap : spend;
}

/** Builds day 0 as an exact equilibrium: firms sized to their cells, people in jobs, outside demand calibrated. */
function initState(pop: Population, onProgress?: ProgressFn): WorldState {
  const { n, seed } = pop;
  const cells = ECON_GRID * ECON_GRID;

  const residents = new Uint32Array(cells);
  let maxResidents = 1;
  for (let c = 0; c < cells; c++) {
    residents[c] = pop.cellStart[c + 1] - pop.cellStart[c];
    if (residents[c] > maxResidents) maxResidents = residents[c];
  }
  const cellWage = new Float32Array(cells);
  for (let c = 0; c < cells; c++) cellWage[c] = BASE_WAGE * (0.85 + 0.35 * Math.sqrt(residents[c] / maxResidents));

  // 1. Firms: enough starting positions for ~97% of each cell's working-age residents.
  const sizes: number[] = [];
  const firmCell: number[] = [];
  const firmWage: number[] = [];
  const cellFirmStart = new Uint32Array(cells + 1);
  for (let c = 0; c < cells; c++) {
    cellFirmStart[c] = sizes.length;
    let workers = 0;
    for (let j = pop.cellStart[c]; j < pop.cellStart[c + 1]; j++) {
      const age = ageOn(pop, pop.cellAgents[j], 0);
      if (age >= WORK_AGE && age < RETIRE_AGE) workers++;
    }
    let slots = 0;
    while (slots < workers * 0.97) {
      const f = sizes.length;
      const u = rnd(seed, f, 0, P.FIRM_SIZE) || 1e-9;
      const size = Math.min(400, Math.floor(2 / Math.pow(u, 0.9)));
      sizes.push(size);
      firmCell.push(c);
      firmWage.push(cellWage[c] * Math.exp(0.15 * normal(seed, f, 0, P.FIRM_WAGE)));
      slots += size;
    }
  }
  cellFirmStart[cells] = sizes.length;

  const F = allocFirms(sizes.length + MAX_PLAYER_FIRMS);
  F.count = sizes.length;
  const cellFirms: number[][] = [];
  const cellWeight = new Float64Array(cells);
  for (let c = 0; c < cells; c++) cellFirms.push([]);
  for (let f = 0; f < F.count; f++) {
    F.cell[f] = firmCell[f];
    F.capacity[f] = Math.ceil(sizes[f] * FIRM_HEADROOM);
    F.wage[f] = firmWage[f];
    F.weight[f] = sizes[f];
    cellFirms[firmCell[f]].push(f);
    cellWeight[firmCell[f]] += sizes[f];
  }
  onProgress?.('Opening businesses', 0.5);

  // 2. Jobs: fill each neighborhood's firms in turn with its residents.
  const employer = new Int32Array(n).fill(-1);
  for (let c = 0; c < cells; c++) {
    let cursor = cellFirmStart[c];
    const end = cellFirmStart[c + 1];
    for (let j = pop.cellStart[c]; j < pop.cellStart[c + 1] && cursor < end; j++) {
      const i = pop.cellAgents[j];
      const age = ageOn(pop, i, 0);
      if (age < WORK_AGE || age >= RETIRE_AGE || rnd(seed, i, 0, P.EMPLOYED) >= 0.95) continue;
      employer[i] = cursor;
      if (++F.headcount[cursor] >= sizes[cursor]) cursor++;
    }
  }

  // 3. Income and savings.
  const income = new Float32Array(n);
  const wealth = new Float64Array(n);
  const cellDemand = new Float64Array(cells);
  for (let i = 0; i < n; i++) {
    const age = ageOn(pop, i, 0);
    const f = employer[i];
    let inc = 0;
    if (f >= 0) {
      inc = F.wage[f] * wageMultiplier(pop.edu[i]);
      F.bill[f] += inc;
    } else if (age >= RETIRE_AGE) inc = cellWage[pop.cell[i]] * PENSION_RATE;
    else if (age >= WORK_AGE) inc = cellWage[pop.cell[i]] * BENEFIT_RATE;
    income[i] = inc;
    if (age < WORK_AGE) continue;
    const sigma = 0.9;
    wealth[i] = SAVINGS_TARGET_DAYS * inc * Math.exp(sigma * normal(seed, i, 0, P.WEALTH) - (sigma * sigma) / 2);
    cellDemand[pop.cell[i]] += dailySpend(inc, wealth[i]);
  }

  // 4. Calibrate: revenue today exactly covers each firm's wage bill.
  for (let f = 0; f < F.count; f++) {
    const c = F.cell[f];
    const required = F.bill[f] / LABOR_SHARE;
    const localShare = cellWeight[c] > 0 ? (cellDemand[c] * F.weight[f]) / cellWeight[c] : 0;
    F.ext[f] = required - localShare;
    F.revEma[f] = required;
    F.revenue[f] = required;
    F.unitCost[f] = F.headcount[f] > 0 ? F.bill[f] / F.headcount[f] : F.wage[f];
  }
  onProgress?.('Opening businesses', 1);

  const state: WorldState = {
    day: 0,
    employer,
    wealth,
    income,
    wellbeing: new Float32Array(n),
    wellbeingNext: new Float32Array(n),
    idea: new Uint8Array(n),
    ideaNext: new Uint8Array(n),
    ideaCount: 0,
    ideaStrength: 0,
    friend: new Uint8Array(n),
    cellWage,
    cellWeight,
    cellDemand,
    cellFirms,
    firms: F,
  };

  // 5. Settle wellbeing close to its fixed point so day 1 doesn't start with a lurch.
  state.wellbeing.fill(0.55);
  for (let iter = 0; iter < 4; iter++) {
    for (let i = 0; i < n; i++) {
      state.wellbeingNext[i] = wellbeingTarget(pop, state, i, ageOn(pop, i, 0), supportOf(pop, state.wellbeing, i));
    }
    state.wellbeing.set(state.wellbeingNext);
  }
  return state;
}

export class World {
  readonly pop: Population;
  readonly s: WorldState;
  player: Player | null = null;
  // Scratch space for the per-tick job boards (not part of the state).
  private readonly openStart: Uint32Array;
  private readonly openFirms: Int32Array;

  constructor(pop: Population, state: WorldState) {
    this.pop = pop;
    this.s = state;
    this.openStart = new Uint32Array(state.cellFirms.length + 1);
    this.openFirms = new Int32Array(state.firms.cell.length);
  }

  static create(pop: Population, onProgress?: ProgressFn): World {
    return new World(pop, initState(pop, onProgress));
  }

  /** An identical copy of this world's state, without the player. */
  clone(): World {
    return new World(this.pop, cloneState(this.s));
  }

  tick(): void {
    const { pop, s, player } = this;
    const { n, seed, tieStart, ties } = pop;
    const F = s.firms;
    const day = s.day + 1;

    // 1. Income and spending. Spending becomes demand in your neighborhood.
    s.cellDemand.fill(0);
    F.bill.fill(0, 0, F.count);
    for (let i = 0; i < n; i++) {
      const age = ageOn(pop, i, day);
      const f = s.employer[i];
      const c = pop.cell[i];
      let inc = 0;
      if (f >= 0) {
        inc = F.wage[f] * wageMultiplier(pop.edu[i]);
        F.bill[f] += inc;
      } else if (age >= RETIRE_AGE) inc = s.cellWage[c] * PENSION_RATE;
      else if (age >= WORK_AGE) inc = s.cellWage[c] * BENEFIT_RATE;
      s.income[i] = inc;
      if (age < WORK_AGE) continue;
      const spend = dailySpend(inc, s.wealth[i]);
      s.wealth[i] += inc - spend;
      s.cellDemand[c] += spend;
    }
    if (player) {
      player.spend = dailySpend(player.income, player.wealth);
      player.wealth += player.income - player.spend;
      s.cellDemand[player.cell] += player.spend;
    }

    // 2. Firms see their revenue and decide whether to hire or shed workers.
    for (let f = 0; f < F.count; f++) {
      const c = F.cell[f];
      let rev = (s.cellWeight[c] > 0 ? (s.cellDemand[c] * F.weight[f]) / s.cellWeight[c] : 0) + F.ext[f];
      if (rev < 0) rev = 0;
      F.revenue[f] = rev;
      F.revEma[f] += REV_SMOOTHING * (rev - F.revEma[f]);
      const affordable = (F.revEma[f] * LABOR_SHARE) / F.unitCost[f];
      const hc = F.headcount[f];
      const room = Math.min(F.capacity[f], Math.floor(affordable + 1e-6)) - hc;
      F.vacancies[f] = room > 0 ? room : 0;
      // Hysteresis: only shed workers when more than one worker's worth over budget.
      F.firePressure[f] = hc > affordable + 1 ? (hc - Math.ceil(affordable)) / hc : 0;
      if (player && F.playerOwned[f]) player.wealth += rev - F.bill[f];
    }

    // Local job boards: firms with openings, grouped by cell.
    const cells = s.cellFirms.length;
    const openStart = this.openStart;
    openStart.fill(0);
    for (let f = 0; f < F.count; f++) if (F.vacancies[f] > 0) openStart[F.cell[f] + 1]++;
    for (let c = 0; c < cells; c++) openStart[c + 1] += openStart[c];
    const openCursor = openStart.slice(0, cells);
    for (let f = 0; f < F.count; f++) if (F.vacancies[f] > 0) this.openFirms[openCursor[F.cell[f]]++] = f;

    // 3. Labor market: retirements, layoffs, and job search through people you know.
    for (let i = 0; i < n; i++) {
      const age = ageOn(pop, i, day);
      const f = s.employer[i];
      if (f >= 0) {
        if (age >= RETIRE_AGE || (F.firePressure[f] > 0 && rnd(seed, i, day, P.LAYOFF) < LAYOFF_RATE * F.firePressure[f])) {
          s.employer[i] = -1;
          F.headcount[f]--;
        }
        continue;
      }
      if (age < WORK_AGE || age >= RETIRE_AGE) continue;

      let hired = -1;
      if (player && s.friend[i]) {
        for (const pf of player.firms) {
          if (F.vacancies[pf] > 0) {
            hired = pf;
            break;
          }
        }
      }
      const ts = tieStart[i];
      const deg = tieStart[i + 1] - ts;
      for (let k = 0; hired < 0 && k < JOB_SEARCH_TIES && deg > 0; k++) {
        const tf = s.employer[ties[ts + Math.floor(rnd(seed, i, day, P.JOB_TIE, k) * deg)]];
        if (tf >= 0 && F.vacancies[tf] > 0) hired = tf;
      }
      if (hired < 0 && rnd(seed, i, day, P.JOB_COLD, 0) < COLD_SEARCH_P) {
        const c = pop.cell[i];
        const open = openStart[c + 1] - openStart[c];
        if (open > 0) {
          const cf = this.openFirms[openStart[c] + Math.floor(rnd(seed, i, day, P.JOB_COLD, 1) * open)];
          if (F.vacancies[cf] > 0) hired = cf;
        }
      }
      if (hired >= 0) {
        s.employer[i] = hired;
        F.vacancies[hired]--;
        F.headcount[hired]++;
      }
    }

    // 4. Wellbeing drifts toward a target set by security, savings and your friends' mood.
    const wb = s.wellbeing;
    const wbNext = s.wellbeingNext;
    for (let i = 0; i < n; i++) {
      const target = wellbeingTarget(pop, s, i, ageOn(pop, i, day), supportOf(pop, wb, i));
      wbNext[i] = wb[i] + WELLBEING_RATE * (target - wb[i]);
    }
    s.wellbeing = wbNext;
    s.wellbeingNext = wb;

    // 5. Ideas spread contact to contact and fade unless reinforced.
    if (s.ideaCount > 0 || (player && player.advocating)) this.spreadIdeas(day);

    s.day = day;
  }

  private spreadIdeas(day: number): void {
    const { pop, s, player } = this;
    const { n, seed, tieStart, ties, openness } = pop;
    const idea = s.idea;
    const next = s.ideaNext;
    const pAdopt = IDEA_BASE_P * s.ideaStrength;
    let count = 0;
    for (let i = 0; i < n; i++) {
      if (idea[i]) {
        next[i] = rnd(seed, i, day, P.IDEA_FORGET) < IDEA_FORGET ? 0 : 1;
      } else {
        next[i] = 0;
        const ts = tieStart[i];
        const deg = tieStart[i + 1] - ts;
        for (let k = 0; k < IDEA_SAMPLES && deg > 0; k++) {
          const t = ties[ts + Math.floor(rnd(seed, i, day, P.IDEA_ADOPT, 2 * k) * deg)];
          if (idea[t] && rnd(seed, i, day, P.IDEA_ADOPT, 2 * k + 1) < pAdopt * openness[i]) {
            next[i] = 1;
            break;
          }
        }
      }
      count += next[i];
    }
    if (player && player.advocating) {
      for (const t of player.ties) {
        if (!next[t] && rnd(seed, t, day, P.ADVOCACY) < ADVOCACY_P * s.ideaStrength * openness[t]) {
          next[t] = 1;
          count++;
        }
      }
    }
    s.idea = next;
    s.ideaNext = idea;
    s.ideaCount = count;
  }
}
