/** Canvas map: the layer heatmap plus cities, your home, the people you know and the selected person or neighborhood. */
import { CELL_KM, ECON_GRID } from '../sim/config.ts';
import type { City } from '../sim/population.ts';
import type { Layer } from '../sim/view.ts';
import { currentMode, divergingColor, sequentialColor } from './colors.ts';
import { fmtInt, fmtMoney, fmtPct, fmtSigned } from './format.ts';

export interface Domain {
  kind: 'sequential' | 'diverging';
  scale: 'linear' | 'log';
  min: number;
  max: number;
}

export const LAYER_INFO: Record<Layer, { label: string; description: string }> = {
  population: { label: 'People', description: 'How many people live in each half-kilometer square.' },
  wealth: { label: 'Savings', description: 'Average savings of adults.' },
  unemployment: { label: 'Unemployment', description: 'Share of working-age people without a job.' },
  wellbeing: { label: 'Wellbeing', description: "How people feel, from job security, savings and their friends' mood (0 to 1)." },
  idea: { label: 'Your idea', description: 'Share of people who hold the idea you shared.' },
  impact: {
    label: 'Your impact',
    description: 'Total wellbeing in the world with you minus the same world without you. Blue: better off. Red: worse off.',
  },
};

/** The center of an economic cell, in km. */
export function cellCenter(cell: number): { x: number; y: number } {
  return { x: ((cell % ECON_GRID) + 0.5) * CELL_KM, y: (Math.floor(cell / ECON_GRID) + 0.5) * CELL_KM };
}

function percentile(sorted: Float32Array, p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
}

/** Cells with fewer residents than this are drawn but don't set the color range. */
const MIN_RELIABLE = 20;

function sortedValues(grid: Float32Array, counts: Uint32Array, minCount: number, transform: (v: number) => number | null): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < grid.length; i++) {
    if (Number.isNaN(grid[i]) || counts[i] < minCount) continue;
    const v = transform(grid[i]);
    if (v !== null) out.push(v);
  }
  return Float32Array.from(out).sort();
}

export function domainFor(layer: Layer, grid: Float32Array, counts: Uint32Array): Domain {
  const reliable = (transform: (v: number) => number | null = (v) => v) => {
    const sorted = sortedValues(grid, counts, MIN_RELIABLE, transform);
    return sorted.length > 0 ? sorted : sortedValues(grid, counts, 1, transform);
  };
  switch (layer) {
    case 'population': {
      const sorted = reliable();
      return { kind: 'sequential', scale: 'log', min: 1, max: Math.max(2, sorted[sorted.length - 1] ?? 2) };
    }
    case 'wealth': {
      const sorted = reliable();
      return { kind: 'sequential', scale: 'log', min: Math.max(1, percentile(sorted, 0.02)), max: Math.max(2, percentile(sorted, 0.98)) };
    }
    case 'unemployment':
      return { kind: 'sequential', scale: 'linear', min: 0, max: Math.max(0.1, percentile(reliable(), 0.98)) };
    case 'wellbeing': {
      const sorted = reliable();
      const lo = percentile(sorted, 0.02);
      return { kind: 'sequential', scale: 'linear', min: lo, max: Math.max(percentile(sorted, 0.98), lo + 0.01) };
    }
    case 'idea':
      return { kind: 'sequential', scale: 'linear', min: 0, max: Math.max(0.01, percentile(reliable(), 0.99)) };
    case 'impact': {
      // Range from the typical affected square, not the single most affected one,
      // so the ripple around you stays visible. Values beyond it clamp.
      const affected = sortedValues(grid, counts, 1, (v) => (v === 0 ? null : Math.abs(v)));
      const m = Math.max(percentile(affected, 0.95), 1e-3);
      return { kind: 'diverging', scale: 'linear', min: -m, max: m };
    }
  }
}

function normalize(d: Domain, v: number): number {
  if (d.kind === 'diverging') {
    const r = Math.max(-1, Math.min(1, v / d.max));
    return Math.sign(r) * Math.sqrt(Math.abs(r)); // sqrt so faint ripples stay visible
  }
  if (d.scale === 'log') {
    const lo = Math.log(d.min);
    const hi = Math.log(d.max);
    return (Math.log(Math.max(v, d.min)) - lo) / (hi - lo || 1);
  }
  return (v - d.min) / (d.max - d.min || 1);
}

export function formatValue(layer: Layer, v: number): string {
  switch (layer) {
    case 'population':
      return `${fmtInt(v)} people`;
    case 'wealth':
      return `${fmtMoney(v)} average savings`;
    case 'unemployment':
      return `${fmtPct(v)} unemployed`;
    case 'wellbeing':
      return `${v.toFixed(2)} average wellbeing`;
    case 'idea':
      return `${fmtPct(v)} hold your idea`;
    case 'impact':
      return `${fmtSigned(v, 3)} total wellbeing change`;
  }
}

export function formatShort(layer: Layer, v: number): string {
  switch (layer) {
    case 'population':
      return fmtInt(v);
    case 'wealth':
      return fmtMoney(v);
    case 'unemployment':
    case 'idea':
      return fmtPct(v, 0);
    case 'wellbeing':
      return v.toFixed(2);
    case 'impact':
      return fmtSigned(v, 3);
  }
}

