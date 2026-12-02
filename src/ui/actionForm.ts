/** Catalog actions in the page: a card's Actions menu, and the dialog that shows one action's costs and fields before it is confirmed.
 * Both persist across frames, so what the user entered survives updates. */
import { ACTIONS, type ActionType, type ContextTargets, type RawAction } from '../sim/actions.ts';
import type { ActionAvailability } from '../sim/inspect.ts';
import { actionCosts, buildRawAction, formFields, menuGroups, type FormField, type FormSources } from './forms.ts';
import { fmtInt } from './format.ts';

/** Where actions go: a raw action to the worker, or the reason one couldn't be built. */
export interface FormHandlers {
  act(raw: RawAction): void;
  refuse(message: string): void;
}

const DURATION = { once: 'Once', ongoing: 'Ongoing, until it ends', setting: 'Stays until you change it' } as const;

/** A new element with a class and text. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

function control(field: FormField): HTMLSelectElement | HTMLInputElement {
  if (field.kind === 'select') {
    const select = document.createElement('select');
    for (const o of field.options) select.add(new Option(o.label, o.value));
    return select;
  }
  const input = document.createElement('input');
  if (field.kind === 'number') {
    input.type = 'number';
    input.min = String(field.min);
    input.max = String(field.max);
    input.step = String(field.step);
    input.value = String(field.initial);
  } else {
    input.maxLength = field.maxLength;
    input.autocomplete = 'off';
  }
  return input;
}

/** The overlay for one action: description, hours, cost, fields, and Confirm / Cancel. One per page. */
export class ActionDialog {
  readonly el: HTMLDialogElement;
  private readonly handlers: FormHandlers;
  private readonly form: HTMLFormElement;
  private readonly title: HTMLElement;
  private readonly subject: HTMLElement;
  private readonly description: HTMLElement;
  private readonly facts: HTMLElement;
  private readonly fields: HTMLElement;
  private readonly why: HTMLElement;
  private readonly problem: HTMLElement;
  private readonly confirm: HTMLButtonElement;
  private owner: object | null = null;
  private type: ActionType | null = null;
  private targets: ContextTargets = {};
  private fieldsKey = '';
  private refreshed = false;
  private returnFocus: HTMLElement | null = null;

