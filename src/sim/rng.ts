/** Keyed randomness: every draw is a pure function of (seed, entity, tick, purpose, k), so two worlds
 * diverge only where their causes differ. Never use Math.random() in src/sim. */

function mix(h: number, k: number): number {
  k = Math.imul(k, 0xcc9e2d51);
  k = (k << 15) | (k >>> 17);
  k = Math.imul(k, 0x1b873593);
  h ^= k;
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

function fmix(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** 32-bit hash of five integers. */
export function hash(seed: number, entity: number, tick: number, purpose: number, k: number): number {
  let h = seed | 0;
  h = mix(h, entity);
  h = mix(h, tick);
  h = mix(h, purpose);
  h = mix(h, k);
  return fmix(h ^ 20);
}

/** Uniform draw in [0, 1). */
export function rnd(seed: number, entity: number, tick: number, purpose: number, k = 0): number {
  return hash(seed, entity, tick, purpose, k) / 4294967296;
}

/** Standard normal draw (Box-Muller), keyed the same way. Uses sub-keys 2k and 2k+1. */
export function normal(seed: number, entity: number, tick: number, purpose: number, k = 0): number {
  const u1 = rnd(seed, entity, tick, purpose, 2 * k) || 1e-12;
  const u2 = rnd(seed, entity, tick, purpose, 2 * k + 1);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Purpose ids: one per kind of decision, so a new system never changes the draws an existing one sees. */
export const P = {
  CITY_POS: 2,
  CITY_NAME: 3,
  HOME: 10,
  HOME_POS: 11,
  AGE: 12,
  BIRTHDAY: 13,
  EDU: 14,
  TRAITS: 15,
  TIE_PICK: 21,
  FIRM_SIZE: 30,
  FIRM_WAGE: 31,
  EMPLOYED: 32,
  WEALTH: 33,
  LAYOFF: 40,
  JOB_TIE: 41,
  JOB_COLD: 42,
  IDEA_ADOPT: 50,
  IDEA_FORGET: 51,
  IDEA_SEED: 52,
  ADVOCACY: 53,
  PLAYER_TIE: 60,
  BEFRIEND: 61,
  PERSUADE: 62,
  JOB_HELP: 63,
  CAMPAIGN: 64,
  PLAYER_LAYOFF: 65,
  INTRO: 66,
  NAME: 70,
} as const;
