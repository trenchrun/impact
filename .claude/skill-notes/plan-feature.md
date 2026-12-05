### Operating mode

- Out of bounds besides code, tests, scripts and configs: `index.html` and `package.json`.
- `npm run build` is out; `npm test`, `npm run typecheck` and `npm run bench` are fine.
- Experiments are scripts in the scratchpad that import `src/sim` by absolute path and run with `node`. They are the best way to settle how the model behaves (a rule's effect over a simulated year, a tick's cost at 1M people) before planning around it.

### Phase 2: Research

- Questions: which tick phases and state the feature touches, and which model or browser API it relies on.
- Constraints: the measurable-impact rules, the performance budget, the worker protocol, the pure-module split.
- Sources:
  - models from the agent-based modeling, economics or social-science literature, when the feature adds a model: cite the source and the parameters it gives;
  - web platform APIs the project doesn't use yet: their specifications and MDN.
- Versions: from `package.json`, `package-lock.json` and the installed toolchain (`node --version`, `npx tsc --version`, `npx vite --version`).
- Prior art: other agent-based simulations and simulation games.

### Phase 4: Write the plan summary

- Risk & rollback includes the measurable-impact rules, the performance budget, and the world each existing seed produces.

### Phase 5: Write the plan steps

- View states are checked on screenshots, and the step names the states and the URL parameters that show them. A step that touches the tick or the state layout states the bench numbers it must stay within.
- Change surface, besides the general kinds (a worker message is an interface between components):

  | Kind of change | Specify | Do not specify |
  |---|---|---|
  | Type / data model (a state array, an interface) | the declaration, the element type and unit, and whether it is static (`Population`) or dynamic (`WorldState`) | how it gets populated |
  | Simulation rule (a tick phase) | what it reads, what it writes, its place in the tick order, its purpose ids, and how it keeps the measurable-impact rules | the loop |
  | Tuning constant | name, unit, value, and the source or reasoning behind the value: the value is the decision | — |
  | Stored preferences (`localStorage`, URL parameters) | the keys and value shapes, and what happens to older values and links | migration code |
  | Build, deploy, CI | which setting or behaviour must change, and why | file contents — except where one specific value *is* the decision (e.g. the Node version) |

### Definition of done

- [ ] Every external dependency (package, tool, API, model source) is named with a version or citation and a reason
- [ ] Risk & rollback covers the measurable-impact rules, the performance budget and existing seeds
