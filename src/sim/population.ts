/** The static population (people, places, ties) as one typed array per attribute, shared by the factual and
 * counterfactual worlds. */
import {
  CELL_KM,
  CITY_COUNT,
  ECON_GRID,
  MAX_EXTRA_TIES,
  MIN_TIES,
  REGION_KM,
  RURAL_SHARE,
  TIE_NEARBY,
  TIE_SAME_CELL,
  VIEW_GRID,
} from './config.ts';
import { P, hash, normal, rnd } from './rng.ts';

export interface City {
  name: string;
  x: number;
  y: number;
  /** Spread of the city in km (one standard deviation). */
  radius: number;
  /** Share of the total population living there. */
  share: number;
}

export interface Population {
  n: number;
  seed: number;
  cities: City[];
  x: Float32Array;
  y: Float32Array;
  /** Index into cities, or RURAL. */
  city: Uint8Array;
  /** Age in years on day 0. */
  age: Uint8Array;
  /** Day of year of the birthday, so people don't all age on the same day. */
  birthday: Uint16Array;
  /** 0 none, 1 school, 2 college, 3 graduate. */
  edu: Uint8Array;
  sociability: Float32Array;
  ambition: Float32Array;
  openness: Float32Array;
  generosity: Float32Array;
  /** Economic cell (local economy) the person lives in. */
  cell: Uint16Array;
  /** Cell on the UI map. */
  viewCell: Uint16Array;
  /** People grouped by cell: cellAgents[cellStart[c] .. cellStart[c+1]). */
  cellStart: Uint32Array;
  cellAgents: Uint32Array;
  /** Social ties (directed: the people i listens to), CSR: ties[tieStart[i] .. tieStart[i+1]). */
  tieStart: Uint32Array;
  ties: Uint32Array;
}

export const RURAL = 255;

// Share of the population per 10-year age band (0-9, 10-19, ..., 80-89).
const AGE_BANDS = [0.11, 0.11, 0.13, 0.14, 0.13, 0.13, 0.12, 0.09, 0.04];

export type ProgressFn = (stage: string, pct: number) => void;

export function ageOn(pop: Population, i: number, day: number): number {
  return pop.age[i] + Math.floor((day + pop.birthday[i]) / 365);
}

export function cellOf(x: number, y: number): number {
  const cx = Math.min(ECON_GRID - 1, Math.max(0, Math.floor(x / CELL_KM)));
  const cy = Math.min(ECON_GRID - 1, Math.max(0, Math.floor(y / CELL_KM)));
  return cy * ECON_GRID + cx;
}

