/** Aggregates a world into a fixed-size map grid and headline stats; the grid's size doesn't depend on the population. */
import { RETIRE_AGE, VIEW_GRID, WORK_AGE } from './config.ts';
import { measureImpact, emptyImpact, type ImpactSummary } from './impact.ts';
import { ageOn } from './population.ts';
import type { World } from './world.ts';

export const LAYERS = ['population', 'wealth', 'unemployment', 'wellbeing', 'idea', 'impact'] as const;
export type Layer = (typeof LAYERS)[number];

export interface WorldStats {
  day: number;
  population: number;
  workingAge: number;
  employed: number;
  meanWealth: number;
  meanWellbeing: number;
  ideaHolders: number;
}

export interface ViewFrame {
  stats: WorldStats;
  impact: ImpactSummary;
  /** VIEW_GRID x VIEW_GRID values for the layer; NaN where nobody lives. */
  grid: Float32Array;
  /** People per map cell (for tooltips). */
  counts: Uint32Array;
}

export function buildView(world: World, counterfactual: World | null, layer: Layer): ViewFrame {
  const { pop, s } = world;
  const { n, viewCell } = pop;
  const cells = VIEW_GRID * VIEW_GRID;
  const sum = new Float32Array(cells);
  const counts = new Uint32Array(cells);
  const denom = new Uint32Array(cells);

  let adults = 0;
  let workingAge = 0;
  let employed = 0;
  let wealthSum = 0;
  let wellSum = 0;
  for (let i = 0; i < n; i++) {
    const v = viewCell[i];
    const age = ageOn(pop, i, s.day);
    const isWorkingAge = age >= WORK_AGE && age < RETIRE_AGE;
    const isEmployed = s.employer[i] >= 0;
    counts[v]++;
    if (isWorkingAge) workingAge++;
    if (isEmployed) employed++;
    if (age >= WORK_AGE) {
      adults++;
      wealthSum += s.wealth[i];
    }
    wellSum += s.wellbeing[i];
    switch (layer) {
      case 'wealth':
        if (age >= WORK_AGE) {
          sum[v] += s.wealth[i];
          denom[v]++;
        }
        break;
      case 'unemployment':
        if (isWorkingAge) {
          if (!isEmployed) sum[v]++;
          denom[v]++;
        }
        break;
      case 'wellbeing':
        sum[v] += s.wellbeing[i];
        denom[v]++;
        break;
      case 'idea':
        sum[v] += s.idea[i];
        denom[v]++;
        break;
      default:
        break;
    }
  }

  const impact = counterfactual
    ? measureImpact(world, counterfactual, layer === 'impact' ? sum : undefined)
    : emptyImpact();

  const grid = new Float32Array(cells);
  for (let v = 0; v < cells; v++) {
    if (counts[v] === 0) {
      grid[v] = NaN;
      continue;
    }
    switch (layer) {
      case 'population':
        grid[v] = counts[v];
        break;
      case 'impact':
        grid[v] = sum[v];
        break;
      default:
        grid[v] = denom[v] > 0 ? sum[v] / denom[v] : NaN;
    }
  }

  return {
    stats: {
      day: s.day,
      population: n,
      workingAge,
      employed,
      meanWealth: adults > 0 ? wealthSum / adults : 0,
      meanWellbeing: wellSum / n,
      ideaHolders: s.ideaCount,
    },
    impact,
    grid,
    counts,
  };
}
