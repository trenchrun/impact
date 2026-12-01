import './style.css';
import type { FromWorker, PlayerView, ToWorker } from '../protocol.ts';
import type { ImpactSummary } from '../sim/impact.ts';
import { OCCUPATIONS, type CharacterSpec, type Occupation, type PlayerAction, type Traits } from '../sim/player.ts';
import type { City } from '../sim/population.ts';
import { LAYERS, type Layer, type WorldStats } from '../sim/view.ts';
import { currentMode, legendGradient } from './colors.ts';
import { $, fmtInt, fmtMoney, fmtPct } from './format.ts';
import { LAYER_INFO, MapView, formatShort } from './map.ts';

const worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
const send = (msg: ToWorker) => worker.postMessage(msg);

const params = new URLSearchParams(location.search);
const startPeople = Number(params.get('people')) || 1_000_000;
const startSeed = Number(params.get('seed')) || 1;

type Phase = 'loading' | 'create' | 'playing';
let phase: Phase = 'loading';
let layer: Layer = 'population';
let running = false;
let home: { x: number; y: number } | null = null;
let cities: City[] = [];

const map = new MapView($<HTMLCanvasElement>('canvas'));
const tooltip = $('tooltip');

// --- Character form ---------------------------------------------------------

const TRAITS: { key: keyof Traits; label: string; hint: string }[] = [
  { key: 'sociability', label: 'Sociable', hint: 'How many people you know' },
  { key: 'ambition', label: 'Ambitious', hint: 'How big your businesses grow' },
  { key: 'generosity', label: 'Generous', hint: 'How well you pay people' },
  { key: 'charisma', label: 'Persuasive', hint: 'How far your ideas travel' },
];

for (const t of TRAITS) {
  const row = document.createElement('label');
  row.className = 'slider';
  row.innerHTML = `<span>${t.label}<small>${t.hint}</small></span><input type="range" min="0" max="100" value="50" id="t-${t.key}" aria-label="${t.label}" />`;
  $('f-traits').append(row);
}

for (const [key, o] of Object.entries(OCCUPATIONS)) {
  const opt = new Option(o.label, key, key === 'employee', key === 'employee');
  $<HTMLSelectElement>('f-occupation').add(opt);
}

$<HTMLSelectElement>('w-people').value = String(startPeople);
$<HTMLInputElement>('w-seed').value = String(startSeed);

function placeName(x: number, y: number): string {
  let best: City | null = null;
  let bestDist = Infinity;
  for (const c of cities) {
    const d = Math.hypot(c.x - x, c.y - y) / c.radius;
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  if (!best) return 'the countryside';
  return bestDist < 2 ? best.name : `the countryside near ${best.name}`;
}

function readSpec(): CharacterSpec {
  const traits = Object.fromEntries(
    TRAITS.map((t) => [t.key, Number($<HTMLInputElement>(`t-${t.key}`).value) / 100]),
  ) as unknown as Traits;
  const age = Math.min(90, Math.max(16, Number($<HTMLInputElement>('f-age').value) || 30));
  return {
    name: $<HTMLInputElement>('f-name').value.trim() || 'You',
    age,
    description: $<HTMLTextAreaElement>('f-description').value.trim(),
    occupation: $<HTMLSelectElement>('f-occupation').value as Occupation,
    traits,
    wealth: Number($<HTMLSelectElement>('f-wealth').value),
    home: home ?? { x: 50, y: 50 },
  };
}

// --- Layers & legend --------------------------------------------------------

const layerButtons = new Map<Layer, HTMLButtonElement>();
for (const l of LAYERS) {
  const b = document.createElement('button');
  b.textContent = LAYER_INFO[l].label;
  b.setAttribute('aria-pressed', String(l === layer));
  b.addEventListener('click', () => setLayer(l));
  layerButtons.set(l, b);
  $('layers').append(b);
}

function setLayer(l: Layer): void {
  layer = l;
  tooltip.hidden = true;
  for (const [key, b] of layerButtons) b.setAttribute('aria-pressed', String(key === l));
  send({ type: 'layer', layer: l });
}

function updateLayerAvailability(): void {
  for (const l of ['idea', 'impact'] as const) layerButtons.get(l)!.disabled = phase !== 'playing';
}

function updateLegend(l: Layer): void {
  const d = map.domain;
  if (!d) return;
  $('legend-bar').style.background = legendGradient(currentMode(), d.kind);
  $('legend-min').textContent = formatShort(l, d.min);
  $('legend-max').textContent = formatShort(l, d.max);
  $('legend-desc').textContent = LAYER_INFO[l].description;
}

// --- Map interaction --------------------------------------------------------

const canvas = $<HTMLCanvasElement>('canvas');

canvas.addEventListener('mousemove', (e) => {
  const km = map.toKm(e.clientX, e.clientY);
  const info = km && map.describe(km);
  if (!km || !info) {
    tooltip.hidden = true;
    return;
  }
  const where = placeName(km.x, km.y);
  const people = info.people && layer !== 'population' ? `<br><span class="muted">${fmtInt(info.people)} people here</span>` : '';
  tooltip.innerHTML = `<strong>${where}</strong><br>${info.value}${people}`;
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left;
  const y = e.clientY - r.top;
  tooltip.hidden = false;
  tooltip.style.left = `${Math.min(x + 14, r.width - tooltip.offsetWidth - 8)}px`;
  tooltip.style.top = `${Math.min(y + 14, r.height - tooltip.offsetHeight - 8)}px`;
});
canvas.addEventListener('mouseleave', () => (tooltip.hidden = true));

canvas.addEventListener('click', (e) => {
  if (phase !== 'create') return;
  const km = map.toKm(e.clientX, e.clientY);
  if (!km) return;
  home = km;
  map.home = km;
  map.render();
  const box = $('f-home');
  box.classList.add('chosen');
  box.innerHTML = `Home: <strong>${placeName(km.x, km.y)}</strong>. Click elsewhere to move.`;
  $<HTMLButtonElement>('enter').disabled = false;
  $('hint').hidden = true;
});

// --- Controls ---------------------------------------------------------------

const playButton = $<HTMLButtonElement>('play');
const speed = $<HTMLSelectElement>('speed');

function setRunning(next: boolean): void {
  running = next;
  playButton.textContent = running ? 'Pause' : 'Play';
  send(running ? { type: 'play', daysPerFrame: Number(speed.value) } : { type: 'pause' });
}

playButton.addEventListener('click', () => setRunning(!running));
speed.addEventListener('change', () => running && send({ type: 'play', daysPerFrame: Number(speed.value) }));
$('step').addEventListener('click', () => send({ type: 'step', days: 1 }));
document.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if (e.code === 'Space' && phase === 'playing' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)) {
    e.preventDefault();
    setRunning(!running);
  }
});

