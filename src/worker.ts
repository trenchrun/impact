/** Runs both worlds and the clock off the UI thread, and sends the UI aggregated frames. */
import type { FromWorker, PlayerView, ToWorker } from './protocol.ts';
import { REGION_KM, VIEW_GRID } from './sim/config.ts';
import { OCCUPATIONS, applyAction, enterWorld } from './sim/player.ts';
import { generatePopulation } from './sim/population.ts';
import { buildView, type Layer } from './sim/view.ts';
import { World } from './sim/world.ts';

let world: World | null = null;
let without: World | null = null;
let layer: Layer = 'population';
let running = false;
let daysPerFrame = 1;
let msPerDay = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const FRAME_BUDGET_MS = 400;

function post(msg: FromWorker, transfer: Transferable[] = []): void {
  self.postMessage(msg, { transfer });
}

function playerView(): PlayerView | null {
  const p = world?.player;
  if (!world || !p) return null;
  const F = world.s.firms;
  const friends: number[] = [];
  for (const t of p.ties) friends.push(world.pop.x[t], world.pop.y[t]);
  return {
    name: p.spec.name,
    age: p.spec.age + Math.floor(world.s.day / 365),
    occupation: OCCUPATIONS[p.spec.occupation].label,
    x: p.x,
    y: p.y,
    wealth: p.wealth,
    income: p.income,
    spend: p.spend,
    given: p.given,
    idea: p.idea,
    advocating: p.advocating,
    friends,
    businesses: p.firms.map((f) => ({
      capacity: F.capacity[f],
      headcount: F.headcount[f],
      vacancies: F.vacancies[f],
      revenue: F.revenue[f],
      wages: F.bill[f],
    })),
  };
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
      player: playerView(),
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
      const result = applyAction(world, msg.action);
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