  constructor(handlers: FormHandlers) {
    this.handlers = handlers;
    this.el = el('dialog', 'action-dialog');
    this.form = el('form', 'dialog-body');
    this.title = el('h2');
    this.subject = el('p', 'muted dialog-subject');
    this.description = el('p', 'dialog-desc');
    this.facts = el('dl', 'kv dialog-facts');
    this.fields = el('div', 'dialog-fields');
    this.why = el('p', 'why');
    this.problem = el('p', 'why');
    const buttons = el('div', 'dialog-buttons');
    const cancel = el('button', '', 'Cancel');
    cancel.type = 'button';
    this.confirm = el('button', 'primary', 'Confirm');
    this.confirm.type = 'submit';
    buttons.append(cancel, this.confirm);
    this.form.append(this.title, this.subject, this.description, this.facts, this.fields, this.why, this.problem, buttons);
    this.el.append(this.form);
    document.body.append(this.el);

    cancel.addEventListener('click', () => this.close());
    // The form fills the dialog's box, so a click whose target is the dialog itself landed on the backdrop.
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.close();
    });
    // The close event arrives after close() returns; by then the dialog may already show another action.
    this.el.addEventListener('close', () => {
      if (!this.el.open) this.reset();
    });
    this.form.addEventListener('input', () => {
      this.problem.hidden = true;
      this.renderFacts();
    });
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!this.type || this.confirm.disabled) return;
      const raw = buildRawAction(this.type, this.targets, this.values());
      if (typeof raw === 'string') {
        this.problem.textContent = raw;
        this.problem.hidden = false;
        return;
      }
      this.handlers.act(raw);
      this.close();
    });
  }

  /** Opens the dialog for `type`, on behalf of the menu `owner` that keeps it refreshed. */
  open(owner: object, availability: ActionAvailability, subject: string, targets: ContextTargets, sources: FormSources, from: HTMLElement): void {
    const spec = ACTIONS[availability.type];
    this.owner = owner;
    this.type = availability.type;
    this.returnFocus = from;
    this.fieldsKey = '';
    this.fields.replaceChildren();
    this.title.textContent = spec.label;
    this.subject.textContent = subject;
    this.subject.hidden = !subject;
    this.description.textContent = spec.description;
    this.problem.hidden = true;
    this.refresh(owner, availability, targets, sources);
    this.el.showModal();
    const first = this.fields.querySelector<HTMLElement>('select, input');
    (first ?? (this.confirm.disabled ? null : this.confirm))?.focus();
  }

  /** Whether `owner` opened the dialog for `type` and it is still open. */
  shows(owner: object, type: ActionType): boolean {
    return this.el.open && this.owner === owner && this.type === type;
  }

  /** Whether `owner` opened the dialog and it is still open. */
  isOwnedBy(owner: object): boolean {
    return this.el.open && this.owner === owner;
  }

  /** Brings the open action up to date with this frame: fields from the sources, Confirm from its availability. */
  refresh(owner: object, availability: ActionAvailability, targets: ContextTargets, sources: FormSources): void {
    if (this.owner !== owner || this.type !== availability.type) return;
    this.refreshed = true;
    this.targets = targets;
    const fields = formFields(ACTIONS[availability.type], sources, targets);
    const key = JSON.stringify(fields);
    if (key !== this.fieldsKey) {
      this.fieldsKey = key;
      this.renderFields(fields);
    }
    this.confirm.disabled = availability.unavailable !== null;
    this.why.hidden = availability.unavailable === null;
    if (this.why.textContent !== availability.unavailable) this.why.textContent = availability.unavailable;
    this.renderFacts();
  }

  /** Call before rendering a frame; with endFrame, closes the dialog when no menu refreshed it (its card or row is gone). */
  startFrame(): void {
    this.refreshed = false;
  }

  endFrame(): void {
    if (this.el.open && !this.refreshed) this.close();
  }

  close(): void {
    if (this.el.open) this.el.close();
  }

  private reset(): void {
    this.owner = null;
    this.type = null;
    if (this.returnFocus?.isConnected) this.returnFocus.focus();
    this.returnFocus = null;
  }

  private values(): Record<string, string> {
    const values: Record<string, string> = {};
    for (const c of this.fields.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')) values[c.name] = c.value;
    return values;
  }

  private renderFacts(): void {
    if (!this.type) return;
    const spec = ACTIONS[this.type];
    const costs = actionCosts(spec, this.values());
    const money = [costs.now ? `$${fmtInt(costs.now)} now` : '', costs.perWeek ? `$${fmtInt(costs.perWeek)} a week` : ''].filter(Boolean);
    const rows: [string, string][] = [
      ['Time', costs.hoursPerWeek ? `${costs.hoursPerWeek} h/week` : 'None'],
      ['Cost', money.length ? money.join(' + ') : 'None'],
      ['Duration', DURATION[spec.duration]],
    ];
    const html = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    if (this.facts.innerHTML !== html) this.facts.innerHTML = html;
  }

  /** Rebuilds the fields, keeping each entered value that is still valid. */
  private renderFields(fields: FormField[]): void {
    const previous = this.values();
    this.fields.replaceChildren(
      ...fields.map((f) => {
        const c = control(f);
        c.name = f.name;
        const old = previous[f.name];
        if (old !== undefined && (f.kind !== 'select' || f.options.some((o) => o.value === old))) c.value = old;
        const label = el('label');
        label.append(el('span', '', f.label));
        if (f.kind === 'number') {
          const unit = el('span', 'unit');
          unit.append(c, f.unit);
          label.append(unit);
        } else label.append(c);
        return label;
      }),
    );
  }
}

/** A card's or row's Actions button and its list of the context's actions, grouped; unavailable ones are greyed out with their reason. */
export class ActionMenu {
  readonly el: HTMLElement;
  private readonly dialog: ActionDialog;
  private readonly button: HTMLButtonElement;
  private readonly list: HTMLElement;
  private readonly items = new Map<ActionType, HTMLButtonElement>();
  private layout = '';
  private key = '';
  private subject = '';
  private actions: ActionAvailability[] = [];
  private targets: ContextTargets = {};
  private sources: FormSources = { contacts: [], businesses: [] };

