/** Tuning constants. Units: distance in km, money in $, time in days (1 tick = 1 day). */

// --- Geography ---
export const REGION_KM = 100; // the world is a 100 x 100 km region
export const ECON_GRID = 64; // local economies: 64 x 64 cells of ~1.6 km
export const CELL_KM = REGION_KM / ECON_GRID;
export const VIEW_GRID = 200; // map resolution sent to the UI (0.5 km cells)
export const CITY_COUNT = 12;
export const RURAL_SHARE = 0.15;

// --- Life stages ---
export const WORK_AGE = 18;
export const RETIRE_AGE = 67;

// --- Social graph ---
export const MIN_TIES = 8;
export const MAX_EXTRA_TIES = 24; // + sociability * this
export const TIE_SAME_CELL = 0.5; // share of ties in your own neighborhood
export const TIE_NEARBY = 0.35; // share of ties a few km away; the rest are anywhere

// --- Economy ---
export const BASE_WAGE = 120; // $/day in an average neighborhood
export const BENEFIT_RATE = 0.4; // unemployment benefit, as a share of local wage
export const PENSION_RATE = 0.5;
export const SAVINGS_TARGET_DAYS = 90; // people aim to hold ~90 days of income
export const SPEND_ADJUST = 0.003; // how fast people spend down / save up toward that target
export const LABOR_SHARE = 0.7; // share of firm revenue that goes to wages
export const REV_SMOOTHING = 1 / 30; // firms react to ~a month of revenue
export const LAYOFF_RATE = 0.05;
export const JOB_SEARCH_TIES = 3; // contacts an unemployed person asks each day
export const COLD_SEARCH_P = 0.05; // chance per day of answering a job ad from the local job board
export const FIRM_HEADROOM = 1.25; // firms can grow 25% beyond their starting size
export const FIRM_MAX_CAPACITY = 400; // workers: the largest starting size, and the most a business you run can grow to
export const MAX_PLAYER_FIRMS = 256;

// --- Player businesses ---
export const BUSINESS_BASE_SLOTS = 3; // workers a new business has room for, before ambition and investment
export const BUSINESS_AMBITION_SLOTS = 20; // extra workers at ambition 1
export const DOLLARS_PER_SLOT = 25_000; // $ invested per extra position
export const BUSINESS_WEIGHT_PER_SLOT = 0.5; // share of local demand per position; a generated firm has 1 per starting worker
export const BUSINESS_EXT_PER_DOLLAR = 0.012; // $/day of outside demand per $ invested, x (0.5 + ambition)
export const BUSINESS_WAGE_BASE = 0.9; // a new business's wage, x local wage, at generosity 0
export const BUSINESS_WAGE_GENEROSITY = 0.3; // added to BUSINESS_WAGE_BASE at generosity 1
export const WAGE_LEVELS = { low: 0.85, market: 1, high: 1.2 } as const; // multiplier on a new business's wage
export const SET_WAGE_MIN = 0.5; // x local wage
export const SET_WAGE_MAX = 2.0; // x local wage

// --- Player money ---
export const DONATE_RECIPIENTS = 5; // people "the poorest you know" splits a gift among
export const LOAN_REPAY_SHARE = 0.1; // share of daily income an employed borrower repays each day
export const GIVE_AREA_RECIPIENTS = 20; // adults with the least savings that a gift to a neighborhood splits among
export const MOVE_COST = 5_000; // moving costs plus a deposit: about 6 weeks of an average wage
export const SPEND_LEVELS = { frugal: 0.7, normal: 1, generous: 1.3 } as const; // multiplier on your usual daily spending
export const CAMPAIGN_COST_PER_DAY = 100; // $/day for an idea campaign: flyers, a venue, materials

// --- Wellbeing ---
export const SUPPORT_TIES = 8; // closest contacts that shape how you feel
export const WELLBEING_RATE = 0.05;
export const FRIEND_BONUS = 0.04; // being friends with the player
export const CLOSE_FRIEND_BONUS = 0.08; // spending time with the player each week; replaces FRIEND_BONUS

// --- Player time (hours per week) ---
export const WEEK_FREE_HOURS = 70; // 168 - 56 sleep - 42 meals, chores and commuting
// Weekly hours at work by occupation; an entrepreneur's time is counted per business instead.
export const OCCUPATION_HOURS = { student: 35, employee: 40, professional: 45, entrepreneur: 0, retired: 0, unemployed: 0 } as const;
export const BUSINESS_HOURS = 15; // per business you run, as owner-manager
export const PROMOTE_IDEA_HOURS = 3; // a few conversations a day
export const SPEND_TIME_HOURS = 3; // an evening a week
export const MENTOR_HOURS = 4; // one session a week, plus preparation
export const JOB_HELP_HOURS = 2; // asking around
export const CAMPAIGN_HOURS = 10; // canvassing and events most evenings
export const MAX_CONTACTS = 150; // people you can keep up with (Dunbar, 1992, Journal of Human Evolution 22(6))

// --- Player relationships ---
export const BEFRIEND_P = 0.6; // chance to befriend someone, x (0.5 + your sociability) x (0.5 + theirs), capped at 1
export const MENTOR_DAYS = 180; // days of mentoring per education level
export const JOB_HELP_TIES = 5; // contacts of yours asked each day on behalf of someone you help find a job
export const MAX_INTRODUCTIONS = 50; // pairs of contacts you can introduce: one for every three at MAX_CONTACTS
export const INTRO_JOB_P = 0.15; // chance a day a job seeker asks the one you introduced them to: JOB_SEARCH_TIES / mean ties (3 / 20)
export const INTRO_IDEA_P = 0.1; // chance a day a person hears from the one you introduced them to: IDEA_SAMPLES / mean ties (2 / 20)

// --- Ideas ---
export const IDEA_SAMPLES = 2; // contacts you hear from each day
export const IDEA_BASE_P = 0.05;
export const IDEA_FORGET = 0.02; // ideas fade unless reinforced
export const ADVOCACY_P = 0.1;
export const SHARE_CONVINCE_P = 0.8; // told once, a contact adopts with this x idea strength x their openness
export const CAMPAIGN_REACH = 50; // residents an idea campaign talks to each day
export const IDEA_STRENGTH_MIN = 0.25; // idea strength (0-1) at charisma 0, rising linearly to 1 at charisma 1

// --- Views: list sizes, so a frame's size doesn't depend on the population ---
export const PLACE_RESIDENT_LIMIT = 30; // people listed in a neighborhood panel
export const PLACE_FIRM_LIMIT = 10; // firms with openings listed in a neighborhood panel

// --- Impact thresholds: a life "measurably differs" past these ---
export const WEALTH_EPS = 1;
export const WELLBEING_EPS = 0.001;
