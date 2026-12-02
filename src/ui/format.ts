import { RETIRE_AGE, WORK_AGE } from '../sim/config.ts';

export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

export function fmtInt(v: number): string {
  return Math.round(v).toLocaleString('en-US');
}

export function fmtMoney(v: number, signed = false): string {
  const sign = v < 0 ? '−' : signed && v > 0 ? '+' : '';
  const a = Math.abs(v);
  const body =
    a >= 1e9 ? `${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(0)}k` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}k` : a.toFixed(0);
  return `${sign}$${body}`;
}

export function fmtPct(v: number, digits = 1): string {
  return `${(v * 100).toFixed(digits)}%`;
}

export function fmtSigned(v: number, digits = 2): string {
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;
}

/** A person's work situation from their age and whether they have a job. */
export function fmtJob(age: number, employed: boolean): string {
  if (employed) return 'Employed';
  return age < WORK_AGE ? 'Under 18' : age >= RETIRE_AGE ? 'Retired' : 'Unemployed';
}

const EDUCATION = ['None', 'School', 'College', 'Graduate'];

/** Education level 0-3 as a word. */
export function fmtEdu(edu: number): string {
  return EDUCATION[edu] ?? String(edu);
}