export function viewCellOf(x: number, y: number): number {
  const vx = Math.min(VIEW_GRID - 1, Math.max(0, Math.floor((x / REGION_KM) * VIEW_GRID)));
  const vy = Math.min(VIEW_GRID - 1, Math.max(0, Math.floor((y / REGION_KM) * VIEW_GRID)));
  return vy * VIEW_GRID + vx;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampKm(v: number): number {
  return v < 0 ? 0 : v >= REGION_KM ? REGION_KM - 1e-3 : v;
}

// --- Names -----------------------------------------------------------------

const SYLLABLES = ['ka', 'ri', 'mo', 'ven', 'ta', 'lo', 'sar', 'en', 'dor', 'mi', 'va', 'nel', 'os', 'tir', 'bel', 'an', 'qu', 'ith', 'ra', 'del'];
const FIRST = [
  'Ada', 'Ben', 'Cleo', 'Dara', 'Eli', 'Farah', 'Gus', 'Hana', 'Ivo', 'Juno', 'Kai', 'Lena', 'Milo', 'Nia', 'Omar', 'Pia',
  'Quinn', 'Rosa', 'Sami', 'Tara', 'Uma', 'Vik', 'Wren', 'Yara', 'Zane', 'Ines', 'Theo', 'Mara', 'Leo', 'Noor', 'Aria', 'Jonah',
];

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function syllableName(seed: number, entity: number, purpose: number): string {
  const count = 2 + (hash(seed, entity, 0, purpose, 0) % 2);
  let s = '';
  for (let k = 1; k <= count; k++) s += SYLLABLES[hash(seed, entity, 0, purpose, k) % SYLLABLES.length];
  return capitalize(s);
}

/** Deterministic display name for person i. Nobody stores names; they are derived on demand. */
export function nameOf(seed: number, i: number): string {
  return `${FIRST[hash(seed, i, 0, P.NAME, 0) % FIRST.length]} ${syllableName(seed, i, P.NAME + 1)}`;
}

// --- Generation ------------------------------------------------------------

function makeCities(seed: number): City[] {
  const cities: City[] = [];
  let total = 0;
  for (let c = 0; c < CITY_COUNT; c++) {
    const share = 1 / Math.pow(c + 1, 1.1); // Zipf-like city sizes
    total += share;
    // Keep cities apart: take the candidate farthest from existing ones.
    let best = { x: 50, y: 50, d: -1 };
    for (let k = 0; k < 12; k++) {
      const x = 10 + rnd(seed, c, 0, P.CITY_POS, 2 * k) * (REGION_KM - 20);
      const y = 10 + rnd(seed, c, 0, P.CITY_POS, 2 * k + 1) * (REGION_KM - 20);
      let d = Infinity;
      for (const o of cities) d = Math.min(d, Math.hypot(o.x - x, o.y - y));
      if (d > best.d) best = { x, y, d };
    }
    cities.push({ name: syllableName(seed, c, P.CITY_NAME), x: best.x, y: best.y, radius: 0, share });
  }
  for (const city of cities) {
    city.share = (city.share / total) * (1 - RURAL_SHARE);
    city.radius = 1.5 + 9 * Math.sqrt(city.share);
  }
  return cities;
}

export function generatePopulation(n: number, seed: number, onProgress?: ProgressFn): Population {
  const cities = makeCities(seed);
  const cumulative: number[] = [];
  let acc = RURAL_SHARE;
  for (const c of cities) cumulative.push((acc += c.share));

  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const city = new Uint8Array(n);
  const age = new Uint8Array(n);
  const birthday = new Uint16Array(n);
  const edu = new Uint8Array(n);
  const sociability = new Float32Array(n);
  const ambition = new Float32Array(n);
  const openness = new Float32Array(n);
  const generosity = new Float32Array(n);
  const cell = new Uint16Array(n);
  const viewCell = new Uint16Array(n);

  const report = Math.max(1, Math.floor(n / 20));
  for (let i = 0; i < n; i++) {
    const r = rnd(seed, i, 0, P.HOME);
    if (r < RURAL_SHARE) {
      city[i] = RURAL;
      x[i] = rnd(seed, i, 0, P.HOME_POS, 0) * REGION_KM;
      y[i] = rnd(seed, i, 0, P.HOME_POS, 1) * REGION_KM;
    } else {
      let c = 0;
      while (c < cities.length - 1 && r >= cumulative[c]) c++;
      const home = cities[c];
      city[i] = c;
      x[i] = clampKm(home.x + normal(seed, i, 0, P.HOME_POS, 1) * home.radius);
      y[i] = clampKm(home.y + normal(seed, i, 0, P.HOME_POS, 2) * home.radius);
    }

    const ra = rnd(seed, i, 0, P.AGE, 0);
    let band = 0;
    let cum = AGE_BANDS[0];
    while (band < AGE_BANDS.length - 1 && ra >= cum) cum += AGE_BANDS[++band];
    age[i] = band * 10 + Math.floor(rnd(seed, i, 0, P.AGE, 1) * 10);
    birthday[i] = Math.floor(rnd(seed, i, 0, P.BIRTHDAY) * 365);

    if (age[i] >= 18) {
      const urban = city[i] === RURAL ? 0 : cities[city[i]].share * 0.3;
      const re = rnd(seed, i, 0, P.EDU);
      edu[i] = re < 0.12 + urban ? 3 : re < 0.38 + urban ? 2 : re < 0.92 ? 1 : 0;
    }

    sociability[i] = clamp01(0.5 + 0.18 * normal(seed, i, 0, P.TRAITS, 0));
    ambition[i] = clamp01(0.5 + 0.18 * normal(seed, i, 0, P.TRAITS, 1));
    openness[i] = clamp01(0.5 + 0.18 * normal(seed, i, 0, P.TRAITS, 2));
    generosity[i] = clamp01(0.5 + 0.18 * normal(seed, i, 0, P.TRAITS, 3));

    cell[i] = cellOf(x[i], y[i]);
    viewCell[i] = viewCellOf(x[i], y[i]);
    if (onProgress && i % report === 0) onProgress('Placing people', i / n);
  }

  // Group people by cell (counting sort) so we can pick "someone nearby" in O(1).
  const cells = ECON_GRID * ECON_GRID;
  const cellStart = new Uint32Array(cells + 1);
  for (let i = 0; i < n; i++) cellStart[cell[i] + 1]++;
  for (let c = 0; c < cells; c++) cellStart[c + 1] += cellStart[c];
  const cursor = cellStart.slice(0, cells);
  const cellAgents = new Uint32Array(n);
  for (let i = 0; i < n; i++) cellAgents[cursor[cell[i]]++] = i;

  const pop: Population = {
    n, seed, cities, x, y, city, age, birthday, edu, sociability, ambition, openness, generosity,
    cell, viewCell, cellStart, cellAgents, tieStart: new Uint32Array(n + 1), ties: new Uint32Array(0),
  };
  buildTies(pop, onProgress);
  return pop;
}

/** Pick a uniformly random resident of a cell, or -1 if it is empty. */
export function pickInCell(pop: Population, c: number, r: number): number {
  const s = pop.cellStart[c];
  const count = pop.cellStart[c + 1] - s;
  return count === 0 ? -1 : pop.cellAgents[s + Math.floor(r * count)];
}

/** Picks a contact for someone living in cell `home`: mostly neighbors, some a few km away, a few anywhere. */
export function pickContact(pop: Population, entity: number, home: number, purpose: number, k: number): number {
  const { seed, n } = pop;
  const kind = rnd(seed, entity, 0, purpose, 2 * k);
  const r = rnd(seed, entity, 0, purpose, 2 * k + 1);
  let t = -1;
  if (kind < TIE_SAME_CELL) {
    t = pickInCell(pop, home, r);
  } else if (kind < TIE_SAME_CELL + TIE_NEARBY) {
    const hx = home % ECON_GRID;
    const hy = Math.floor(home / ECON_GRID);
    const offsetPurpose = purpose + 1000; // separate key space from kind/r above
    const cx = Math.min(ECON_GRID - 1, Math.max(0, hx + Math.round(1.5 * normal(seed, entity, 0, offsetPurpose, 2 * k))));
    const cy = Math.min(ECON_GRID - 1, Math.max(0, hy + Math.round(1.5 * normal(seed, entity, 0, offsetPurpose, 2 * k + 1))));
    t = pickInCell(pop, cy * ECON_GRID + cx, r);
  }
  if (t < 0) t = Math.floor(r * n);
  if (t === entity) t = (t + 1) % n;
  return t;
}

function buildTies(pop: Population, onProgress?: ProgressFn): void {
  const { n, sociability, tieStart, cell } = pop;
  for (let i = 0; i < n; i++) {
    tieStart[i + 1] = tieStart[i] + MIN_TIES + Math.round(sociability[i] * MAX_EXTRA_TIES);
  }
  const ties = new Uint32Array(tieStart[n]);
  const report = Math.max(1, Math.floor(n / 20));
  for (let i = 0; i < n; i++) {
    const s = tieStart[i];
    const deg = tieStart[i + 1] - s;
    for (let k = 0; k < deg; k++) ties[s + k] = pickContact(pop, i, cell[i], P.TIE_PICK, k);
    if (onProgress && i % report === 0) onProgress('Connecting people', i / n);
  }
  pop.ties = ties;
}
