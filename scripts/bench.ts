/** Headless benchmark: builds a world, runs it with and without a player, reports speed and impact.
 * Usage: npm run bench -- [people] [days] */
import { applyAction } from '../src/sim/actions.ts';
import { measureImpact } from '../src/sim/impact.ts';
import { enterWorld, type CharacterSpec } from '../src/sim/player.ts';
import { cellOf, generatePopulation } from '../src/sim/population.ts';
import { buildView } from '../src/sim/view.ts';
import { World } from '../src/sim/world.ts';

const people = Number(process.argv[2] ?? 1_000_000);
const days = Number(process.argv[3] ?? 90);
const seed = 42;

const mb = (bytes: number) => `${Math.round(bytes / 1048576)} MB`;
const time = <T>(label: string, fn: () => T): T => {
  const t0 = performance.now();
  const out = fn();
  console.log(`${label.padEnd(28)} ${(performance.now() - t0).toFixed(0).padStart(6)} ms`);
  return out;
};

console.log(`Impact bench: ${people.toLocaleString()} people, ${days} days\n`);
const pop = time('generate population', () => generatePopulation(people, seed));
const world = time('build economy', () => World.create(pop));
const before = buildView(world, null, 'population').stats;

const counterfactual = time('clone counterfactual', () => world.clone());
const spec: CharacterSpec = {
  name: 'Bench',
  age: 34,
  description: '',
  occupation: 'entrepreneur',
  traits: { sociability: 0.7, ambition: 0.8, generosity: 0.6, charisma: 0.7 },
  wealth: 250_000,
  home: { x: pop.cities[0].x, y: pop.cities[0].y },
};
enterWorld(world, spec);
for (const action of [
  { type: 'startBusiness', cell: cellOf(spec.home.x, spec.home.y), investment: 150_000, wageLevel: 'market' },
  { type: 'giveToContacts', amount: 5_000, who: 'poorest' },
  { type: 'shareIdea', text: 'Grow food on every rooftop' },
  { type: 'promoteIdea' },
] as const) {
  console.log(`  > ${applyAction(world, action).message}`);
}

const t0 = performance.now();
for (let d = 0; d < days; d++) {
  world.tick();
  counterfactual.tick();
}
const perDay = (performance.now() - t0) / days;
console.log(`${'tick (both worlds)'.padEnd(28)} ${perDay.toFixed(1).padStart(6)} ms/day  -> 1 sim-year ≈ ${((perDay * 365) / 1000).toFixed(0)} s`);

const after = buildView(world, counterfactual, 'impact');
const impact = time('measure impact', () => measureImpact(world, counterfactual));
const rate = (s: typeof before) => ((100 * s.employed) / s.workingAge).toFixed(1);
console.log(`\nemployment rate             ${rate(before)}% -> ${rate(after.stats)}%`);
console.log(`mean wellbeing              ${before.meanWellbeing.toFixed(3)} -> ${after.stats.meanWellbeing.toFixed(3)}`);
console.log(`mean adult savings          $${before.meanWealth.toFixed(0)} -> $${after.stats.meanWealth.toFixed(0)}`);
console.log('\nimpact after', days, 'days:', impact);
const mem = process.memoryUsage();
console.log(`\nmemory: rss ${mb(mem.rss)}, array buffers ${mb(mem.arrayBuffers)}`);
