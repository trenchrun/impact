import { describe, expect, it } from 'vitest';
import { ACTIONS, parseAction, type ActionSpec, type PlayerAction } from '../src/sim/actions.ts';
import { BUSINESS_HOURS } from '../src/sim/config.ts';
import type { ActionAvailability } from '../src/sim/inspect.ts';
import { actionCosts, buildRawAction, formFields, menuGroups, type FormSources } from '../src/ui/forms.ts';

const sources: FormSources = {
  contacts: [
    { id: 12, name: 'Ada Kari' },
    { id: 340, name: 'Ben Velo' },
  ],
  businesses: [{ id: 7, label: 'Business 1' }],
};

const spec: ActionSpec<PlayerAction> = {
  label: 'Test action',
  description: 'For tests.',
  context: 'person',
  duration: 'once',
  hoursPerWeek: 0,
  params: {
    person: { kind: 'person', label: 'Person', source: 'context' },
    friend: { kind: 'person', label: 'Friend', source: 'contacts' },
    business: { kind: 'firm', label: 'Business', source: 'ownedFirms' },
    cell: { kind: 'cell', label: 'Neighborhood' },
    amount: { kind: 'money', label: 'Amount', presets: [100, 250], spend: 'now' },
    level: { kind: 'choice', label: 'Level', options: [{ value: 'low', label: 'Low' }, { value: 'high', label: 'High' }] },
    hours: { kind: 'number', label: 'Hours', min: 1, max: 10, step: 1, unit: 'h/week' },
    note: { kind: 'text', label: 'Note', maxLength: 40 },
  },
  unavailable: () => null,
};

describe('formFields', () => {
  it('leaves out the params whose value comes from the context', () => {
    expect(formFields(spec, sources).map((f) => f.name)).toEqual(['friend', 'business', 'amount', 'level', 'hours', 'note']);
    expect(formFields(ACTIONS.endCommitment, sources)).toEqual([]);
  });

  it('turns a person picked from your contacts into a select over them', () => {
    const friend = formFields(spec, sources).find((f) => f.name === 'friend');
    expect(friend).toEqual({
      name: 'friend',
      label: 'Friend',
      kind: 'select',
      options: [
        { value: '12', label: 'Ada Kari' },
        { value: '340', label: 'Ben Velo' },
      ],
    });
  });

  it('leaves the person the form is about out of a select over your contacts', () => {
    const friend = formFields(spec, sources, { person: 12 }).find((f) => f.name === 'friend');
    expect(friend?.kind === 'select' && friend.options).toEqual([{ value: '340', label: 'Ben Velo' }]);
  });

  it('starts a number field at its initial value, or at its minimum without one', () => {
    const start = (s: ActionSpec<PlayerAction>) => formFields(s, sources).find((f) => f.name === 'hours');
    expect(start(spec)).toMatchObject({ kind: 'number', initial: 1 });
    const hours = { kind: 'number', label: 'Hours', min: 1, max: 10, step: 1, unit: 'h/week', initial: 4 } as const;
    expect(start({ ...spec, params: { hours } })).toMatchObject({ kind: 'number', initial: 4 });
  });

  it('turns money into a select over its presets, and a business into a select over yours', () => {
    const fields = formFields(spec, sources);
    const amount = fields.find((f) => f.name === 'amount');
    expect(amount?.kind === 'select' && amount.options.map((o) => o.value)).toEqual(['100', '250']);
    const business = fields.find((f) => f.name === 'business');
    expect(business?.kind === 'select' && business.options).toEqual([{ value: '7', label: 'Business 1' }]);
  });
});