$('enter').addEventListener('click', () => {
  if (!home) return;
  const spec = readSpec();
  send({ type: 'enter', spec });
  phase = 'playing';
  $('create').hidden = true;
  $('you').hidden = false;
  $('you-name').textContent = spec.name;
  if (spec.description) {
    $('you-description').hidden = false;
    $('you-description').textContent = spec.description;
  }
  playButton.disabled = false;
  $<HTMLButtonElement>('step').disabled = false;
  updateLayerAvailability();
});

$('w-new').addEventListener('click', () => {
  const people = Number($<HTMLSelectElement>('w-people').value);
  const seed = Math.max(1, Math.floor(Number($<HTMLInputElement>('w-seed').value) || 1));
  const url = new URL(location.href);
  url.searchParams.set('people', String(people));
  url.searchParams.set('seed', String(seed));
  history.replaceState(null, '', url);
  startWorld(people, seed);
});

function act(action: PlayerAction): void {
  send({ type: 'action', action });
}

$('a-business').addEventListener('click', () => act({ type: 'startBusiness', investment: Number($<HTMLSelectElement>('a-invest').value) }));
$('a-donate').addEventListener('click', () => act({ type: 'donate', amount: Number($<HTMLSelectElement>('a-amount').value) }));
$('a-friends').addEventListener('click', () => act({ type: 'makeFriends' }));
$('a-share').addEventListener('click', () => {
  const input = $<HTMLInputElement>('a-idea');
  if (input.disabled) act({ type: 'stopAdvocating' });
  else act({ type: 'shareIdea', text: input.value });
});

// --- Rendering worker frames ------------------------------------------------

function setText(id: string, text: string, tone?: 'good' | 'bad'): void {
  const el = $(id);
  el.textContent = text;
  el.classList.toggle('good', tone === 'good');
  el.classList.toggle('bad', tone === 'bad');
}

function renderStats(s: WorldStats, msPerDay: number): void {
  $('day').textContent = `Day ${fmtInt(s.day)}`;
  $('year').textContent = `Year ${Math.floor(s.day / 365) + 1}`;
  setText('w-pop', fmtInt(s.population));
  setText('w-employment', fmtPct(s.workingAge ? s.employed / s.workingAge : 0));
  setText('w-wealth', fmtMoney(s.meanWealth));
  setText('w-wellbeing', s.meanWellbeing.toFixed(3));
  $('perf').textContent = msPerDay > 0 ? `${msPerDay.toFixed(0)} ms per simulated day (both worlds)` : '';
}

function renderImpact(i: ImpactSummary): void {
  setText('i-touched', fmtInt(i.touched));
  setText('i-better', fmtInt(i.betterOff), i.betterOff > 0 ? 'good' : undefined);
  setText('i-worse', fmtInt(i.worseOff), i.worseOff > 0 ? 'bad' : undefined);
  setText('i-jobs-gained', fmtInt(i.jobsGained), i.jobsGained > 0 ? 'good' : undefined);
  setText('i-jobs-lost', fmtInt(i.jobsLost), i.jobsLost > 0 ? 'bad' : undefined);
  setText('i-wealth', fmtMoney(i.wealthDelta, true), i.wealthDelta > 1 ? 'good' : i.wealthDelta < -1 ? 'bad' : undefined);
  setText('i-idea', fmtInt(i.ideaHolders));
}

