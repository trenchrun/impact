/** The action catalog: what each player action takes, costs and needs, and the one validated path that applies it. */
import { closeBusiness, expandBusiness, fire, hire, setWage, startBusiness, type WageLevel } from './business.ts';
import { committedTo, endCommitment, freeHours, money } from './commitments.ts';
import {
  BUSINESS_HOURS,
  CAMPAIGN_COST_PER_DAY,
  CAMPAIGN_HOURS,
  CAMPAIGN_REACH,
  DOLLARS_PER_SLOT,
  DONATE_RECIPIENTS,
  ECON_GRID,
  FIRM_MAX_CAPACITY,
  GIVE_AREA_RECIPIENTS,
  JOB_HELP_HOURS,
  LOAN_REPAY_SHARE,
  MAX_CONTACTS,
  MAX_INTRODUCTIONS,
  MAX_PLAYER_FIRMS,
  MENTOR_DAYS,
  MENTOR_HOURS,
  MOVE_COST,
  OCCUPATION_HOURS,
  PROMOTE_IDEA_HOURS,
  REGION_KM,
  RETIRE_AGE,
  SET_WAGE_MAX,
  SET_WAGE_MIN,
  SPEND_LEVELS,
  SPEND_TIME_HOURS,
  WAGE_LEVELS,
  WORK_AGE,
} from './config.ts';
import { campaign, persuade, promoteIdea, shareIdea } from './ideas.ts';
import {
  giveMoney,
  giveToContacts,
  helpFindJob,
  introduce,
  introductionProblem,
  lendMoney,
  mentor,
  spendTime,
  supportRegularly,
  type GiftGroup,
} from './people.ts';
import { giveToNeighbourhood, hasAdults, moveHome, setSpending, shopIn } from './places.ts';
import { befriend, meetPeople, playerAge, quitJob, takeJob, unfriend, type Occupation } from './player.ts';
import { ageOn, nameOf } from './population.ts';
import { TOP_EDU, type Player, type SpendLevel, type World } from './world.ts';

export type PlayerAction =
  | { type: 'startBusiness'; cell: number; investment: number; wageLevel: WageLevel }
  | { type: 'giveToContacts'; amount: number; who: GiftGroup }
  | { type: 'shareIdea'; text: string }
  | { type: 'promoteIdea' }
  | { type: 'makeFriends' }
  | { type: 'endCommitment'; id: number }
  | { type: 'giveMoney'; person: number; amount: number }
  | { type: 'supportRegularly'; person: number; perWeek: number }
  | { type: 'lendMoney'; person: number; amount: number }
  | { type: 'befriend'; person: number }
  | { type: 'unfriend'; person: number }
  | { type: 'spendTime'; person: number }
  | { type: 'mentor'; person: number }
  | { type: 'helpFindJob'; person: number }
  | { type: 'persuade'; person: number }
  | { type: 'introduce'; person: number; other: number }
  | { type: 'giveToNeighbourhood'; cell: number; amount: number }
  | { type: 'moveHome'; place: Point }
  | { type: 'shopIn'; cell: number }
  | { type: 'setSpending'; level: SpendLevel }
  | { type: 'campaign'; cell: number }
  | { type: 'expandBusiness'; firm: number; investment: number }
  | { type: 'setWage'; firm: number; relative: number }
  | { type: 'closeBusiness'; firm: number }
  | { type: 'hire'; person: number; firm: number }
  | { type: 'fire'; person: number }
  | { type: 'takeJob'; firm: number }
  | { type: 'quitJob' };

export type ActionType = PlayerAction['type'];

/** An action as it arrives from outside the simulation, before parsing. */
export type RawAction = Readonly<Record<string, unknown>>;

export interface ActionResult {
  ok: boolean;
  message: string;
}

/** A position in km. */
export interface Point {
  x: number;
  y: number;
}

/** Where an action's form sits, which decides the targets it gets without asking. */
export type ActionContext = 'self' | 'person' | 'place' | 'business' | 'firm' | 'commitment';

export interface ContextTargets {
  person?: number;
  cell?: number;
  place?: Point;
  firm?: number;
  commitment?: number;
}

/** A person's index, from the form's context or picked from your contacts. */
export interface PersonParam {
  kind: 'person';
  label: string;
  source: 'context' | 'contacts';
}

