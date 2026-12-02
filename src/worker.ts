/** Runs both worlds and the clock off the UI thread, and sends the UI aggregated frames. */
import type { FromWorker, Selection, ToWorker } from './protocol.ts';
import { REGION_KM, VIEW_GRID } from './sim/config.ts';
import { performAction } from './sim/actions.ts';
import { describePerson, describePlace, describePlayer, type PersonDetail, type PlaceDetail } from './sim/inspect.ts';
import { enterWorld } from './sim/player.ts';
import { generatePopulation } from './sim/population.ts';
import { buildView, type Layer } from './sim/view.ts';
import { World } from './sim/world.ts';

let world: World | null = null;
let without: World | null = null;
let layer: Layer = 'population';
let selection: Selection | null = null;
let running = false;
let daysPerFrame = 1;
let msPerDay = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const FRAME_BUDGET_MS = 400;

function post(msg: FromWorker, transfer: Transferable[] = []): void {
  self.postMessage(msg, { transfer });
}

function selectionDetail(w: World, sel: Selection | null): PersonDetail | PlaceDetail | null {
  if (!sel || !w.player) return null;
  return sel.kind === 'person' ? describePerson(w, without, sel.person) : describePlace(w, without, sel);
}

function sendFrame(): void {
  if (!world) return;
  const view = buildView(world, without, layer);
  post(
    {
      type: 'frame',
      layer,
      stats: view.stats,
      impact: view.impact,
      grid: view.grid,
      counts: view.counts,
      player: describePlayer(world),
      selection: selectionDetail(world, selection),
      running,
      msPerDay,
    },
    [view.grid.buffer, view.counts.buffer],
  );
}

function advanceOneDay(): void {
  if (!world) return;
  const t0 = performance.now();
  world.tick();
  without?.tick();
  const elapsed = performance.now() - t0;
  msPerDay = msPerDay === 0 ? elapsed : msPerDay * 0.8 + elapsed * 0.2;
  const player = world.player;
  if (!player) return;
  for (const e of player.events) post({ type: 'log', day: e.day, text: e.text, ok: e.ok });
  player.events.length = 0;
}

function loop(): void {
  timer = undefined;
  if (!running || !world) return;
  const start = performance.now();
  for (let d = 0; d < daysPerFrame && performance.now() - start < FRAME_BUDGET_MS; d++) advanceOneDay();
  sendFrame();
  timer = setTimeout(loop, Math.max(0, 60 - (performance.now() - start)));
}

function stop(): void {
  running = false;
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}

function handle(msg: ToWorker): void {
  switch (msg.type) {
    case 'init': {
      stop();
      world = null;
      without = null;
      selection = null;
      msPerDay = 0;
      const pop = generatePopulation(msg.people, msg.seed, (stage, pct) => post({ type: 'progress', stage, pct }));
      post({ type: 'progress', stage: 'Opening businesses', pct: 0 });
      world = World.create(pop, (stage, pct) => post({ type: 'progress', stage, pct }));
      post({ type: 'ready', people: pop.n, seed: pop.seed, cities: pop.cities, regionKm: REGION_KM, viewGrid: VIEW_GRID });
      sendFrame();
      break;
    }
    case 'enter': {
      if (!world || world.player) return;
      // The world without you is an exact copy taken the moment you arrive.
      without = world.clone();
      const player = enterWorld(world, msg.spec);
      post({ type: 'log', day: world.s.day, ok: true, text: `${msg.spec.name} arrived. You know ${player.ties.length} people.` });
      sendFrame();
      break;
    }
    case 'action': {
      if (!world) return;
      const result = performAction(world, msg.action);
      post({ type: 'log', day: world.s.day, ok: result.ok, text: result.message });
      sendFrame();
      break;
    }
    case 'play':
      daysPerFrame = msg.daysPerFrame;
      if (!running && world?.player) {
        running = true;
        loop();
      }
      break;
    case 'pause':
      stop();
      sendFrame();
      break;
    case 'step':
      if (!world?.player) return;
      for (let d = 0; d < msg.days; d++) advanceOneDay();
      sendFrame();
      break;
    case 'layer':
      layer = msg.layer;
      sendFrame();
      break;
    case 'select':
      if (!world?.player) return;
      // Build the detail first, so an invalid selection is reported and never kept.
      selectionDetail(world, msg.selection);
      selection = msg.selection;
      sendFrame();
      break;
  }
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  try {
    handle(event.data);
  } catch (err) {
    stop();
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
