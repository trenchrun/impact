/** The lists on the You card (people you know, commitments, businesses) and the selection card for a person or a neighborhood.
 * Rows are reused across frames and updated in place, so a click is never lost to a re-render. */
import type { Selection } from '../protocol.ts';
import type { CommitmentView } from '../sim/commitments.ts';
import { WEALTH_EPS, WELLBEING_EPS } from '../sim/config.ts';
import type { AreaStats, BusinessView, ContactView, FirmRow, LifeView, PersonDetail, PersonRow, PlaceDetail } from '../sim/inspect.ts';
import { ActionMenu, el, type ActionDialog, type FormHandlers } from './actionForm.ts';
import { buildRawAction, businessLabel, type FormSources } from './forms.ts';
import { fmtEdu, fmtInt, fmtJob, fmtMoney } from './format.ts';

/** What the panels ask of the page: send actions through its dialog, select a person or place, and name a location. */
export interface PanelHandlers extends FormHandlers {
  dialog: ActionDialog;
  select(selection: Selection | null): void;
  placeName(x: number, y: number): string;
}

type Tone = 'good' | 'bad' | 'changed' | null;

interface CompareRow {
  label: string;
  withYou: string;
  withoutYou: string;
  tone: Tone;
}

function part(root: Element, selector: string): HTMLElement {
  const found = root.querySelector(selector);
  if (!(found instanceof HTMLElement)) throw new Error(`Missing ${selector}`);
  return found;
}

function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

function setTone(e: HTMLElement, tone: Tone): void {
  for (const t of ['good', 'bad', 'changed'] as const) e.classList.toggle(t, tone === t);
}

/** Makes `list` hold one row per item, reusing rows by position; shows `empty` when there are no items. */
function syncRows<T>(
  list: HTMLElement,
  items: readonly T[],
  empty: string,
  build: () => HTMLElement,
  fill: (row: HTMLElement, item: T, index: number) => void,
): void {
  if (items.length === 0) {
    if (list.dataset.empty !== empty) {
      list.replaceChildren(el('li', 'muted', empty));
      list.dataset.empty = empty;
    }
    return;
  }
  if (list.dataset.empty !== undefined) {
    list.replaceChildren();
    delete list.dataset.empty;
  }
  while (list.children.length > items.length) list.lastElementChild?.remove();
  while (list.children.length < items.length) list.append(build());
  items.forEach((item, i) => {
    const row = list.children[i];
    if (row instanceof HTMLElement) fill(row, item, i);
  });
}

/** Where a value differs between the worlds by more than `eps`: good or bad when `better` gives a direction. */
function tone(withYou: number, withoutYou: number | undefined, eps: number, better: 1 | 0): Tone {
  if (withoutYou === undefined) return null;
  const d = withYou - withoutYou;
  if (d <= eps && d >= -eps) return null;
  return better === 0 ? 'changed' : d > 0 ? 'good' : 'bad';
}

const dollars = (v: number) => `$${fmtInt(v)}`;
const perDay = (v: number) => `${dollars(v)}/day`;

function lifeRows(age: number, a: LifeView, b: LifeView | null): CompareRow[] {
  const row = (label: string, show: (l: LifeView) => string, t: Tone): CompareRow => ({
    label,
    withYou: show(a),
    withoutYou: b ? show(b) : '—',
    tone: t,
  });
  return [
    row('Job', (l) => fmtJob(age, l.employed), tone(Number(a.employed), b ? Number(b.employed) : undefined, 0, 1)),
    row('Wage', (l) => (l.employed ? perDay(l.wage) : '—'), tone(a.wage, b?.wage, 0.5, 1)),
    row('Income', (l) => perDay(l.income), tone(a.income, b?.income, 0.5, 1)),
    row('Savings', (l) => dollars(l.wealth), tone(a.wealth, b?.wealth, WEALTH_EPS, 1)),
    row('Wellbeing', (l) => l.wellbeing.toFixed(3), tone(a.wellbeing, b?.wellbeing, WELLBEING_EPS, 1)),
    row('Education', (l) => fmtEdu(l.edu), tone(a.edu, b?.edu, 0, 1)),
    row('Holds your idea', (l) => (l.holdsIdea ? 'Yes' : 'No'), tone(Number(a.holdsIdea), b ? Number(b.holdsIdea) : undefined, 0, 0)),
  ];
}

function areaRows(a: AreaStats, b: AreaStats | null): CompareRow[] {
  const row = (label: string, show: (s: AreaStats) => string, t: Tone): CompareRow => ({
    label,
    withYou: show(a),
    withoutYou: b ? show(b) : '—',
    tone: t,
  });
  return [
    row('Working age', (s) => fmtInt(s.workingAge), null),
    row('Employed', (s) => fmtInt(s.employed), tone(a.employed, b?.employed, 0, 1)),
    row('Average savings', (s) => dollars(s.meanWealth), tone(a.meanWealth, b?.meanWealth, 0.5, 1)),
    row('Average wellbeing', (s) => s.meanWellbeing.toFixed(3), tone(a.meanWellbeing, b?.meanWellbeing, WELLBEING_EPS / 2, 1)),
  ];
}