describe('buildRawAction', () => {
  it('fills context params from the targets and converts entered values to their types', () => {
    expect(buildRawAction('endCommitment', { commitment: 3 }, {})).toEqual({ type: 'endCommitment', id: 3 });
    expect(buildRawAction('giveToContacts', {}, { amount: '2000', who: 'poorest' })).toEqual({ type: 'giveToContacts', amount: 2000, who: 'poorest' });
    expect(buildRawAction('shareIdea', {}, { text: 'Plant trees', other: 'x' })).toEqual({ type: 'shareIdea', text: 'Plant trees' });
  });

  it('builds actions that parse', () => {
    const raw = buildRawAction('startBusiness', { cell: 70 }, { investment: '25000', wageLevel: 'market' });
    expect(typeof raw === 'string' ? raw : parseAction(raw)).toEqual({ type: 'startBusiness', cell: 70, investment: 25_000, wageLevel: 'market' });
  });

  it('reports a missing field by name', () => {
    expect(buildRawAction('giveToContacts', {}, { who: 'poorest' })).toEqual(expect.stringMatching(/amount/i));
    expect(buildRawAction('giveToContacts', {}, { amount: '', who: 'poorest' })).toEqual(expect.stringMatching(/amount/i));
    expect(buildRawAction('endCommitment', {}, {})).toEqual(expect.stringMatching(/commitment/i));
  });
});

describe('menuGroups', () => {
  const actions: ActionAvailability[] = [
    { type: 'makeFriends', unavailable: null },
    { type: 'promoteIdea', unavailable: 'Share an idea first.' },
    { type: 'startBusiness', unavailable: null },
    { type: 'shareIdea', unavailable: null },
    { type: 'giveToContacts', unavailable: null },
  ];

  it('lists every action once, keeping an unavailable one with its reason', () => {
    const items = menuGroups(actions).flatMap((g) => g.items);
    expect(items.map((i) => i.type).sort()).toEqual(actions.map((a) => a.type).sort());
    expect(items.find((i) => i.type === 'promoteIdea')?.unavailable).toBe('Share an idea first.');
    expect(items.every((i) => i.label.length > 0)).toBe(true);
  });

  it('puts actions of one category in one group, in an order that does not depend on the input order', () => {
    const groups = menuGroups(actions);
    const ideas = groups.find((g) => g.items.some((i) => i.type === 'shareIdea'));
    expect(ideas?.items.map((i) => i.type)).toContain('promoteIdea');
    expect(menuGroups([...actions].reverse())).toEqual(groups);
  });

  it('leaves out empty groups', () => {
    expect(menuGroups([])).toEqual([]);
    expect(menuGroups([{ type: 'endCommitment', unavailable: null }])).toHaveLength(1);
  });
});

describe('actionCosts', () => {
  it('takes the weekly hours from the catalog and the money from the entered amount', () => {
    expect(actionCosts(ACTIONS.startBusiness, { investment: '25000' })).toEqual({ hoursPerWeek: BUSINESS_HOURS, now: 25_000, perWeek: 0 });
    expect(actionCosts(ACTIONS.makeFriends, {})).toEqual({ hoursPerWeek: 0, now: 0, perWeek: 0 });
  });

  it('separates money paid now from money paid every week', () => {
    const weekly: ActionSpec<PlayerAction> = {
      ...spec,
      params: { amount: { kind: 'money', label: 'Amount', presets: [50], spend: 'perWeek' } },
    };
    expect(actionCosts(weekly, { amount: '50' })).toEqual({ hoursPerWeek: 0, now: 0, perWeek: 50 });
    expect(actionCosts(spec, { amount: '250' })).toEqual({ hoursPerWeek: 0, now: 250, perWeek: 0 });
  });

  it("adds an action's fixed costs to what the entered values cost", () => {
    expect(actionCosts({ ...spec, cost: { now: 100 } }, { amount: '250' })).toEqual({ hoursPerWeek: 0, now: 350, perWeek: 0 });
    expect(actionCosts({ ...spec, params: {}, cost: { perWeek: 700 } }, {})).toEqual({ hoursPerWeek: 0, now: 0, perWeek: 700 });
  });
});
