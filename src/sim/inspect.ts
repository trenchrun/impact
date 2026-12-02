/** What the views show of you, a person and a neighborhood, in the world with you and the world without.
 * Every list is capped, so a view's size doesn't depend on the population. */
import { ACTIONS, whyUnavailable, type ActionContext, type ActionType, type ContextTargets, type Point } from './actions.ts';
import { commitmentView, freeHours, type CommitmentView } from './commitments.ts';
import { PLACE_FIRM_LIMIT, PLACE_RESIDENT_LIMIT, RETIRE_AGE, WORK_AGE } from './config.ts';
import { OCCUPATIONS, occupationIncome, playerAge } from './player.ts';
import { ageOn, cellOf, nameOf } from './population.ts';
import { LINK, wageMultiplier, type SpendLevel, type World } from './world.ts';

/** A catalog action for one set of targets, with the reason it can't be taken now, or null. */
export interface ActionAvailability {
  type: ActionType;
  unavailable: string | null;
}

/** One person's situation in one world. */
export interface LifeView {
  employed: boolean;
  /** Daily pay at their job in $, or 0 without one. */
  wage: number;
  /** Yesterday's income in $: pay, benefit or pension. */
  income: number;
  wealth: number;
  wellbeing: number;
  edu: number;
  holdsIdea: boolean;
}

/** A neighborhood's residents in one world. */
export interface AreaStats {
  workingAge: number;
  /** Working-age residents with a job. */
  employed: number;
  /** Mean savings of adults, in $. */
  meanWealth: number;
  meanWellbeing: number;
}

/** A person in a list, as they are in the world with you. */
export interface PersonRow {
  id: number;
  name: string;
  age: number;
  employed: boolean;
  wealth: number;
}

/** Someone you know, with where they live (km) for the map. */
export interface ContactView extends PersonRow {
  x: number;
  y: number;
  wellbeing: number;
  /** Whether you spend time with them every week. */
  close: boolean;
}

/** A firm in a neighborhood panel. */
export interface FirmRow {
  id: number;
  /** Base daily wage in $, before the education multiplier. */
  wage: number;
  headcount: number;
  vacancies: number;
  /** Whether you run it. */
  owned: boolean;
  youWorkHere: boolean;
  actions: ActionAvailability[];
}

/** A business you run. */
export interface BusinessView {
  id: number;
  cell: number;
  capacity: number;
  headcount: number;
  vacancies: number;
  /** Yesterday's revenue in $. */
  revenue: number;
  /** Yesterday's wage bill in $. */
  wages: number;
  /** Base daily wage in $, before the education multiplier. */
  wage: number;
  actions: ActionAvailability[];
}

/** Your character, contacts, commitments, businesses and the actions you can take yourself. */
export interface PlayerView {
  name: string;
  age: number;
  occupation: string;
  x: number;
  y: number;
  wealth: number;
  income: number;
  spend: number;
  spendLevel: SpendLevel;
  /** Cell where you shop, or null for wherever you live. */
  shopCell: number | null;
  given: number;
  idea: string | null;
  /** Weekly hours not taken by your job, businesses or commitments. */
  freeHours: number;
  /** Your job at a firm, with your daily pay there in $; null while your work is abstract or you have none. */
  job: { firm: number; wage: number } | null;
  commitments: CommitmentView[];
  contacts: ContactView[];
  businesses: BusinessView[];
  actions: ActionAvailability[];
}

/** A person's card. */
export interface PersonDetail {
  kind: 'person';
  id: number;
  name: string;
  age: number;
  x: number;
  y: number;
  cell: number;
  withYou: LifeView;
  /** Null before a character enters. */
  withoutYou: LifeView | null;
  isContact: boolean;
  /** The person's own ties, as they are in the world with you. */
  contacts: PersonRow[];
  /** The people you introduced them to, at most MAX_INTRODUCTIONS. */
  introducedTo: PersonRow[];
  actions: ActionAvailability[];
}

/** A neighborhood (economic cell) panel. */
export interface PlaceDetail {
  kind: 'place';
  cell: number;
  /** The point picked on the map, in km. */
  x: number;
  y: number;
  residents: number;
  withYou: AreaStats;
  /** Null before a character enters. */
  withoutYou: AreaStats | null;
  /** Firms in the cell with openings, highest wage first. */
  firms: FirmRow[];
  /** Working-age residents, the unemployed first and then by savings ascending. */
  neediest: PersonRow[];
  actions: ActionAvailability[];
}

const ACTION_TYPES = Object.keys(ACTIONS).filter((type): type is ActionType => Object.hasOwn(ACTIONS, type));

function availability(world: World, context: ActionContext, targets: ContextTargets): ActionAvailability[] {
  return ACTION_TYPES.filter((type) => ACTIONS[type].context === context).map((type) => ({
    type,
    unavailable: whyUnavailable(world, type, targets),
  }));
}

function personRow(world: World, i: number): PersonRow {
  const { pop, s } = world;
  return { id: i, name: nameOf(pop.seed, i), age: ageOn(pop, i, s.day), employed: s.employer[i] >= 0, wealth: s.wealth[i] };
}

function lifeOf(world: World, i: number): LifeView {
  const s = world.s;
  const f = s.employer[i];
  return {
    employed: f >= 0,
    wage: f >= 0 ? s.firms.wage[f] * wageMultiplier(s.edu[i]) : 0,
    income: s.income[i],
    wealth: s.wealth[i],
    wellbeing: s.wellbeing[i],
    edu: s.edu[i],
    holdsIdea: s.idea[i] === 1,
  };
}