function compareRow(): HTMLElement {
  const tr = el('tr');
  tr.append(el('th'), el('td', 'with'), el('td', 'without'));
  return tr;
}

function fillCompare(tr: HTMLElement, r: CompareRow): void {
  setText(part(tr, 'th'), r.label);
  const withYou = part(tr, '.with');
  setText(withYou, r.withYou);
  setTone(withYou, r.tone);
  setText(part(tr, '.without'), r.withoutYou);
}

function personRow(): HTMLElement {
  const li = el('li');
  const button = el('button', 'person');
  button.type = 'button';
  button.append(el('span', 'name'), el('span', 'meta'));
  li.append(button);
  return li;
}

function fillPerson(row: HTMLElement, p: PersonRow, selected: number | null, close = false): void {
  const button = part(row, 'button');
  button.dataset.person = String(p.id);
  button.toggleAttribute('aria-current', p.id === selected);
  button.classList.toggle('close-friend', close);
  if (close) button.title = 'Close friend';
  else button.removeAttribute('title');
  setText(part(row, '.name'), p.name);
  setText(part(row, '.meta'), `${p.age} · ${fmtJob(p.age, p.employed)} · ${fmtMoney(p.wealth)}`);
}

/** Selects the person whose row is clicked anywhere inside `container`. */
export function wirePersonLinks(container: HTMLElement, handlers: PanelHandlers): void {
  container.addEventListener('click', (e) => {
    const link = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-person]') : null;
    if (link?.dataset.person) handlers.select({ kind: 'person', person: Number(link.dataset.person) });
  });
}

/** The people you know, the selected one and close friends marked. */
export function renderContacts(list: HTMLElement, contacts: ContactView[], selected: number | null): void {
  syncRows(list, contacts, 'You do not know anyone yet.', personRow, (row, c) => fillPerson(row, c, selected, c.close));
}

/** Ends the commitment whose End button is clicked inside `list`. */
export function wireCommitments(list: HTMLElement, handlers: PanelHandlers): void {
  list.addEventListener('click', (e) => {
    const button = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-commitment]') : null;
    if (!button?.dataset.commitment) return;
    const raw = buildRawAction('endCommitment', { commitment: Number(button.dataset.commitment) }, {});
    if (typeof raw === 'string') handlers.refuse(raw);
    else handlers.act(raw);
  });
}

function commitmentRow(): HTMLElement {
  const li = el('li', 'commitment');
  const text = el('div');
  text.append(el('strong', 'label'), el('span', 'detail muted'), el('span', 'cost muted'));
  const end = el('button', 'end', 'End');
  end.type = 'button';
  li.append(text, end);
  return li;
}

/** Your ongoing commitments, each with an End button; one in a neighborhood is named with `cellName`. */
export function renderCommitments(list: HTMLElement, commitments: CommitmentView[], cellName: (cell: number) => string): void {
  syncRows(list, commitments, 'No ongoing commitments', commitmentRow, (row, c) => {
    setText(part(row, '.label'), c.cell === null ? c.label : `${c.label} in ${cellName(c.cell)}`);
    setText(part(row, '.detail'), c.detail);
    setText(part(row, '.cost'), `${c.hoursPerWeek} h/week · ${perDay(c.costPerDay)}`);
    part(row, '.end').dataset.commitment = String(c.id);
  });
}

const rowMenus = new WeakMap<HTMLElement, ActionMenu>();

/** A list row whose head holds a title, details and the row's own Actions menu. */
function menuRow(className: string, dialog: ActionDialog, details: HTMLElement): HTMLElement {
  const li = el('li', className);
  const head = el('div', 'row-head');
  const text = el('div');
  text.append(el('strong', 'title'), details);
  const menu = new ActionMenu(dialog, true);
  rowMenus.set(li, menu);
  head.append(text, menu.el);
  li.append(head);
  return li;
}

function menuOf(row: HTMLElement): ActionMenu {
  const menu = rowMenus.get(row);
  if (!menu) throw new Error('A row without its Actions menu');
  return menu;
}

/** The businesses you run, each with its own Actions menu. */
export function renderBusinesses(list: HTMLElement, businesses: BusinessView[], sources: FormSources, handlers: PanelHandlers): void {
  const build = () => {
    const li = menuRow('business', handlers.dialog, el('span', 'staff'));
    const money = el('div', 'muted');
    money.append(el('span', 'revenue'), ' · profit ', el('span', 'profit'), el('span', 'wage'));
    li.append(money);
    return li;
  };
  syncRows(list, businesses, 'None yet.', build, (row, b, i) => {
    const profit = b.revenue - b.wages;
    setText(part(row, '.title'), businessLabel(i));
    setText(part(row, '.staff'), `: ${b.headcount}/${b.capacity} workers${b.vacancies ? `, ${b.vacancies} open` : ''}`);
    setText(part(row, '.revenue'), `Revenue ${fmtMoney(b.revenue)}/day`);
    const p = part(row, '.profit');
    setText(p, `${fmtMoney(profit, true)}/day`);
    setTone(p, profit >= 0 ? 'good' : 'bad');
    setText(part(row, '.wage'), ` · wage ${perDay(b.wage)}`);
    menuOf(row).update(`business:${b.id}`, businessLabel(i), b.actions, { firm: b.id, cell: b.cell }, sources);
  });
}