export interface CellParam {
  kind: 'cell';
  label: string;
}

export interface PlaceParam {
  kind: 'place';
  label: string;
}

/** A firm's index, from the form's context or picked from the businesses you run. */
export interface FirmParam {
  kind: 'firm';
  label: string;
  source: 'context' | 'ownedFirms';
}

export interface CommitmentParam {
  kind: 'commitment';
  label: string;
}

/** An amount in $; a `now` amount is paid at once and can't exceed your savings. */
export interface MoneyParam {
  kind: 'money';
  label: string;
  presets: number[];
  spend: 'now' | 'perWeek';
}

export interface NumberParam {
  kind: 'number';
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  /** Value a form starts at; `min` when absent. */
  initial?: number;
}

export interface ChoiceParam<V extends string> {
  kind: 'choice';
  label: string;
  options: readonly { value: V; label: string }[];
}

export interface TextParam {
  kind: 'text';
  label: string;
  maxLength: number;
}

export type ParamSpec =
  | PersonParam
  | CellParam
  | PlaceParam
  | FirmParam
  | CommitmentParam
  | MoneyParam
  | NumberParam
  | ChoiceParam<string>
  | TextParam;

/** The specs a field of type T can take. */
type SpecFor<T> = [T] extends [number]
  ? PersonParam | CellParam | FirmParam | CommitmentParam | MoneyParam | NumberParam
  : [T] extends [Point]
    ? PlaceParam
    : [T] extends [string]
      ? string extends T
        ? TextParam
        : ChoiceParam<T & string>
      : never;

export interface ActionSpec<A extends PlayerAction> {
  label: string;
  /** The effect and the cost in one sentence, for a player and for a model choosing actions. */
  description: string;
  context: ActionContext;
  duration: 'once' | 'ongoing' | 'setting';
  hoursPerWeek: number;
  /** Weekly hours the action frees as it starts (the job a new one replaces), which its own hours can use. */
  hoursFreed?(player: Player): number;
  /** Money in $ the action costs besides its money params: paid now, and every week while it lasts. */
  cost?: { now?: number; perWeek?: number };
  params: { [K in Exclude<keyof A, 'type'>]: SpecFor<A[K]> };
  /** Why the action can't be taken with these targets, from preconditions that don't depend on entered values. */
  unavailable(world: World, targets: ContextTargets): string | null;
}

type ActionOf<T extends ActionType> = Extract<PlayerAction, { type: T }>;

const NO_CHARACTER = 'Create a character first.';

function forPlayer(check: (player: Player, world: World, targets: ContextTargets) => string | null) {
  return (world: World, targets: ContextTargets) => (world.player ? check(world.player, world, targets) : NO_CHARACTER);
}

/** An availability check for an action on someone you know; `check` runs once they are your contact. */
function forContact(check: (player: Player, world: World, person: number, name: string) => string | null = () => null) {
  return forPlayer((player, world, { person }) => {
    if (person === undefined) return null;
    const name = nameOf(world.pop.seed, person);
    return player.ties.includes(person) ? check(player, world, person, name) : `You don't know ${name}.`;
  });
}

/** An availability check for an action on a business; `check` runs once it is one you run. */
function forBusiness(check: (player: Player, world: World, firm: number) => string | null = () => null) {
  return forPlayer((player, world, { firm }) => {
    if (firm === undefined) return null;
    return player.firms.includes(firm) ? check(player, world, firm) : "You don't run that business.";
  });
}

const PERSON: PersonParam = { kind: 'person', label: 'Person', source: 'context' };
const CELL: CellParam = { kind: 'cell', label: 'Neighborhood' };
const BUSINESS: FirmParam = { kind: 'firm', label: 'Business', source: 'context' };
const INVESTMENT: MoneyParam = { kind: 'money', label: 'Investment', presets: [25_000, 50_000, 100_000, 250_000], spend: 'now' };
const HAS_JOB: readonly Occupation[] = ['student', 'employee', 'professional'];
const percent = (v: number) => `${Math.round(v * 100)}%`;
const share = (level: SpendLevel) => `${Math.round(SPEND_LEVELS[level] * 100)}% (${level})`;

