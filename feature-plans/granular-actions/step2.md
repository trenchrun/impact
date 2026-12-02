# Step 2: Picking targets: person card, neighbourhood panel, catalog forms

## Goal

You can browse the world while playing:
- the people you know, and from any person card the people they know;
- any neighbourhood, by clicking the map.

Each person and neighbourhood shows its state in the world with you and in the world without you. Action forms are generated from the catalog and placed on the card or row they apply to. Actions you can't take are shown disabled, with the reason. The hand-built action rows go away.

## Files affected

| File | Change |
|---|---|
| `src/sim/inspect.ts` (new) | `describePlayer`, `describePerson`, `describePlace`: the views' data, both worlds, capped lists, action availability |
| `src/sim/config.ts` | `PLACE_RESIDENT_LIMIT`, `PLACE_FIRM_LIMIT` |
| `src/protocol.ts` | `select` message; `selection` on frames; `PlayerView` and its row types move to `inspect.ts` and are re-exported |
| `src/worker.ts` | Keeps the current selection; puts `describePlayer` and the selection detail on every frame; clears the selection on `init` |
| `src/ui/forms.ts` (new) | Pure: `formFields` and `buildRawAction` |
| `src/ui/actionForm.ts` (new) | Renders one catalog action as a form from `formFields`; sends it through `buildRawAction` |
| `src/ui/panels.ts` (new) | Contacts list, commitments list, businesses list, person card, neighbourhood panel |
| `src/ui/main.ts` | Map click while playing selects a place; contact and person-card links select a person; renders `frame.selection`; the hand-built action wiring goes |
| `src/ui/map.ts` | Contacts drawn from `PlayerView.contacts`; a marker for the selected person or neighbourhood |
| `index.html` | Containers for the contacts list, commitments list and selection card; the hand-built action rows go |
| `src/ui/style.css` | Styles for the new lists and cards |
| `test/inspect.test.ts` (new) | `describePerson`, `describePlace`, `describePlayer` |
| `test/forms.test.ts` (new) | `formFields`, `buildRawAction` |
| `CLAUDE.md` | Architecture: add `inspect.ts`; list `forms.ts` among the pure `src/ui` helpers |

## Change surface

### Detail types (`inspect.ts`)

```ts
export interface ActionAvailability { type: ActionType; unavailable: string | null }
export interface LifeView { employed: boolean; wage: number; income: number; wealth: number; wellbeing: number; edu: number; holdsIdea: boolean }
export interface AreaStats { workingAge: number; employed: number; meanWealth: number; meanWellbeing: number }
export interface PersonRow { id: number; name: string; age: number; employed: boolean; wealth: number }
export interface ContactView extends PersonRow { x: number; y: number; wellbeing: number }
export interface FirmRow { id: number; wage: number; headcount: number; vacancies: number; owned: boolean; actions: ActionAvailability[] }
export interface BusinessView { id: number; cell: number; capacity: number; headcount: number; vacancies: number; revenue: number; wages: number; wage: number; actions: ActionAvailability[] }
export interface PersonDetail {
  kind: 'person'; id: number; name: string; age: number; x: number; y: number; cell: number;
  withYou: LifeView; withoutYou: LifeView | null; isContact: boolean; contacts: PersonRow[]; actions: ActionAvailability[];
}
export interface PlaceDetail {
  kind: 'place'; cell: number; x: number; y: number; residents: number;
  withYou: AreaStats; withoutYou: AreaStats | null; firms: FirmRow[]; neediest: PersonRow[]; actions: ActionAvailability[];
}
```

`PlayerView` keeps:
- `name`, `age`, `occupation`, `x`, `y`;
- `wealth`, `income`, `spend`, `given`;
- `idea`, `freeHours`, `commitments`.

Its other fields change:
- `friends` is replaced by `contacts: ContactView[]`;
- `businesses` becomes `BusinessView[]`;
- it gains `actions: ActionAvailability[]` for the self context.

### Functions (`inspect.ts`)

```ts
export function describePlayer(world: World): PlayerView | null
/** Throws RangeError for an index outside the population. */
export function describePerson(world: World, without: World | null, person: number): PersonDetail
export function describePlace(world: World, without: World | null, at: Point): PlaceDetail

const card = describePerson(world, without, 4711);
```

- `withoutYou` is `null` on both details before a character enters.
- `PersonDetail.contacts` lists the person's own ties (at most `MIN_TIES + MAX_EXTRA_TIES`), with their state in the world with you.
- `PlaceDetail`:
  - covers the economic cell `cellOf(at)`;
  - `firms` is that cell's firms with openings, highest wage first, at most `PLACE_FIRM_LIMIT`;
  - `neediest` is its working-age residents, unemployed first and then by savings ascending, at most `PLACE_RESIDENT_LIMIT`;
  - costs O(residents of the cell + firms in it).