export class MapView {
  cities: City[] = [];
  regionKm = 100;
  viewGrid = 200;
  home: { x: number; y: number } | null = null;
  /** Positions in km of the people you know. */
  contacts: readonly { x: number; y: number }[] = [];
  /** A person (position in km) or a neighborhood (economic cell) to mark. */
  selected: { kind: 'person'; x: number; y: number } | { kind: 'place'; cell: number } | null = null;
  domain: Domain | null = null;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly offscreen = document.createElement('canvas');
  private image: ImageData | null = null;
  private grid: Float32Array | null = null;
  private counts: Uint32Array | null = null;
  private layer: Layer = 'population';

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  setWorld(cities: City[], regionKm: number, viewGrid: number): void {
    this.cities = cities;
    this.regionKm = regionKm;
    this.viewGrid = viewGrid;
    this.offscreen.width = viewGrid;
    this.offscreen.height = viewGrid;
    this.image = new ImageData(viewGrid, viewGrid);
  }

  setGrid(layer: Layer, grid: Float32Array, counts: Uint32Array): void {
    this.layer = layer;
    this.grid = grid;
    this.counts = counts;
    this.domain = domainFor(layer, grid, counts);
    this.paintGrid();
  }

  /** Map coordinates (km) under a mouse position, or null if outside the map. */
  toKm(clientX: number, clientY: number): { x: number; y: number } | null {
    const r = this.canvas.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * this.regionKm;
    const y = ((clientY - r.top) / r.height) * this.regionKm;
    return x >= 0 && y >= 0 && x < this.regionKm && y < this.regionKm ? { x, y } : null;
  }

  /** What the map shows at a point, for tooltips. */
  describe(km: { x: number; y: number }): { people: number; value: string } | null {
    if (!this.grid || !this.counts) return null;
    const vx = Math.floor((km.x / this.regionKm) * this.viewGrid);
    const vy = Math.floor((km.y / this.regionKm) * this.viewGrid);
    const v = vy * this.viewGrid + vx;
    const people = this.counts[v];
    if (!people) return { people: 0, value: 'Nobody lives here' };
    return { people, value: formatValue(this.layer, this.grid[v]) };
  }

  render(): void {
    const { canvas, ctx } = this;
    const size = canvas.width;
    const dpr = window.devicePixelRatio || 1;
    const css = getComputedStyle(document.documentElement);
    const ink = css.getPropertyValue('--ink').trim();
    const surface = css.getPropertyValue('--surface').trim();
    const accent = css.getPropertyValue('--accent').trim();
    const scale = size / this.regionKm;

    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.offscreen, 0, 0, size, size);

    if (this.home && this.contacts.length) {
      const hx = this.home.x * scale;
      const hy = this.home.y * scale;
      ctx.strokeStyle = ink;
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = dpr;
      ctx.beginPath();
      for (const c of this.contacts) {
        ctx.moveTo(hx, hy);
        ctx.lineTo(c.x * scale, c.y * scale);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = ink;
      ctx.strokeStyle = surface;
      ctx.lineWidth = 1.5 * dpr;
      for (const c of this.contacts) {
        ctx.beginPath();
        ctx.arc(c.x * scale, c.y * scale, 2.5 * dpr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fill();
      }
    }

    ctx.font = `600 ${12 * dpr}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const c of this.cities) {
      ctx.lineWidth = 3 * dpr;
      ctx.strokeStyle = surface;
      ctx.strokeText(c.name, c.x * scale, c.y * scale);
      ctx.fillStyle = ink;
      ctx.fillText(c.name, c.x * scale, c.y * scale);
    }

    if (this.home) {
      ctx.beginPath();
      ctx.arc(this.home.x * scale, this.home.y * scale, 7 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.lineWidth = 2.5 * dpr;
      ctx.strokeStyle = surface;
      ctx.stroke();
    }

    const sel = this.selected;
    if (sel) {
      ctx.beginPath();
      if (sel.kind === 'person') {
        ctx.arc(sel.x * scale, sel.y * scale, 9 * dpr, 0, Math.PI * 2);
      } else {
        const cellPx = (this.regionKm / ECON_GRID) * scale;
        ctx.rect((sel.cell % ECON_GRID) * cellPx, Math.floor(sel.cell / ECON_GRID) * cellPx, cellPx, cellPx);
      }
      // An ink line over a surface-colored halo, so the marker reads on any layer color.
      ctx.lineWidth = 5 * dpr;
      ctx.strokeStyle = surface;
      ctx.stroke();
      ctx.lineWidth = 2 * dpr;
      ctx.strokeStyle = ink;
      ctx.stroke();
    }
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const size = Math.round(this.canvas.clientWidth * dpr);
    if (size > 0 && (this.canvas.width !== size || this.canvas.height !== size)) {
      this.canvas.width = size;
      this.canvas.height = size;
      this.render();
    }
  }

  private paintGrid(): void {
    const { grid, image, domain } = this;
    if (!grid || !image || !domain) return;
    const mode = currentMode();
    const data = image.data;
    for (let v = 0; v < grid.length; v++) {
      const value = grid[v];
      const o = v * 4;
      if (Number.isNaN(value)) {
        data[o + 3] = 0;
        continue;
      }
      const t = normalize(domain, value);
      const [r, g, b] = domain.kind === 'diverging' ? divergingColor(mode, t) : sequentialColor(mode, t);
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
    this.offscreen.getContext('2d')?.putImageData(image, 0, 0);
  }

  /** Repaint after a theme change. */
  repaint(): void {
    this.paintGrid();
    this.render();
  }
}