function areaOf(world: World, cell: number): AreaStats {
  const { pop, s } = world;
  let workingAge = 0;
  let employed = 0;
  let adults = 0;
  let wealth = 0;
  let wellbeing = 0;
  const start = pop.cellStart[cell];
  const end = pop.cellStart[cell + 1];
  for (let j = start; j < end; j++) {
    const i = pop.cellAgents[j];
    const age = ageOn(pop, i, s.day);
    if (age >= WORK_AGE && age < RETIRE_AGE) {
      workingAge++;
      if (s.employer[i] >= 0) employed++;
    }
    if (age >= WORK_AGE) {
      adults++;
      wealth += s.wealth[i];
    }
    wellbeing += s.wellbeing[i];
  }
  return { workingAge, employed, meanWealth: adults ? wealth / adults : 0, meanWellbeing: end > start ? wellbeing / (end - start) : 0 };
}

/** Inserts `item` into `list`, kept ordered by `before` and at most `limit` long: O(limit) per item, no full sort. */
function keepFirst(list: number[], item: number, limit: number, before: (a: number, b: number) => boolean): void {
  if (list.length >= limit && !before(item, list[list.length - 1])) return;
  let at = list.length;
  while (at > 0 && before(item, list[at - 1])) at--;
  list.splice(at, 0, item);
  if (list.length > limit) list.pop();
}

/** What the You card shows, or null before a character enters. */
export function describePlayer(world: World): PlayerView | null {
  const { pop, s, player } = world;
  if (!player) return null;
  const F = s.firms;
  return {
    name: player.spec.name,
    age: playerAge(world, player),
    occupation: OCCUPATIONS[player.spec.occupation].label,
    x: player.x,
    y: player.y,
    wealth: player.wealth,
    income: player.income,
    spend: player.spend,
    spendLevel: player.spendLevel,
    shopCell: player.shopCell,
    given: player.given,
    idea: player.idea,
    freeHours: freeHours(player),
    job: player.employer >= 0 ? { firm: player.employer, wage: occupationIncome(world, player) } : null,
    commitments: player.commitments.map((c) => commitmentView(world, c)),
    contacts: player.ties.map((t) => ({
      ...personRow(world, t),
      x: pop.x[t],
      y: pop.y[t],
      wellbeing: s.wellbeing[t],
      close: (s.link[t] & LINK.CLOSE) !== 0,
    })),
    businesses: player.firms.map((f) => ({
      id: f,
      cell: F.cell[f],
      capacity: F.capacity[f],
      headcount: F.headcount[f],
      vacancies: F.vacancies[f],
      revenue: F.revenue[f],
      wages: F.bill[f],
      wage: F.wage[f],
      actions: availability(world, 'business', { firm: f, cell: F.cell[f] }),
    })),
    actions: availability(world, 'self', {}),
  };
}

/** A person's card: their life in both worlds, their ties and the actions on them. Throws RangeError for an index outside the population. */
export function describePerson(world: World, without: World | null, person: number): PersonDetail {
  const { pop, s, player } = world;
  if (!Number.isInteger(person) || person < 0 || person >= pop.n) throw new RangeError(`There is no person ${person}.`);
  const contacts: PersonRow[] = [];
  for (let j = pop.tieStart[person]; j < pop.tieStart[person + 1]; j++) contacts.push(personRow(world, pop.ties[j]));
  return {
    kind: 'person',
    id: person,
    name: nameOf(pop.seed, person),
    age: ageOn(pop, person, s.day),
    x: pop.x[person],
    y: pop.y[person],
    cell: pop.cell[person],
    withYou: lifeOf(world, person),
    withoutYou: without ? lifeOf(without, person) : null,
    isContact: player ? player.ties.includes(person) : false,
    contacts,
    introducedTo: (player?.introductions ?? [])
      .filter(({ a, b }) => a === person || b === person)
      .map(({ a, b }) => personRow(world, a === person ? b : a)),
    actions: availability(world, 'person', { person }),
  };
}

/** The neighborhood (economic cell) at a point, in both worlds; O(residents + firms) of that cell. */
export function describePlace(world: World, without: World | null, at: Point): PlaceDetail {
  const { pop, s, player } = world;
  const F = s.firms;
  const cell = cellOf(at.x, at.y);

  const open: number[] = [];
  const higherWage = (a: number, b: number) => F.wage[a] > F.wage[b];
  for (const f of s.cellFirms[cell]) if (F.vacancies[f] > 0) keepFirst(open, f, PLACE_FIRM_LIMIT, higherWage);

  const needier = (a: number, b: number) => {
    const ua = s.employer[a] < 0;
    return ua !== s.employer[b] < 0 ? ua : s.wealth[a] < s.wealth[b];
  };
  const neediest: number[] = [];
  for (let j = pop.cellStart[cell]; j < pop.cellStart[cell + 1]; j++) {
    const i = pop.cellAgents[j];
    const age = ageOn(pop, i, s.day);
    if (age >= WORK_AGE && age < RETIRE_AGE) keepFirst(neediest, i, PLACE_RESIDENT_LIMIT, needier);
  }

  return {
    kind: 'place',
    cell,
    x: at.x,
    y: at.y,
    residents: pop.cellStart[cell + 1] - pop.cellStart[cell],
    withYou: areaOf(world, cell),
    withoutYou: without ? areaOf(without, cell) : null,
    firms: open.map((f) => ({
      id: f,
      wage: F.wage[f],
      headcount: F.headcount[f],
      vacancies: F.vacancies[f],
      owned: F.playerOwned[f] === 1,
      youWorkHere: player?.employer === f,
      actions: availability(world, 'firm', { firm: f, cell }),
    })),
    neediest: neediest.map((i) => personRow(world, i)),
    actions: availability(world, 'place', { cell, place: { x: at.x, y: at.y } }),
  };
}