/** Every action the player can take, keyed by type. */
export const ACTIONS: { [T in ActionType]: ActionSpec<ActionOf<T>> } = {
  startBusiness: {
    label: 'Start a business',
    description: `Opens a business in this neighborhood that pays the wage level you pick and hires people you know first; costs the investment now and ${BUSINESS_HOURS} hours a week while it runs.`,
    context: 'place',
    duration: 'once',
    hoursPerWeek: BUSINESS_HOURS,
    params: {
      cell: CELL,
      investment: INVESTMENT,
      wageLevel: {
        kind: 'choice',
        label: 'Wage',
        options: [
          { value: 'market', label: 'Market: what jobs here usually pay' },
          { value: 'low', label: `Low: ${percent(1 - WAGE_LEVELS.low)} below the market` },
          { value: 'high', label: `High: ${percent(WAGE_LEVELS.high - 1)} above the market` },
        ],
      },
    },
    unavailable: forPlayer((player, world) => {
      const F = world.s.firms;
      if (F.count >= F.cell.length) return 'This world has no room for another business.';
      return player.firms.length >= MAX_PLAYER_FIRMS ? 'Too many businesses.' : null;
    }),
  },
  giveToContacts: {
    label: 'Give to people you know',
    description: 'Splits the amount equally among the adults you know in the group you pick; costs the amount now.',
    context: 'self',
    duration: 'once',
    hoursPerWeek: 0,
    params: {
      amount: { kind: 'money', label: 'Amount', presets: [500, 2_000, 10_000, 50_000], spend: 'now' },
      who: {
        kind: 'choice',
        label: 'Who',
        options: [
          { value: 'poorest', label: `The ${DONATE_RECIPIENTS} with the least savings` },
          { value: 'unemployed', label: 'Those out of work' },
          { value: 'everyone', label: 'Every adult you know' },
        ],
      },
    },
    unavailable: forPlayer((player, world) =>
      player.ties.some((t) => ageOn(world.pop, t, world.s.day) >= WORK_AGE) ? null : 'You do not know any adults to give to yet.',
    ),
  },
  shareIdea: {
    label: 'Share an idea',
    description: 'Tells everyone you know about your idea once; some adopt it at once and pass it on. Free.',
    context: 'self',
    duration: 'once',
    hoursPerWeek: 0,
    params: { text: { kind: 'text', label: 'Idea', maxLength: 80 } },
    unavailable: forPlayer((player) => (player.idea ? `You are already spreading "${player.idea}". One cause at a time for now.` : null)),
  },
  promoteIdea: {
    label: 'Promote your idea',
    description: `Keeps telling the people you know about your idea every day, so more of them adopt it; costs ${PROMOTE_IDEA_HOURS} hours a week.`,
    context: 'self',
    duration: 'ongoing',
    hoursPerWeek: PROMOTE_IDEA_HOURS,
    params: {},
    unavailable: forPlayer((player) => {
      if (!player.idea) return 'Share an idea first.';
      return player.commitments.some((c) => c.kind === 'promoteIdea') ? 'You are already promoting your idea.' : null;
    }),
  },
  makeFriends: {
    label: 'Meet new people',
    description: 'Meets a few people near your home, closest to your age first. Free.',
    context: 'self',
    duration: 'once',
    hoursPerWeek: 0,
    params: {},
    unavailable: forPlayer((player) =>
      player.ties.length >= MAX_CONTACTS ? `You already know ${MAX_CONTACTS} people, as many as anyone can keep up with.` : null,
    ),
  },
  endCommitment: {
    label: 'End a commitment',
    description: 'Stops an ongoing commitment and frees the hours and money it takes.',
    context: 'commitment',
    duration: 'once',
    hoursPerWeek: 0,
    params: { id: { kind: 'commitment', label: 'Commitment' } },
    unavailable: forPlayer((player) => (player.commitments.length ? null : 'You have no ongoing commitments.')),
  },
  giveMoney: {
    label: 'Give money',
    description: 'Gives this person the amount from your savings; costs the amount now.',
    context: 'person',
    duration: 'once',
    hoursPerWeek: 0,
    params: { person: PERSON, amount: { kind: 'money', label: 'Amount', presets: [100, 500, 2_000, 10_000], spend: 'now' } },
    unavailable: forPlayer(() => null),
  },
  supportRegularly: {
    label: 'Support regularly',
    description: 'Sends this person a seventh of the weekly amount every day until you stop or run out of money; costs the amount every week.',
    context: 'person',
    duration: 'ongoing',
    hoursPerWeek: 0,
    params: { person: PERSON, perWeek: { kind: 'money', label: 'Every week', presets: [50, 100, 250, 500], spend: 'perWeek' } },
    unavailable: forPlayer((player, world, { person }) =>
      person !== undefined && committedTo(player, 'support', person) ? `You already support ${nameOf(world.pop.seed, person)}.` : null,
    ),
  },
  lendMoney: {
    label: 'Lend money',
    description: `Lends this person the amount now; while employed they repay ${Math.round(LOAN_REPAY_SHARE * 100)}% of their daily income until it is repaid.`,
    context: 'person',
    duration: 'once',
    hoursPerWeek: 0,
    params: { person: PERSON, amount: { kind: 'money', label: 'Amount', presets: [500, 2_000, 10_000], spend: 'now' } },
    unavailable: forPlayer((player, world, { person }) => {
      if (person === undefined) return null;
      const name = nameOf(world.pop.seed, person);
      if (!player.ties.includes(person)) return `You can only lend to people you know, and you don't know ${name}.`;
      return committedTo(player, 'loan', person) ? `${name} is still repaying your last loan.` : null;
    }),
  },
  befriend: {
    label: 'Befriend',
    description: 'Tries to become friends with this person; the more sociable you both are, the likelier it works. Free.',
    context: 'person',
    duration: 'once',
    hoursPerWeek: 0,
    params: { person: PERSON },
    unavailable: forPlayer((player, world, { person }) => {
      if (person !== undefined && player.ties.includes(person)) return `You already know ${nameOf(world.pop.seed, person)}.`;
      return player.ties.length >= MAX_CONTACTS ? `You already know ${MAX_CONTACTS} people, as many as anyone can keep up with.` : null;
    }),
  },
  unfriend: {
    label: 'Unfriend',
    description: 'Stops being friends with this person, which ends spending time with, mentoring or helping them; a loan stays. Free.',
    context: 'person',
    duration: 'once',
    hoursPerWeek: 0,
    params: { person: PERSON },
    unavailable: forContact(),
  },
  spendTime: {
    label: 'Spend time with',
    description: `Makes this person a close friend, which lifts their wellbeing more than friendship alone; costs ${SPEND_TIME_HOURS} hours a week.`,
    context: 'person',
    duration: 'ongoing',
    hoursPerWeek: SPEND_TIME_HOURS,
    params: { person: PERSON },
    unavailable: forContact((player, _world, person, name) =>
      committedTo(player, 'spendTime', person) ? `You already spend time with ${name}.` : null,
    ),
  },
  mentor: {
    label: 'Mentor',
    description: `Mentors this person, raising their education a level every ${MENTOR_DAYS} days up to the highest; costs ${MENTOR_HOURS} hours a week.`,
    context: 'person',
    duration: 'ongoing',
    hoursPerWeek: MENTOR_HOURS,
    params: { person: PERSON },
    unavailable: forContact((player, world, person, name) => {
      if (world.s.edu[person] >= TOP_EDU) return `${name} already has the highest education.`;
      return committedTo(player, 'mentor', person) ? `You already mentor ${name}.` : null;
    }),
  },
  helpFindJob: {
    label: 'Help find a job',
    description: `Asks your businesses and the employers of people you know for an opening every day until this person is hired; costs ${JOB_HELP_HOURS} hours a week.`,
    context: 'person',
    duration: 'ongoing',
    hoursPerWeek: JOB_HELP_HOURS,
    params: { person: PERSON },
    unavailable: forContact((player, world, person, name) => {
      const age = ageOn(world.pop, person, world.s.day);
      if (age < WORK_AGE || age >= RETIRE_AGE) return `${name} is not of working age.`;
      if (world.s.employer[person] >= 0) return `${name} already has a job.`;
      return committedTo(player, 'jobHelp', person) ? `You are already helping ${name} find a job.` : null;
    }),
  },
  persuade: {
    label: 'Persuade',
    description: 'Makes the case for your idea to this person one-on-one; the more open they are and the stronger your idea, the likelier they adopt it. Free.',
    context: 'person',
    duration: 'once',
    hoursPerWeek: 0,
    params: { person: PERSON },
    unavailable: forContact((player, world, person, name) => {
      if (!player.idea) return 'Share an idea first.';
      return world.s.idea[person] ? `${name} already holds your idea.` : null;
    }),
  },
  introduce: {
    label: 'Introduce',
    description: "Introduces this person to someone else you know who doesn't know them; from then on each can get the other a job where they work and pass on your idea. Free.",
    context: 'person',
    duration: 'once',
    hoursPerWeek: 0,
    params: { person: PERSON, other: { kind: 'person', label: 'Introduce to', source: 'contacts' } },
    unavailable: forContact((player, world, person, name) => {
      if (player.introductions.length >= MAX_INTRODUCTIONS) return `You have made ${MAX_INTRODUCTIONS} introductions, as many as you can follow up on.`;
      if (player.ties.some((t) => !introductionProblem(world, player, person, t))) return null;
      return `Everyone else you know already knows ${name} or has met them through you.`;
    }),
  },
  giveToNeighbourhood: {
    label: 'Give to the neighborhood',
    description: `Splits the amount equally among the ${GIVE_AREA_RECIPIENTS} adults here with the least savings; costs the amount now.`,
    context: 'place',
    duration: 'once',
    hoursPerWeek: 0,
    params: { cell: CELL, amount: { kind: 'money', label: 'Amount', presets: [2_000, 10_000, 50_000], spend: 'now' } },
    unavailable: forPlayer((_player, world, { cell }) => (cell === undefined || hasAdults(world, cell) ? null : 'No adults live in this neighborhood.')),
  },
  moveHome: {
    label: 'Move here',
    description: `Moves your home to this spot; you keep the people you know, your pay follows the local wage, and it costs ${money(MOVE_COST)} now.`,
    context: 'place',
    duration: 'once',
    hoursPerWeek: 0,
    cost: { now: MOVE_COST },
    params: { place: { kind: 'place', label: 'New home' } },
    unavailable: forPlayer((player) => (player.wealth < MOVE_COST ? `Moving costs ${money(MOVE_COST)}, and you have ${money(player.wealth)}.` : null)),
  },
  shopIn: {
    label: 'Shop here',
    description: "Does your daily shopping at this neighborhood's businesses instead of where you live; picking your own neighborhood shops where you live again. Free.",
    context: 'place',
    duration: 'setting',
    hoursPerWeek: 0,
    params: { cell: CELL },
    unavailable: forPlayer(() => null),
  },
  setSpending: {
    label: 'Set your spending',
    description: `Sets your daily spending to ${share('frugal')}, ${share('normal')} or ${share('generous')} of what someone with your income and savings usually spends. Free.`,
    context: 'self',
    duration: 'setting',
    hoursPerWeek: 0,
    params: {
      level: {
        kind: 'choice',
        label: 'Level',
        options: [
          { value: 'frugal', label: 'Frugal' },
          { value: 'normal', label: 'Normal' },
          { value: 'generous', label: 'Generous' },
        ],
      },
    },
    unavailable: forPlayer(() => null),
  },
  campaign: {
    label: 'Run an idea campaign',
    description: `Canvasses about ${CAMPAIGN_REACH} residents here for your idea every day; costs ${CAMPAIGN_HOURS} hours a week and ${money(CAMPAIGN_COST_PER_DAY)} a day.`,
    context: 'place',
    duration: 'ongoing',
    hoursPerWeek: CAMPAIGN_HOURS,
    cost: { perWeek: 7 * CAMPAIGN_COST_PER_DAY },
    params: { cell: CELL },
    unavailable: forPlayer((player, world, { cell }) => {
      if (!player.idea) return 'Share an idea first.';
      if (player.wealth < CAMPAIGN_COST_PER_DAY) return `A campaign costs ${money(CAMPAIGN_COST_PER_DAY)} a day, and you have ${money(player.wealth)}.`;
      if (cell === undefined) return null;
      if (world.pop.cellStart[cell + 1] === world.pop.cellStart[cell]) return 'Nobody lives in this neighborhood.';
      return player.commitments.some((c) => c.kind === 'campaign' && c.cell === cell) ? 'You already run a campaign in this neighborhood.' : null;
    }),
  },
  expandBusiness: {
    label: 'Expand',
    description: `Adds a position for every ${money(DOLLARS_PER_SLOT)} invested, up to ${FIRM_MAX_CAPACITY} workers, and brings in more outside demand; costs the investment now.`,
    context: 'business',
    duration: 'once',
    hoursPerWeek: 0,
    params: { firm: BUSINESS, investment: INVESTMENT },
    unavailable: forBusiness((_player, world, firm) =>
      world.s.firms.capacity[firm] >= FIRM_MAX_CAPACITY ? `The business already has room for ${FIRM_MAX_CAPACITY} workers, the most a business can.` : null,
    ),
  },
  setWage: {
    label: 'Set the wage',
    description: 'Sets the base daily wage as a multiple of the local wage, from tomorrow; the higher it is, the fewer workers the business can afford. Free.',
    context: 'business',
    duration: 'once',
    hoursPerWeek: 0,
    params: {
      firm: BUSINESS,
      relative: { kind: 'number', label: 'Wage', min: SET_WAGE_MIN, max: SET_WAGE_MAX, step: 0.05, unit: '× local wage', initial: 1 },
    },
    unavailable: forBusiness(),
  },
  closeBusiness: {
    label: 'Close the business',
    description: `Closes this business for good: everyone working there loses their job, and you get back its ${BUSINESS_HOURS} hours a week. Free.`,
    context: 'business',
    duration: 'once',
    hoursPerWeek: 0,
    params: { firm: BUSINESS },
    unavailable: forBusiness(),
  },
  hire: {
    label: 'Hire',
    description: 'Offers this person a job at one of your businesses; someone already employed accepts only if you would pay more than they earn now. Free.',
    context: 'person',
    duration: 'once',
    hoursPerWeek: 0,
    params: { person: PERSON, firm: { kind: 'firm', label: 'Business', source: 'ownedFirms' } },
    unavailable: forPlayer((player, world, { person, firm }) => {
      if (!player.firms.length) return "You don't run a business.";
      if (person === undefined) return null;
      const name = nameOf(world.pop.seed, person);
      const age = ageOn(world.pop, person, world.s.day);
      if (age < WORK_AGE || age >= RETIRE_AGE) return `${name} is not of working age.`;
      const F = world.s.firms;
      const options = (firm === undefined ? player.firms : [firm]).filter((f) => world.s.employer[person] !== f);
      if (!options.length) return `${name} already works ${firm === undefined ? 'for you' : 'there'}.`;
      if (options.some((f) => F.headcount[f] < F.capacity[f])) return null;
      return options.length === 1 ? 'That business is full.' : 'Your businesses are full.';
    }),
  },
  fire: {
    label: 'Fire',
    description: 'Lets this person go from your business, which leaves them unemployed. Free.',
    context: 'person',
    duration: 'once',
    hoursPerWeek: 0,
    params: { person: PERSON },
    unavailable: forPlayer((player, world, { person }) => {
      if (!player.firms.length) return "You don't run a business.";
      if (person === undefined || player.firms.includes(world.s.employer[person])) return null;
      return `${nameOf(world.pop.seed, person)} doesn't work for you.`;
    }),
  },
  takeJob: {
    label: 'Take this job',
    description: `Leaves your current work for an opening at this firm, paid its wage; takes ${OCCUPATION_HOURS.employee} hours a week (${OCCUPATION_HOURS.professional} as a professional) in place of your current work's. Free.`,
    context: 'firm',
    duration: 'once',
    hoursPerWeek: OCCUPATION_HOURS.employee,
    hoursFreed: (player) => OCCUPATION_HOURS[player.spec.occupation],
    params: { firm: { kind: 'firm', label: 'Firm', source: 'context' } },
    unavailable: forPlayer((player, world, { firm }) => {
      const age = playerAge(world, player);
      if (age < WORK_AGE || age >= RETIRE_AGE) return 'You are not of working age.';
      if (firm === undefined) return null;
      if (player.firms.includes(firm)) return 'You run this business, so you cannot also be on its payroll.';
      if (player.employer === firm) return 'You already work here.';
      return world.s.firms.vacancies[firm] > 0 ? null : 'This firm has no openings.';
    }),
  },
  quitJob: {
    label: 'Quit your job',
    description: 'Leaves your job and gives you back its hours; you live on the unemployed income until you take another. Free.',
    context: 'self',
    duration: 'once',
    hoursPerWeek: 0,
    params: {},
    unavailable: forPlayer((player) => (player.employer >= 0 || HAS_JOB.includes(player.spec.occupation) ? null : "You don't have a job to quit.")),
  },
};

