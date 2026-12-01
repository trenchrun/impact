/** Messages between the UI thread and the simulation worker. */
import type { ImpactSummary } from './sim/impact.ts';
import type { CharacterSpec, PlayerAction } from './sim/player.ts';
import type { City } from './sim/population.ts';
import type { Layer, WorldStats } from './sim/view.ts';

export type ToWorker =
  | { type: 'init'; people: number; seed: number }
  | { type: 'enter'; spec: CharacterSpec }
  | { type: 'action'; action: PlayerAction }
  | { type: 'play'; daysPerFrame: number }
  | { type: 'pause' }
  | { type: 'step'; days: number }
  | { type: 'layer'; layer: Layer };

export interface BusinessView {
  capacity: number;
  headcount: number;
  vacancies: number;
  revenue: number;
  wages: number;
}

export interface PlayerView {
  name: string;
  age: number;
  occupation: string;
  x: number;
  y: number;
  wealth: number;
  income: number;
  spend: number;
  given: number;
  idea: string | null;
  advocating: boolean;
  /** Friend positions, flattened [x0, y0, x1, y1, ...] in km. */
  friends: number[];
  businesses: BusinessView[];
}

export type FromWorker =
  | { type: 'progress'; stage: string; pct: number }
  | { type: 'ready'; people: number; seed: number; cities: City[]; regionKm: number; viewGrid: number }
  | {
      type: 'frame';
      layer: Layer;
      stats: WorldStats;
      impact: ImpactSummary;
      grid: Float32Array;
      counts: Uint32Array;
      player: PlayerView | null;
      running: boolean;
      msPerDay: number;
    }
  | { type: 'log'; day: number; text: string; ok: boolean }
  | { type: 'error'; message: string };
