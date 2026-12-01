/** Map color ramps: one blue hue for magnitudes, red-gray-blue for the impact layer, with separate dark-mode steps. */
export type RGB = [number, number, number];
export type Mode = 'light' | 'dark';

function hexToRgb(hex: string): RGB {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function ramp(stops: string[]): (t: number) => RGB {
  const rgb = stops.map(hexToRgb);
  return (t: number) => {
    const x = Math.min(1, Math.max(0, t)) * (rgb.length - 1);
    const i = Math.min(rgb.length - 2, Math.floor(x));
    const f = x - i;
    const a = rgb[i];
    const b = rgb[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  };
}

const BLUE = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];

const SEQUENTIAL: Record<Mode, string[]> = {
  light: BLUE,
  // Starts just above the dark surface so "near zero" recedes instead of glowing navy.
  dark: ['#16202e', ...[...BLUE].reverse()],
};

const DIVERGING: Record<Mode, { neg: string[]; pos: string[] }> = {
  light: { neg: ['#efefef', '#f4a3a3', '#ec4647', '#a8282b'], pos: ['#efefef', '#84b9f3', '#257de0', '#0f4a96'] },
  dark: { neg: ['#383838', '#8f2f30', '#eb6263', '#f6b3b3'], pos: ['#383838', '#1b64be', '#338ced', '#9dc8f7'] },
};

const seq = { light: ramp(SEQUENTIAL.light), dark: ramp(SEQUENTIAL.dark) };
const div = {
  light: { neg: ramp(DIVERGING.light.neg), pos: ramp(DIVERGING.light.pos) },
  dark: { neg: ramp(DIVERGING.dark.neg), pos: ramp(DIVERGING.dark.pos) },
};

/** t in [0, 1]. */
export function sequentialColor(mode: Mode, t: number): RGB {
  return seq[mode](t);
}

/** t in [-1, 1]; 0 is the neutral midpoint. */
export function divergingColor(mode: Mode, t: number): RGB {
  return t < 0 ? div[mode].neg(-t) : div[mode].pos(t);
}

export function legendGradient(mode: Mode, kind: 'sequential' | 'diverging'): string {
  const stops = kind === 'sequential' ? SEQUENTIAL[mode] : [...[...DIVERGING[mode].neg].reverse(), ...DIVERGING[mode].pos.slice(1)];
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

export function currentMode(): Mode {
  const forced = document.documentElement.dataset.theme;
  if (forced === 'light' || forced === 'dark') return forced;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