function isActionType(type: string): type is ActionType {
  return Object.hasOwn(ACTIONS, type);
}

function paramsOf(type: ActionType): [string, ParamSpec][] {
  return Object.entries(ACTIONS[type].params);
}

function isPoint(v: unknown): v is Point {
  return typeof v === 'object' && v !== null && 'x' in v && 'y' in v && typeof v.x === 'number' && typeof v.y === 'number';
}

/** What a field must hold for its spec, or null when `v` already fits. */
function typeError(spec: ParamSpec, v: unknown): string | null {
  switch (spec.kind) {
    case 'text':
      return typeof v === 'string' ? null : 'text';
    case 'choice':
      return spec.options.some((o) => o.value === v) ? null : `one of ${spec.options.map((o) => o.value).join(', ')}`;
    case 'place':
      return isPoint(v) ? null : 'a point {x, y}';
    default:
      return typeof v === 'number' ? null : 'a number';
  }
}

function isPlayerAction(raw: RawAction): raw is PlayerAction {
  const type = raw.type;
  return typeof type === 'string' && isActionType(type) && paramsOf(type).every(([key, spec]) => typeError(spec, raw[key]) === null);
}

/** Checks a raw action's type and field types against the catalog, or returns why it is malformed. */
export function parseAction(raw: RawAction): PlayerAction | string {
  const type = raw.type;
  if (typeof type !== 'string') return 'An action needs a type.';
  if (!isActionType(type)) return `There is no action "${type}".`;
  const action: Record<string, unknown> = { type };
  for (const [key, spec] of paramsOf(type)) {
    const v = raw[key];
    if (v === undefined) return `${ACTIONS[type].label}: ${spec.label.toLowerCase()} is missing.`;
    const expected = typeError(spec, v);
    if (expected) return `${ACTIONS[type].label}: ${spec.label.toLowerCase()} must be ${expected}.`;
    action[key] = isPoint(v) ? { x: v.x, y: v.y } : v;
  }
  return isPlayerAction(action) ? action : `${ACTIONS[type].label}: malformed action.`;
}

