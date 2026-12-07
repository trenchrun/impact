# Impact

Place yourself in a simulated world of a million people and measure the difference you make.

You create a character, choose where you live, and act: start a business, help people, spread an idea. Impact runs the same world twice, once with you and once without you, and shows exactly whose lives are different because you exist. That includes the people you helped and the people you crowded out.

![Impact map showing the people affected by a character in a world of one million](docs/screenshot.png)

Everything runs in your browser. There is no server, account or API key.

## Quick start

```bash
npm install
npm run dev
```

Open the URL Vite prints. The world defaults to 1,000,000 people. You can choose a different size and seed under **World settings**, or set them in the URL with `?people=250000&seed=7`.

| Command | What it does |
|---|---|
| `npm run dev` | Run the app locally |
| `npm test` | Run the simulation tests |
| `npm run typecheck` | Type-check everything |
| `npm run bench -- 1000000 90` | Headless benchmark: people, days |
| `npm run build` | Production build into `dist/` |

You need Node 22.18 or later. The benchmark runs TypeScript directly with Node.

## What you can do

Every action is aimed at someone or somewhere. Click the map to open a neighborhood's panel, with its firms and neediest residents. Click a person in any list to open their card. Each lists the actions you can take there; the rest are on your own card.

| Group | Actions |
|---|---|
| **People** | Meet new people, befriend or unfriend someone, spend time with a friend, mentor them, help them find a job, introduce two people you know to each other |
| **Money** | Give to one person, to the poorest people you know or to a neighborhood's poorest; support someone every week; lend money they repay from their income |
| **Ideas** | Share an idea, keep promoting it, persuade one person, run a campaign in a neighborhood |
| **Work & business** | Start a business, expand it, set its wage, hire or fire someone, close it; take a job at a firm with an opening, or quit yours |
| **Home & spending** | Move home, choose where you shop and how much you spend |

Some actions happen once. Others are ongoing commitments, such as weekly support, mentoring or a campaign. A commitment runs every day until you end it, until it completes (a loan is repaid, a job is found), or until you can no longer pay for it.

Your week has a fixed number of free hours. Your job, each business you run and each commitment take some of them. An action you can't take, for lack of time, money or anything else, stays listed with the reason.

## What's simulated

| Layer | Model |
|---|---|
| **People** | Age, education and personality traits. They live in 12 procedurally generated cities and the countryside around them. |
| **Relationships** | 8–32 contacts each, mostly neighbors, some a few km away, a few anywhere. |
| **Economy** | Firms in each neighborhood, hiring and laying off as local demand rises and falls. People earn, save, spend locally, and find jobs through people they know or local job boards. |
| **Wellbeing** | Driven by job security, savings and how their friends are doing. |
| **Ideas** | Spread contact to contact and fade unless reinforced. |

One tick is one day. On an M3 Pro, a world of 1M people takes about 2 s to build and about 135 ms per simulated day, with both worlds running. That's about a minute per simulated year.

## How it works

The hard part of simulating a world is how deeply everything depends on everything else. Impact keeps that manageable with four rules:

1. **Sparse.** Each person reads only their own contacts and their local economy, never the whole population. Cost grows in proportion to population.
2. **Delayed.** Effects travel one step per day. Each day reads yesterday's state and writes today's, so nothing has to be solved globally.
3. **Layered.** People interact with the economy through local demand and job openings, not with each other pair by pair. A new system adds a layer, not N×N interactions.
4. **Keyed randomness.** Every random draw comes from a hash of (seed, person, day, purpose). There is no random stream, so the order of draws never matters.

Rule 4 is what makes impact measurable. With an ordinary random-number generator, one changed decision would shift every later draw, and the world with you and the world without you would diverge into noise everywhere. With keyed randomness, the two worlds differ only where your effects actually reached. The tests check this directly.

```
src/
  sim/              pure TypeScript, no DOM: runs in a Web Worker, in Node and in tests
    rng.ts          keyed randomness
    population.ts   people, places and relationships (static, shared by both worlds)
    world.ts        economy, wellbeing, ideas, and the daily tick
    player.ts       your character and the people you know
    actions.ts      the catalog of actions you can take, and the checks they go through
    commitments.ts  ongoing commitments and your weekly hours
    ideas.ts        sharing and promoting your idea
    people.ts       money, time, help and introductions for the people you pick
    places.ts       gifts to a neighborhood, moving home, and where and how much you spend
    business.ts     the businesses you run
    impact.ts       world with you minus world without you
    view.ts         aggregates the world into a fixed-size map grid
    inspect.ts      what you, a person or a neighborhood look like, with you and without you
  worker.ts         runs both worlds off the UI thread
  ui/               map, panels and controls
scripts/bench.ts    headless benchmark
test/               determinism, zero impact without a player, local divergence, economy stability
```

State is stored as one typed array per attribute, not one object per person. That keeps a million people at about 150 bytes each and maps directly onto a future Rust/WASM or GPU core.

## Roadmap

Planned work is in [docs/roadmap.md](docs/roadmap.md): recomputing only what you changed, a multi-threaded tick, larger worlds, AI minds and richer lives.

## Contributing

Keep these rules when you change the simulation:

- Never use `Math.random()` in `src/sim`. Use `rnd(seed, entity, tick, purpose, k)` from `rng.ts`, and give each new kind of decision its own purpose id.
- Never import browser APIs into `src/sim`. It must run in Node.
- Run `npm test` and `npm run typecheck` before you open a pull request.

## License

[MIT](LICENSE)
