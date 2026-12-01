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
export const MAX_PLAYER_FIRMS = 256;

// --- Wellbeing ---
export const SUPPORT_TIES = 8; // closest contacts that shape how you feel
export const WELLBEING_RATE = 0.05;
export const FRIEND_BONUS = 0.04; // being friends with the player

// --- Ideas ---
export const IDEA_SAMPLES = 2; // contacts you hear from each day
export const IDEA_BASE_P = 0.05;
export const IDEA_FORGET = 0.02; // ideas fade unless reinforced
export const ADVOCACY_P = 0.1;

// --- Impact thresholds: a life "measurably differs" past these ---
export const WEALTH_EPS = 1;
export const WELLBEING_EPS = 0.001;