const isIndex = (v: number, size: number) => Number.isInteger(v) && v >= 0 && v < size;

/** Why a field's value can't be used (not finite, out of range, no such index, unaffordable), or null. */
function valueError(world: World, player: Player, spec: ParamSpec, v: unknown): string | null {
  const name = spec.label.toLowerCase();
  if (spec.kind === 'text') {
    if (typeof v !== 'string' || !v.trim()) return `Write the ${name} first.`;
    return v.length > spec.maxLength ? `The ${name} is longer than ${spec.maxLength} characters.` : null;
  }
  if (spec.kind === 'choice') {
    const expected = typeError(spec, v);
    return expected ? `The ${name} must be ${expected}.` : null;
  }
  if (spec.kind === 'place') {
    const inside = isPoint(v) && v.x >= 0 && v.x <= REGION_KM && v.y >= 0 && v.y <= REGION_KM;
    return inside ? null : 'That place is outside the region.';
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) return `The ${name} must be a number.`;
  switch (spec.kind) {
    case 'money':
      if (!(v > 0)) return `The ${name} must be more than $0.`;
      return spec.spend === 'now' && v > player.wealth ? `You only have ${money(player.wealth)}.` : null;
    case 'number':
      return v >= spec.min && v <= spec.max ? null : `The ${name} must be between ${spec.min} and ${spec.max} ${spec.unit}.`;
    case 'person':
      if (!isIndex(v, world.pop.n)) return `There is no person ${v}.`;
      return spec.source === 'contacts' && !player.ties.includes(v) ? `You don't know ${nameOf(world.pop.seed, v)}.` : null;
    case 'cell':
      return isIndex(v, ECON_GRID * ECON_GRID) ? null : `There is no neighborhood ${v}.`;
    case 'firm':
      if (!isIndex(v, world.s.firms.count)) return `There is no business ${v}.`;
      return spec.source === 'ownedFirms' && !player.firms.includes(v) ? "You don't run that business." : null;
    case 'commitment':
      return player.commitments.some((c) => c.id === v) ? null : `You have no commitment ${v}.`;
  }
}

