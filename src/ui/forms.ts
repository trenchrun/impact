/** How catalog actions appear in the UI: grouped in Actions menus, as form fields with their costs, and as the raw action built from the input. */
import { ACTIONS, type ActionSpec, type ActionType, type ContextTargets, type ParamSpec, type PlayerAction, type Point, type RawAction } from '../sim/actions.ts';
import type { ActionAvailability, PlayerView } from '../sim/inspect.ts';
import type { SpendLevel } from '../sim/world.ts';
import { fmtInt } from './format.ts';

/** One control of an action form, named after the param it fills. */
export type FormField =
  | { name: string; label: string; kind: 'select'; options: { value: string; label: string }[] }
  | { name: string; label: string; kind: 'number'; min: number; max: number; step: number; unit: string; initial: number }
  | { name: string; label: string; kind: 'text'; maxLength: number };

/** The lists a form can pick from: your contacts, and the businesses you run. */
export interface FormSources {
  contacts: { id: number; name: string }[];
  businesses: { id: number; label: string }[];
}

const GROUPS = ['People', 'Money', 'Ideas', 'Work & business', 'Home & spending', 'Commitments'] as const;

/** Each action's menu group; a new action type is a type error here until it has one. */
const GROUP_OF: Record<ActionType, (typeof GROUPS)[number]> = {
  startBusiness: 'Work & business',
  giveToContacts: 'Money',
  shareIdea: 'Ideas',
  promoteIdea: 'Ideas',
  makeFriends: 'People',
  endCommitment: 'Commitments',
  giveMoney: 'Money',
  supportRegularly: 'Money',
  lendMoney: 'Money',
  befriend: 'People',
  unfriend: 'People',
  spendTime: 'People',
  mentor: 'People',
  helpFindJob: 'People',
  persuade: 'Ideas',
  introduce: 'People',
  giveToNeighbourhood: 'Money',
  moveHome: 'Home & spending',
  shopIn: 'Home & spending',
  setSpending: 'Home & spending',
  campaign: 'Ideas',
  expandBusiness: 'Work & business',
  setWage: 'Work & business',
  closeBusiness: 'Work & business',
  hire: 'Work & business',
  fire: 'Work & business',
  takeJob: 'Work & business',
  quitJob: 'Work & business',
};

const CATALOG_ORDER: string[] = Object.keys(ACTIONS);

export interface MenuItem {
  type: ActionType;
  label: string;
  /** Why it can't be taken now, or null. */
  unavailable: string | null;
}

/** A labelled group of an Actions menu. */
export interface MenuGroup {
  label: string;
  items: MenuItem[];
}

/** A context's actions grouped for its Actions menu in a fixed order; unavailable ones stay listed with their reason. */
export function menuGroups(actions: readonly ActionAvailability[]): MenuGroup[] {
  const rank = (a: ActionAvailability) => CATALOG_ORDER.indexOf(a.type);
  return GROUPS.map((label) => ({
    label,
    items: actions
      .filter((a) => GROUP_OF[a.type] === label)
      .sort((a, b) => rank(a) - rank(b))
      .map((a) => ({ type: a.type, label: ACTIONS[a.type].label, unavailable: a.unavailable })),
  })).filter((g) => g.items.length > 0);
}

/** Weekly hours, and money in $ paid now and every week, that an action takes: its fixed costs plus the entered values. */
export function actionCosts(spec: ActionSpec<PlayerAction>, values: Record<string, string>): { hoursPerWeek: number; now: number; perWeek: number } {
  let now = spec.cost?.now ?? 0;
  let perWeek = spec.cost?.perWeek ?? 0;
  for (const [name, p] of paramsOf(spec)) {
    const amount = Number(values[name] ?? '');
    if (p.kind !== 'money' || !Number.isFinite(amount)) continue;
    if (p.spend === 'now') now += amount;
    else perWeek += amount;
  }
  return { hoursPerWeek: spec.hoursPerWeek, now, perWeek };
}