  constructor(dialog: ActionDialog, small = false) {
    this.dialog = dialog;
    this.el = el('div', 'menu');
    this.button = el('button', small ? 'menu-button small' : 'menu-button primary', 'Actions');
    this.button.type = 'button';
    this.button.setAttribute('aria-haspopup', 'menu');
    this.list = el('div', 'menu-list');
    this.list.popover = 'auto';
    this.list.setAttribute('role', 'menu');
    this.button.popoverTargetElement = this.list;
    this.el.append(this.button, this.list);

    // Hidden until placed, since its size is known only once it is shown.
    this.list.addEventListener('beforetoggle', (e) => {
      if (e instanceof ToggleEvent && e.newState === 'open') this.list.style.visibility = 'hidden';
    });
    this.list.addEventListener('toggle', (e) => {
      const open = e instanceof ToggleEvent && e.newState === 'open';
      this.button.setAttribute('aria-expanded', String(open));
      if (!open) return;
      this.place();
      this.list.style.visibility = '';
      this.focusable()[0]?.focus();
    });
    this.list.addEventListener('click', (e) => {
      const item = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-type]') : null;
      const a = item && this.actions.find((x) => x.type === item.dataset.type);
      if (!a || a.unavailable !== null) return;
      this.list.hidePopover();
      this.dialog.open(this, a, this.subject, this.targets, this.sources, this.button);
    });
    this.list.addEventListener('keydown', (e) => this.navigate(e));
  }

  /** Shows this frame's actions for the context named `key`; closes the dialog it opened when the context changed or the action is gone. */
  update(key: string, subject: string, actions: ActionAvailability[], targets: ContextTargets, sources: FormSources): void {
    if (key !== this.key && this.dialog.isOwnedBy(this)) this.dialog.close();
    this.key = key;
    this.subject = subject;
    this.actions = actions;
    this.targets = targets;
    this.sources = sources;
    this.el.hidden = actions.length === 0;
    if (this.el.hidden && this.list.matches(':popover-open')) this.list.hidePopover();

    const groups = menuGroups(actions);
    const layout = JSON.stringify(groups.map((g) => [g.label, g.items.map((i) => i.type)]));
    if (layout !== this.layout) {
      this.layout = layout;
      this.items.clear();
      this.list.replaceChildren(
        ...groups.map((g) => {
          const group = el('div', 'menu-group');
          group.setAttribute('role', 'group');
          group.setAttribute('aria-label', g.label);
          group.append(el('div', 'menu-heading', g.label));
          for (const i of g.items) {
            const item = el('button', 'menu-item');
            item.type = 'button';
            item.setAttribute('role', 'menuitem');
            item.dataset.type = i.type;
            item.append(el('span', 'menu-label', i.label), el('span', 'menu-why'));
            this.items.set(i.type, item);
            group.append(item);
          }
          return group;
        }),
      );
    }
    for (const g of groups) {
      for (const i of g.items) {
        const item = this.items.get(i.type);
        const why = item?.lastElementChild;
        if (!item || !(why instanceof HTMLElement)) continue;
        item.setAttribute('aria-disabled', String(i.unavailable !== null));
        why.hidden = i.unavailable === null;
        if (why.textContent !== i.unavailable) why.textContent = i.unavailable;
      }
    }

    if (!this.dialog.isOwnedBy(this)) return;
    const open = actions.find((a) => this.dialog.shows(this, a.type));
    if (open) this.dialog.refresh(this, open, targets, sources);
    else this.dialog.close();
  }

  private focusable(): HTMLButtonElement[] {
    return [...this.items.values()];
  }

  /** Below the button, its right edges aligned, or above it when there isn't room below. */
  private place(): void {
    const b = this.button.getBoundingClientRect();
    const width = this.list.offsetWidth;
    const height = this.list.offsetHeight;
    const below = b.bottom + 4;
    const top = below + height > window.innerHeight - 8 && b.top - 4 - height > 8 ? b.top - 4 - height : below;
    this.list.style.top = `${Math.max(8, top)}px`;
    this.list.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, b.right - width))}px`;
  }

  private navigate(e: KeyboardEvent): void {
    const items = this.focusable();
    const at = items.findIndex((i) => i === document.activeElement);
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
    if (to === null || items.length === 0) return;
    e.preventDefault();
    items[(to + items.length) % items.length].focus();
  }
}

// A menu list is placed once when it opens, so scrolling the page behind it closes it.
document.addEventListener(
  'scroll',
  (e) => {
    if (e.target instanceof Element && e.target.closest('.menu-list')) return;
    for (const list of document.querySelectorAll<HTMLElement>('.menu-list:popover-open')) list.hidePopover();
  },
  true,
);