/** The targets an action names, by the kind of each of its fields; a person picked from your contacts is a value, not the target. */
function targetsOf(action: PlayerAction): ContextTargets {
  const fields: RawAction = action;
  const targets: ContextTargets = {};
  for (const [key, spec] of paramsOf(action.type)) {
    const v = fields[key];
    if (spec.kind === 'place' && isPoint(v)) targets.place = v;
    else if (typeof v !== 'number') continue;
    else if (spec.kind === 'person' && spec.source === 'context') targets.person = v;
    else if (spec.kind === 'cell') targets.cell = v;
    else if (spec.kind === 'firm') targets.firm = v;
    else if (spec.kind === 'commitment') targets.commitment = v;
  }
  return targets;
}

/** Why an action can't be taken with these targets right now, or null. */
export function whyUnavailable(world: World, type: ActionType, targets: ContextTargets): string | null {
  const player = world.player;
  if (!player) return NO_CHARACTER;
  const spec = ACTIONS[type];
  const free = freeHours(player) + (spec.hoursFreed?.(player) ?? 0);
  if (spec.hoursPerWeek > free) return `${spec.label} takes ${spec.hoursPerWeek} hours a week, and you have ${free} free.`;
  return spec.unavailable(world, targets);
}

/** Validates values (finite, in range, existing indices, affordable), checks availability, then applies. */
export function applyAction(world: World, action: PlayerAction): ActionResult {
  const player = world.player;
  if (!player) return { ok: false, message: NO_CHARACTER };
  const fields: RawAction = action;
  for (const [key, spec] of paramsOf(action.type)) {
    const problem = valueError(world, player, spec, fields[key]);
    if (problem) return { ok: false, message: problem };
  }
  const unavailable = whyUnavailable(world, action.type, targetsOf(action));
  if (unavailable) return { ok: false, message: unavailable };
  switch (action.type) {
    case 'startBusiness':
      return startBusiness(world, player, action.cell, action.investment, action.wageLevel);
    case 'giveToContacts':
      return giveToContacts(world, player, action.amount, action.who);
    case 'shareIdea':
      return shareIdea(world, player, action.text);
    case 'promoteIdea':
      return promoteIdea(world, player);
    case 'makeFriends':
      return makeFriends(world, player);
    case 'endCommitment':
      return endCommitment(world, action.id);
    case 'giveMoney':
      return giveMoney(world, player, action.person, action.amount);
    case 'supportRegularly':
      return supportRegularly(world, player, action.person, action.perWeek);
    case 'lendMoney':
      return lendMoney(world, player, action.person, action.amount);
    case 'befriend':
      return befriend(world, player, action.person);
    case 'unfriend':
      return unfriend(world, player, action.person);
    case 'spendTime':
      return spendTime(world, player, action.person);
    case 'mentor':
      return mentor(world, player, action.person);
    case 'helpFindJob':
      return helpFindJob(world, player, action.person);
    case 'persuade':
      return persuade(world, player, action.person);
    case 'introduce':
      return introduce(world, player, action.person, action.other);
    case 'giveToNeighbourhood':
      return giveToNeighbourhood(world, player, action.cell, action.amount);
    case 'moveHome':
      return moveHome(world, player, action.place);
    case 'shopIn':
      return shopIn(player, action.cell);
    case 'setSpending':
      return setSpending(player, action.level);
    case 'campaign':
      return campaign(world, player, action.cell);
    case 'expandBusiness':
      return expandBusiness(world, player, action.firm, action.investment);
    case 'setWage':
      return setWage(world, action.firm, action.relative);
    case 'closeBusiness':
      return closeBusiness(world, player, action.firm);
    case 'hire':
      return hire(world, action.person, action.firm);
    case 'fire':
      return fire(world, action.person);
    case 'takeJob':
      return takeJob(world, player, action.firm);
    case 'quitJob':
      return quitJob(world, player);
  }
}

/** parseAction, then applyAction. */
export function performAction(world: World, raw: RawAction): ActionResult {
  const action = parseAction(raw);
  return typeof action === 'string' ? { ok: false, message: action } : applyAction(world, action);
}

function makeFriends(world: World, player: Player): ActionResult {
  const metBefore = player.metCount;
  const added = meetPeople(world, player, Math.round(4 + player.spec.traits.sociability * 8));
  const met = player.metCount - metBefore;
  const known = met - added ? ` ${met - added} of them you already knew.` : '';
  return { ok: true, message: `You met ${met} people.${known} You now know ${player.ties.length}.` };
}