/** The catalog's label for a spending level. */
export function spendLevelLabel(level: SpendLevel): string {
  return ACTIONS.setSpending.params.level.options.find((o) => o.value === level)?.label ?? level;
}

/** How the views name your business at `index` in the list of businesses you run. */
export function businessLabel(index: number): string {
  return `Business ${index + 1}`;
}

/** The lists your forms pick from, taken from the You view. */
export function formSources(player: PlayerView): FormSources {
  return {
    contacts: player.contacts.map((c) => ({ id: c.id, name: c.name })),
    businesses: player.businesses.map((b, i) => ({ id: b.id, label: businessLabel(i) })),
  };
}

function paramsOf(spec: ActionSpec<PlayerAction>): [string, ParamSpec][] {
  const params: Readonly<Record<string, ParamSpec>> = spec.params;
  return Object.entries(params);
}

function fromContext(p: ParamSpec): boolean {
  switch (p.kind) {
    case 'cell':
    case 'place':
    case 'commitment':
      return true;
    case 'person':
    case 'firm':
      return p.source === 'context';
    default:
      return false;
  }
}

function contextValue(p: ParamSpec, targets: ContextTargets): number | Point | undefined {
  switch (p.kind) {
    case 'person':
      return targets.person;
    case 'cell':
      return targets.cell;
    case 'place':
      return targets.place && { x: targets.place.x, y: targets.place.y };
    case 'firm':
      return targets.firm;
    case 'commitment':
      return targets.commitment;
    default:
      return undefined;
  }
}

function enteredValue(p: ParamSpec, entered: string): number | string | undefined {
  if (entered === '') return undefined;
  return p.kind === 'text' || p.kind === 'choice' ? entered : Number(entered);
}

function field(name: string, p: ParamSpec, sources: FormSources, targets: ContextTargets): FormField | null {
  const base = { name, label: p.label };
  switch (p.kind) {
    case 'person': {
      const others = sources.contacts.filter((c) => c.id !== targets.person);
      return { ...base, kind: 'select', options: others.map((c) => ({ value: String(c.id), label: c.name })) };
    }
    case 'firm':
      return { ...base, kind: 'select', options: sources.businesses.map((b) => ({ value: String(b.id), label: b.label })) };
    case 'money': {
      const per = p.spend === 'perWeek' ? ' a week' : '';
      return { ...base, kind: 'select', options: p.presets.map((v) => ({ value: String(v), label: `$${fmtInt(v)}${per}` })) };
    }
    case 'choice':
      return { ...base, kind: 'select', options: p.options.map((o) => ({ value: o.value, label: o.label })) };
    case 'number':
      return { ...base, kind: 'number', min: p.min, max: p.max, step: p.step, unit: p.unit, initial: p.initial ?? p.min };
    case 'text':
      return { ...base, kind: 'text', maxLength: p.maxLength };
    default:
      return null;
  }
}

/** Fields the user fills in; params whose source is the context are left out, and so is the context's person from a list of contacts. */
export function formFields(spec: ActionSpec<PlayerAction>, sources: FormSources, targets: ContextTargets = {}): FormField[] {
  const fields: FormField[] = [];
  for (const [name, p] of paramsOf(spec)) {
    const f = fromContext(p) ? null : field(name, p, sources, targets);
    if (f) fields.push(f);
  }
  return fields;
}

/** Assembles a raw action from the context targets and the entered values, or says which field is missing. */
export function buildRawAction(type: ActionType, targets: ContextTargets, values: Record<string, string>): RawAction | string {
  const spec = ACTIONS[type];
  const raw: Record<string, unknown> = { type };
  for (const [name, p] of paramsOf(spec)) {
    const v = fromContext(p) ? contextValue(p, targets) : enteredValue(p, values[name] ?? '');
    if (v === undefined) return `${spec.label}: ${p.label.toLowerCase()} is missing.`;
    raw[name] = v;
  }
  return raw;
}