- `actions` lists every catalog action of the matching context, each with `whyUnavailable` for these targets. Rows (firms, businesses) carry their own.
- No list grows with the population, so frame size stays bounded.

### Tuning constants (`config.ts`)

| Name | Unit | Value | Reason |
|---|---|---|---|
| `PLACE_RESIDENT_LIMIT` | people | 30 | Fits the panel without scrolling far, and keeps the frame small |
| `PLACE_FIRM_LIMIT` | firms | 10 | Same |

### Worker messages (`protocol.ts`)

```ts
export type Selection = { kind: 'person'; person: number } | { kind: 'place'; x: number; y: number };
// ToWorker: | { type: 'select'; selection: Selection | null }
// frame:    selection: PersonDetail | PlaceDetail | null
```

The worker rebuilds the selection detail on every frame, so an open card follows the simulation.

### Forms (`forms.ts`, pure)

```ts
export type FormField =
  | { name: string; label: string; kind: 'select'; options: { value: string; label: string }[] }
  | { name: string; label: string; kind: 'number'; min: number; max: number; step: number; unit: string }
  | { name: string; label: string; kind: 'text'; maxLength: number };
export interface FormSources { contacts: { id: number; name: string }[]; businesses: { id: number; label: string }[] }

/** Fields the user fills in; params whose source is the context are left out. */
export function formFields(spec: ActionSpec<PlayerAction>, sources: FormSources): FormField[]
/** Assembles a raw action from the context targets and the entered values, or says which field is missing. */
export function buildRawAction(type: ActionType, targets: ContextTargets, values: Record<string, string>): RawAction | string

const raw = buildRawAction('donate', {}, { amount: '2000' });
```

- Money params become a select over their presets.
- Choice params become a select over their options.
- Person params with source `contacts` become a select over your contacts; firm params with source `ownedFirms`, a select over your businesses.
- Values are converted to the param's type (numbers, or `Point` from the targets). The sim still validates everything.

### Views

| View | Inputs | States |
|---|---|---|
| You card | `PlayerView` | Stats including free time; a form for every self-context action. An unavailable action shows its form disabled, with the reason. |
| Commitments list | `PlayerView.commitments` | Empty: "No ongoing commitments". Otherwise one row per commitment (label, detail, h/week, $/day) with an End button (`endCommitment`). |
| Businesses list | `PlayerView.businesses` | Empty: "None yet". Otherwise one row per business, with its business-context forms. |
| People you know | `PlayerView.contacts` | A list of name, age, job status and savings. Clicking selects the person. |
| Selection card | `frame.selection` | Nothing selected: a hint to click a person or the map. Person: with-you and without-you columns (job, wage, savings, wellbeing, education, idea), differences highlighted, their contacts as links, person-context forms. Place: area stats in both worlds, firms with openings (with their firm-context forms), neediest residents as links, place-context forms. |
| Map | contacts, selection | Contact lines and dots as now; a ring on the selected person, or an outline on the selected cell |

- While creating a character, a map click still sets your home.
- The selection exists only while playing.

## Verification

Tests in `test/inspect.test.ts`:
- Before entering, `describePerson` gives `withoutYou` null. After a hand-made change to a person's savings in the factual world, `withYou.wealth` differs from `withoutYou.wealth`.
- Right after entering, `isContact` is true for each contact and false for a non-contact.
- `contacts` has as many rows as the person has ties.
- `describePlace` on a cell with more working-age residents than `PLACE_RESIDENT_LIMIT` returns exactly the limit, every unemployed resident before every employed one.
- Its `firms` all have openings.
- With no player, `withYou` equals `withoutYou` for the clone.
- An action whose precondition fails (for example, `promoteIdea` without an idea) carries a reason; the others carry null.
- `describePerson` throws `RangeError` for `n`.

Tests in `test/forms.test.ts`:
- `formFields` leaves out context-sourced params.
- It turns a contacts-sourced person into a select over the given contacts, and money into a select over its presets.
- `buildRawAction` merges the context targets with the converted values.
- It reports a missing field by name.

Screenshots (`npm run dev`, default 1M world, light and dark mode):
- the You card with its generated forms, including one disabled with its reason;
- an empty commitments list, and one with promotion active;
- a person card for a contact, and for a stranger reached through the neighbourhood list;
- a neighbourhood panel in a city centre;
- the map with the selection marker.

Timing: in a scratchpad script on the 1M world, `describePlace` for the most populated cell runs in under 5 ms.

## Left for later

- Each group's actions (steps 3–6) appear in these views through the catalog, without new view code. Step 6 adds introductions to the person card.
