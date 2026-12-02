import type { CharacterSpec } from '../src/sim/player.ts';
import type { Population } from '../src/sim/population.ts';
import type { World } from '../src/sim/world.ts';

export function run(world: World, days: number): World {
  for (let d = 0; d < days; d++) world.tick();
  return world;
}

export function exactDiff(a: World, b: World): number {
  let count = 0;
  for (let i = 0; i < a.pop.n; i++) {
    if (
      a.s.wealth[i] !== b.s.wealth[i] ||
      a.s.employer[i] !== b.s.employer[i] ||
      a.s.wellbeing[i] !== b.s.wellbeing[i] ||
      a.s.idea[i] !== b.s.idea[i] ||
      a.s.edu[i] !== b.s.edu[i]
    ) {
      count++;
    }
  }
  return count;
}

export function testCharacter(pop: Population, overrides: Partial<CharacterSpec> = {}): CharacterSpec {
  return {
    name: 'Test',
    age: 30,
    description: '',
    occupation: 'entrepreneur',
    traits: { sociability: 0.8, ambition: 0.8, generosity: 0.5, charisma: 0.9 },
    wealth: 200_000,
    home: { x: pop.cities[0].x, y: pop.cities[0].y },
    ...overrides,
  };
}
