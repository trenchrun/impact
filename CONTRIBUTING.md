# Contributing to Impact

Pull requests are welcome, the maintainer's own included: every change reaches `main` through one. For a large change or a new feature, opening an issue first is recommended, to agree on the approach before you build it, but not required.

Report bugs, request features and ask questions through the [issue forms](https://github.com/trenchrun/impact/issues/new/choose), and share ideas in [Discussions](https://github.com/trenchrun/impact/discussions). Report a vulnerability privately, as [SECURITY.md](SECURITY.md) describes.

## Setup

Impact needs Node 22.18 or later.

```sh
npm install
npm run dev                    # the app, at the URL Vite prints; ?people=<n>&seed=<n> picks the world
npm test                       # the tests
npm run typecheck              # type-check everything
npm run build                  # production build into dist/
npm run bench -- 1000000 90    # headless benchmark: people, days
```

## Project rules

[`CLAUDE.md`](CLAUDE.md) records the architecture and all its rules. These are the ones a change meets most often:

- **Impact stays measurable:** no `Math.random()` in `src/sim`. Every draw is `rnd(seed, entity, tick, purpose, k)`, and a new kind of decision gets its own purpose id. Nothing world-wide feeds back into individual decisions: effects travel through ties and local cells, one hop per day. A world without a player produces zero impact. ([Architecture](CLAUDE.md#architecture))
- **Scale:** state is one typed array per attribute, a tick costs O(people × ties), and 1M people stay at about 150 ms per simulated day for both worlds together. ([Architecture](CLAUDE.md#architecture))
- **Runs anywhere:** `src/sim` uses no DOM and no Node-only APIs, and code uses erasable TypeScript syntax only, so Node runs it without a build. ([Architecture](CLAUDE.md#architecture))
- **No dependencies, no network:** no runtime dependencies, and the page loads nothing from other origins and sends nothing anywhere. ([Architecture](CLAUDE.md#architecture))
- **Seeds:** a change to a generation rule or a purpose id changes the world every seed produces, which breaks shared `?seed=` links. The pull request says so. ([Architecture](CLAUDE.md#architecture))
- **Tests first:** write the failing test, then the code. Tests assert directions and bounds, not tuned values. Never weaken, skip or delete a test to make a change pass. ([Guidelines](CLAUDE.md#guidelines))
- **Strict TypeScript:** never loosen `tsconfig.json`, or get around an error with `any`, `as unknown as`, `@ts-ignore` or `@ts-expect-error`. ([Guidelines](CLAUDE.md#guidelines))
- **No silent failures:** a worker error reaches the page as a visible error, and an action that can't happen says why. ([Guidelines](CLAUDE.md#guidelines))

## Review and merge

- CI runs the tests and the build on every pull request, and must be green.
- The maintainer reviews and squash-merges, so the pull request's title becomes the commit's subject.
- The maintainer decides what fits the project's scope.

## AI-assisted contributions

They're welcome. You understand and stand behind every line you submit, and the pull request says which tool helped. [`CLAUDE.md`](CLAUDE.md) gives Claude Code the project's rules.

## Plans

[`feature-plans/`](feature-plans/README.md) holds the maintainer's design records. A pull request doesn't need one.

## Licensing

Contributions are licensed under the project's [MIT license](LICENSE). There is no CLA and no sign-off.

## Deploys

Merging to `main` is the release: once the tests and the build pass, the workflow publishes the site to [trenchrun.github.io/impact](https://trenchrun.github.io/impact/).

## Roles

Impact has one maintainer, [@trenchrun](https://github.com/trenchrun), who triages issues and reviews and merges pull requests. Others may be invited to triage or maintain later.

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