function renderPlayer(p: PlayerView): void {
  $('you-name').textContent = p.name;
  $('you-meta').textContent = `${p.age} · ${p.occupation} · lives in ${placeName(p.x, p.y)}`;
  const rows: [string, string][] = [
    ['Savings', fmtMoney(p.wealth)],
    ['Income per day', fmtMoney(p.income)],
    ['Spending per day', fmtMoney(p.spend)],
    ['People you know', fmtInt(p.friends.length / 2)],
    ['Given away', fmtMoney(p.given)],
  ];
  $('you-stats').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');

  const list = $('you-businesses');
  list.innerHTML = p.businesses.length
    ? p.businesses
        .map((b, i) => {
          const profit = b.revenue - b.wages;
          return `<li><strong>Business ${i + 1}</strong>: ${b.headcount}/${b.capacity} workers${b.vacancies ? `, ${b.vacancies} open` : ''}<br><span class="muted">Revenue ${fmtMoney(b.revenue)}/day · profit <span class="${profit >= 0 ? 'good' : 'bad'}">${fmtMoney(profit, true)}</span>/day</span></li>`;
        })
        .join('')
    : '<li class="muted">None yet.</li>';

  const ideaInput = $<HTMLInputElement>('a-idea');
  const share = $<HTMLButtonElement>('a-share');
  const status = $('a-idea-status');
  if (p.idea) {
    ideaInput.value = p.idea;
    ideaInput.disabled = true;
    share.textContent = p.advocating ? 'Stop promoting' : 'Stopped';
    share.disabled = !p.advocating;
    status.hidden = false;
    status.textContent = p.advocating ? 'You keep telling people about it every day.' : 'It now spreads, or fades, on its own.';
  }
}

worker.onmessage = (event: MessageEvent<FromWorker>) => {
  const msg = event.data;
  switch (msg.type) {
    case 'progress':
      $('loading').hidden = false;
      $('loading-stage').textContent = msg.stage;
      $<HTMLProgressElement>('loading-bar').value = msg.pct;
      break;
    case 'ready':
      cities = msg.cities;
      map.setWorld(msg.cities, msg.regionKm, msg.viewGrid);
      $('loading').hidden = true;
      phase = 'create';
      $('hint').hidden = home !== null;
      updateLayerAvailability();
      break;
    case 'frame':
      if (msg.layer !== layer) return; // a stale frame from before a layer switch
      map.setGrid(msg.layer, msg.grid, msg.counts);
      map.home = msg.player ? { x: msg.player.x, y: msg.player.y } : home;
      map.friends = msg.player?.friends ?? [];
      map.render();
      updateLegend(msg.layer);
      renderStats(msg.stats, msg.msPerDay);
      renderImpact(msg.impact);
      if (msg.player) renderPlayer(msg.player);
      break;
    case 'log':
      addLog(msg.day, msg.text, msg.ok);
      break;
    case 'error':
      addLog(0, `Simulation error: ${msg.message}`, false);
      $('loading').hidden = true;
      running = false;
      playButton.textContent = 'Play';
      break;
  }
};

function addLog(day: number, text: string, ok: boolean): void {
  const log = $('log');
  if (log.firstElementChild?.classList.contains('muted')) log.innerHTML = '';
  const li = document.createElement('li');
  if (!ok) li.className = 'failed';
  const stamp = document.createElement('span');
  stamp.className = 'day';
  stamp.textContent = `Day ${day}`;
  li.append(stamp, text);
  log.prepend(li);
  while (log.children.length > 50) log.lastElementChild?.remove();
}

function startWorld(people: number, seed: number): void {
  phase = 'loading';
  running = false;
  home = null;
  map.home = null;
  map.friends = [];
  playButton.textContent = 'Play';
  playButton.disabled = true;
  $<HTMLButtonElement>('step').disabled = true;
  $<HTMLButtonElement>('enter').disabled = true;
  $('create').hidden = false;
  $('you').hidden = true;
  $('f-home').classList.remove('chosen');
  $('f-home').innerHTML = 'Home: <strong>not chosen yet</strong>. Click the map.';
  $('loading').hidden = false;
  $('loading-stage').textContent = `Creating ${fmtInt(people)} people`;
  $<HTMLProgressElement>('loading-bar').value = 0;
  if (layer === 'idea' || layer === 'impact') setLayer('population');
  updateLayerAvailability();
  send({ type: 'init', people, seed });
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  map.repaint();
  updateLegend(layer);
});

startWorld(startPeople, startSeed);
