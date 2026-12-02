/** Messages between the UI thread and the simulation worker. */
import type { RawAction } from './sim/actions.ts';
import type { ImpactSummary } from './sim/impact.ts';
import type { PersonDetail, PlaceDetail, PlayerView } from './sim/inspect.ts';
import type { CharacterSpec } from './sim/player.ts';
import type { City } from './sim/population.ts';
import type { Layer, WorldStats } from './sim/view.ts';

export type { ActionAvailability, BusinessView, ContactView, PersonDetail, PlaceDetail, PlayerView } from './sim/inspect.ts';

/** What the selection card shows: a person, or the neighborhood at a point on the map (km). */
export type Selection = { kind: 'person'; person: number } | { kind: 'place'; x: number; y: number };

export type ToWorker =
  | { type: 'init'; people: number; seed: number }
  | { type: 'enter'; spec: CharacterSpec }
  | { type: 'action'; action: RawAction }
  | { type: 'play'; daysPerFrame: number }
  | { type: 'pause' }
  | { type: 'step'; days: number }
  | { type: 'layer'; layer: Layer }
  | { type: 'select'; selection: Selection | null };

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
      selection: PersonDetail | PlaceDetail | null;
      running: boolean;
      msPerDay: number;
    }
  | { type: 'log'; day: number; text: string; ok: boolean }
  | { type: 'error'; message: string };