const HEAD = `<div class="card-head"><h2 class="title"></h2><div class="head-tools">
<button type="button" class="close" data-close aria-label="Close">×</button></div></div>
<p class="muted meta"></p>
<table class="compare"><thead><tr><th></th><th>With you</th><th>Without you</th></tr></thead><tbody></tbody></table>`;

const SKELETON = {
  none: `<h2>Look around</h2><p class="muted">Click someone you know, or anywhere on the map, to compare their life with you and without you.</p>`,
  person: `${HEAD}<div class="intros" hidden><h3>Introduced to <span class="intro-count"></span></h3><ul class="list people links intro-list"></ul></div>
<h3>Their contacts <span class="count"></span></h3><ul class="list people links tie-list"></ul>`,
  place: `${HEAD}<h3>Firms with openings</h3><ul class="list firms"></ul><h3>Neediest residents</h3><ul class="list people links"></ul>`,
};

/** The card for the selected person or neighborhood, or a hint when nothing is selected. */
export class SelectionCard {
  private readonly el: HTMLElement;
  private readonly handlers: PanelHandlers;
  private kind: keyof typeof SKELETON | null = null;
  private menu: ActionMenu | null = null;

  constructor(el: HTMLElement, handlers: PanelHandlers) {
    this.el = el;
    this.handlers = handlers;
    wirePersonLinks(el, handlers);
    el.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('[data-close]')) handlers.select(null);
    });
  }

  update(detail: PersonDetail | PlaceDetail | null, sources: FormSources): void {
    const kind = detail ? detail.kind : 'none';
    if (kind !== this.kind) {
      this.kind = kind;
      this.el.innerHTML = SKELETON[kind];
      this.menu = kind === 'none' ? null : new ActionMenu(this.handlers.dialog);
      if (this.menu) part(this.el, '.head-tools').prepend(this.menu.el);
    }
    if (detail?.kind === 'person') this.renderPerson(detail, sources);
    else if (detail?.kind === 'place') this.renderPlace(detail, sources);
  }

  private renderPerson(d: PersonDetail, sources: FormSources): void {
    setText(part(this.el, '.title'), d.name);
    const known = d.isContact ? 'You know them' : "You don't know them";
    setText(part(this.el, '.meta'), `${d.age} · lives in ${this.handlers.placeName(d.x, d.y)} · ${known}`);
    syncRows(part(this.el, 'tbody'), lifeRows(d.age, d.withYou, d.withoutYou), '', compareRow, fillCompare);
    this.menu?.update(`person:${d.id}`, d.name, d.actions, { person: d.id }, sources);
    part(this.el, '.intros').hidden = d.introducedTo.length === 0;
    setText(part(this.el, '.intro-count'), `(${d.introducedTo.length})`);
    syncRows(part(this.el, '.intro-list'), d.introducedTo, '', personRow, (row, p) => fillPerson(row, p, null));
    setText(part(this.el, '.count'), `(${d.contacts.length})`);
    syncRows(part(this.el, '.tie-list'), d.contacts, 'They know nobody.', personRow, (row, p) => fillPerson(row, p, null));
  }

  private renderPlace(d: PlaceDetail, sources: FormSources): void {
    const name = `Neighborhood in ${this.handlers.placeName(d.x, d.y)}`;
    setText(part(this.el, '.title'), name);
    setText(part(this.el, '.meta'), `${fmtInt(d.residents)} residents`);
    syncRows(part(this.el, 'tbody'), areaRows(d.withYou, d.withoutYou), '', compareRow, fillCompare);
    this.menu?.update(`place:${d.cell}`, name, d.actions, { cell: d.cell, place: { x: d.x, y: d.y } }, sources);
    syncRows(part(this.el, '.firms'), d.firms, 'No openings right now.', () => this.firmRow(), (row, f) => this.fillFirm(row, f, d.cell, sources));
    syncRows(part(this.el, '.links'), d.neediest, 'Nobody of working age lives here.', personRow, (row, p) => fillPerson(row, p, null));
  }

  private firmRow(): HTMLElement {
    return menuRow('firm', this.handlers.dialog, el('span', 'muted info'));
  }

  private fillFirm(row: HTMLElement, f: FirmRow, cell: number, sources: FormSources): void {
    setText(part(row, '.title'), `Firm ${f.id}${f.owned ? ' (yours)' : f.youWorkHere ? ' (you work here)' : ''}`);
    setText(part(row, '.info'), ` · pays ${perDay(f.wage)} · ${f.vacancies} open · ${f.headcount} staff`);
    menuOf(row).update(`firm:${f.id}`, `Firm ${f.id}`, f.actions, { firm: f.id, cell }, sources);
  }
}
