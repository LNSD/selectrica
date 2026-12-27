/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { dateDelay } from '../../src/app/request-state/list-view';
import { json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { openTeamView, press, record } from './helpers';
import { navigation } from './render-app';
import { signedIn } from './signed-in';

const skills = '/api/skills';
const agents = '/api/agents';
const phone = controlledPhone(new Date(2026, 11, 21, 9, 41));

/** A skill as the server lists it. Its ID is never its name, so one shown for the other is seen. */
const skill = (name: string, over: object = {}) => ({
  id: `id-${name}`,
  workspace_id: 'a',
  name,
  description: '',
  config: {},
  updated_at: new Date(2026, 11, 18, 10).toISOString(),
  ...over,
});
/** An agent that has the skills `on`, and `off` turned off. Its ID is never its name either. */
const agent = (name: string, on: ReadonlyArray<string>, off: ReadonlyArray<string> = []) => ({
  id: `id-${name}`,
  workspace_id: 'a',
  name,
  status: 'idle',
  runtime_bound: true,
  skills: [
    ...on.map((its) => ({ id: `id-${its}`, name: its, enabled: true })),
    ...off.map((its) => ({ id: `id-${its}`, name: its, enabled: false })),
  ],
});

const commit = skill('commit', {
  description: 'Write and validate\ncommit messages.',
  config: { origin: { type: 'github', source_url: 'https://github.test/skills' } },
});
const dispatch = skill('dispatch', { description: 'Work out the next move.' });
const notes = skill('scratch-notes');

const answer = (path: string, list: ReadonlyArray<unknown>) =>
  phone.answer(path, () => json(200, list));
const refuse = (path: string, status: number) => phone.answer(path, () => json(status, {}));
const routes = () => navigation.getRootState()?.routes.map(({ name }) => name);
const cards = () =>
  screen.queryAllByTestId(/^skill /).map(({ props }) => props.accessibilityLabel as string);
const rows = () =>
  screen.queryAllByTestId(/^agent /).map(({ props }) => (props.testID as string).slice(6));
const date = () => screen.queryByText(/^Updated \d\d:/);
const line = () => screen.getByRole('button', { name: /^Skills/ }).props.accessibilityLabel;
const buttons = () =>
  screen.getAllByRole('button').map(({ props }) => props.accessibilityLabel as string);

const open = async () => {
  await phone.start();
  await phone.pass('1 second');
  await openTeamView(/^Skills/);
};
const opened = async (name: RegExp) => {
  await open();
  await press(name);
};
/** The app after an event says that something about a skill changed. */
const changed = async (kind: string) => {
  await phone.event(kind);
  await phone.pass('1 second');
};

beforeEach(async () => {
  await signedIn();
  answer('/api/workspaces', [{ id: 'a', name: 'Acme', slug: 'acme' }]);
  answer(skills, [commit, dispatch, notes]);
  answer(agents, [
    agent('Watchdog', ['commit']),
    agent('Scout', [], ['commit']),
    agent('Chief', ['commit']),
    agent('Builder', ['commit', 'dispatch']),
  ]);
});
afterEach(() => phone.reset());

const all = [
  'commit. Write and validate commit messages. Used by Builder, Chief and 1 more',
  'dispatch. Work out the next move. Used by Builder',
  'scratch-notes. Not used by any agent',
];

describe('Skills, opened from Team home', () => {
  test('shows a card for each skill in the server’s order, sends nothing, and Back returns', async () => {
    answer(skills, [dispatch, commit, notes]);
    await phone.start();
    await phone.pass('1 second');
    const before = phone.sent().length;
    await openTeamView(/^Skills/);

    expect(screen.getByRole('heading', { name: 'Skills' })).toBeOnTheScreen();
    expect(cards()).toEqual([all[1], all[0], all[2]]);
    expect(date()).not.toBeOnTheScreen();
    expect(phone.sent()).toHaveLength(before);
    await act(async () => navigation.goBack());
    expect(routes()).toEqual(['Home', 'Team']);
  });

  test('draws the whole name, two lines of description and who uses it, in one button', async () => {
    await open();
    const card = within(screen.getByTestId('skill commit'));
    expect(card.getByText('commit').props.numberOfLines).toBeUndefined();
    expect(card.getByText('Write and validate commit messages.').props.numberOfLines).toBe(2);
    for (const text of ['Builder', 'Chief', '+1 more'])
      expect(card.getByText(text)).toBeOnTheScreen();
    expect(card.queryByText(/Watchdog|Scout/)).not.toBeOnTheScreen();
    expect(card.queryAllByRole('button')).toHaveLength(0);
    expect(
      within(screen.getByTestId('skill scratch-notes')).getByText('Not used by any agent'),
    ).toBeOnTheScreen();
  });

  test('offers nothing that adds, changes or removes a skill', async () => {
    await open();
    expect(buttons().filter((name) => !/^(Workspace: |Back)/.test(name ?? ''))).toEqual(all);
    await press(/^dispatch/);
    expect(buttons().filter((name) => !/^Back/.test(name ?? ''))).toEqual(['Builder, Idle']);
  });

  test('says so when the workspace has none, and never when an entry cannot be read', async () => {
    answer(skills, []);
    await open();
    expect(screen.getByText('No skills in this workspace')).toBeOnTheScreen();

    answer(skills, [{ id: 7 }]);
    await changed('skill:updated');
    expect(screen.getByText('This item could not be shown.')).toBeOnTheScreen();
    expect(screen.queryByText('No skills in this workspace')).not.toBeOnTheScreen();
  });

  test('follows a skill created, renamed and deleted elsewhere, untouched', async () => {
    await open();
    answer(skills, [commit, dispatch, skill('plan'), notes]);
    await changed('skill:created');
    expect(cards()).toEqual([all[0], all[1], 'plan. Not used by any agent', all[2]]);

    // The agents still name it as before: its ID is what they share.
    answer(skills, [{ ...commit, name: 'commits' }, dispatch, skill('plan'), notes]);
    await phone.pass('5 seconds');
    await changed('skill:updated');
    expect(cards()[0]).toMatch(/^commits\. .* Used by Builder, Chief and 1 more$/);

    answer(skills, [dispatch, notes]);
    await phone.pass('5 seconds');
    await changed('skill:deleted');
    expect(cards()).toEqual([all[1], all[2]]);
  });

  test('follows an agent that stops using a skill', async () => {
    await open();
    answer(agents, [agent('Builder', ['commit'], ['dispatch'])]);
    await changed('agent:status');
    expect(cards().slice(0, 2)).toEqual([
      expect.stringMatching(/Used by Builder$/),
      expect.stringMatching(/Not used by any agent$/),
    ]);
  });
});

describe('a skill that an agent was just given', () => {
  test.each(['10 seconds', '10 minutes'] as const)(
    'is never told as unused while the agents, loaded %s before, are still to catch up',
    async (age) => {
      await open();
      await phone.pass(age);
      answer(skills, [skill('plan')]);
      const reload = phone.hold(agents);
      await phone.event('skill:created');
      await phone.event('agent:status');
      for (let second = 0; second < 8; second += 1) {
        await phone.pass('1 second');
        for (const card of cards()) expect(card).not.toMatch(/^plan.*Not used by any agent/);
      }
      expect(cards()).toEqual(['plan. Agents that use it are not known yet']);
      await reload.release(() => json(200, [agent('Builder', ['plan'])]));
      await phone.pass('1 second');
      expect(cards()).toEqual(['plan. Used by Builder']);
    },
  );
});

describe('Skills without the network or a list', () => {
  test('shows the saved list at once after a restart, then its date', async () => {
    await open();
    await phone.disconnect();
    await phone.restart({ at: '/workspace/skills' });
    await screen.findByTestId('skill commit');
    expect(cards()).toEqual(all);
    await phone.pass(dateDelay);
    expect(date()).toBeOnTheScreen();
    expect(routes()).toEqual(['Home', 'Team', 'Skills']);
  });

  test('says that a first list loads, then why it failed, and loads it on Try again', async () => {
    const list = phone.hold(skills);
    await phone.start('/workspace/skills');
    await act(() => list.asked);
    await phone.pass('1 second');
    expect(screen.getByText('Loading skills…')).toBeOnTheScreen();

    refuse(skills, 429);
    await list.release(() => json(429, {}));
    await phone.pass('10 seconds');
    expect(screen.queryByText('Loading skills…')).not.toBeOnTheScreen();
    expect(screen.queryByText('No skills in this workspace')).not.toBeOnTheScreen();
    expect(screen.getByText('The server refused: too many requests.')).toBeOnTheScreen();

    answer(skills, [commit, dispatch, notes]);
    await press('Try again');
    await phone.pass('1 second');
    expect(cards()).toEqual(all);
  });

  test('says that the agents failed, never that no agent uses a skill, and loads them on Try again', async () => {
    refuse(agents, 429);
    await open();
    await phone.pass('10 seconds');
    for (const card of cards()) expect(card).toMatch(/Agents could not be loaded$/);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
    await press(/^commit/);
    expect(screen.queryByText('Not used by any agent')).not.toBeOnTheScreen();
    expect(screen.getByRole('heading', { name: 'commit, Skill' })).toBeOnTheScreen();

    answer(agents, [agent('Builder', ['commit'])]);
    await press('Try again');
    await phone.pass('1 second');
    expect(rows()).toEqual(['Builder']);
  });

  test('loads the agents that failed on Try again of the list', async () => {
    refuse(agents, 429);
    await open();
    await phone.pass('10 seconds');
    answer(agents, [agent('Builder', ['commit'])]);
    await press('Try again');
    await phone.pass('1 second');
    expect(cards()[0]).toMatch(/Used by Builder$/);
  });

  test('never shows another workspace’s skills after a switch', async () => {
    answer('/api/workspaces', [
      { id: 'a', name: 'Acme', slug: 'acme' },
      { id: 'b', name: 'Beta', slug: 'beta' },
    ]);
    await open();
    const list = phone.hold(skills);
    await press('Workspace: Acme. Switch workspace');
    await act(async () => screen.getByRole('radio', { name: /^Beta/ }).props.onClick());
    await press('Switch to Beta');
    await phone.pass('2 seconds');
    expect(cards()).toEqual([]);
    await list.release(() => json(200, [notes]));
    await phone.pass('1 second');
    expect(cards()).toHaveLength(1);
  });
});

describe('a phone upgraded from a build that kept only the names of an agent’s skills', () => {
  /** Puts the agents back as that build stored them, with no skills list, and opens the app with no network. */
  const upgraded = async (at: string, keepsSkills = false) => {
    await open();
    await phone.disconnect();
    await phone.stop();
    const keys = await AsyncStorage.getAllKeys();
    const key = keys.find((stored) => stored.endsWith('/a/agents'));
    if (key === undefined) throw new Error('no agents are stored');
    const { value } = JSON.parse((await AsyncStorage.getItem(key)) ?? '');
    const older = value.agents.map(
      (kept: { skills: ReadonlyArray<{ name: string; enabled: boolean }> }) => ({
        ...kept,
        skills: kept.skills.filter(({ enabled }) => enabled).map(({ name }) => name),
      }),
    );
    await AsyncStorage.setItem(key, record({ ...value, agents: older }));
    await phone.restart({ keep: (stored) => keepsSkills || !stored.endsWith('/skills'), at });
    await phone.pass(dateDelay);
  };

  test('opens its saved agents offline, with their skills as before', async () => {
    await upgraded('/workspace/agent/id-Builder');
    const detail = within(screen.getByTestId('agent-detail'));
    expect(detail.getByText('commit')).toBeOnTheScreen();
    expect(detail.getByText('dispatch')).toBeOnTheScreen();
    await act(async () => navigation.goBack());
    expect(line()).toBe('Skills, Not loaded yet');
  });

  test('names the agents those names tell, and does not claim a skill has none', async () => {
    await upgraded('/workspace/skills', true);
    expect(cards()).toEqual([
      all[0],
      all[1],
      'scratch-notes. Agents that use it are not known yet',
    ]);

    phone.reconnect();
    await phone.pass('2 minutes');
    expect(cards()).toEqual(all);
  });
});

describe('the line on Team home’s Skills button', () => {
  const start = async () => {
    await phone.start('/workspace/team');
    await phone.pass('1 second');
  };

  test.each([
    ['many', [commit, dispatch, notes], '3 skills'],
    ['one', [commit], '1 skill'],
    ['none', [], 'No skills'],
    ['a list none of which can be read', [{ id: 7 }], 'Skills could not be shown'],
  ])('says what %s means', async (_, list, said) => {
    answer(skills, list);
    await start();
    expect(line()).toBe(`Skills, ${said}`);
  });

  test('gives the date in place of the count once a drop lasts, then the count again', async () => {
    await start();
    await phone.disconnect();
    await phone.pass('30 seconds');
    expect(line()).toMatch(/^Skills, Updated \d\d:41/);
    phone.reconnect();
    await phone.pass('2 minutes');
    expect(line()).toBe('Skills, 3 skills');
  });

  test('says that a first list loads, then that none is loaded', async () => {
    const list = phone.hold(skills);
    await phone.start('/workspace/team');
    await act(() => list.asked);
    expect(line()).toBe('Skills, Loading skills…');
    refuse(skills, 503);
    await list.release(() => json(503, {}));
    await phone.pass('5 seconds');
    expect(line()).toBe('Skills, Not loaded yet');
  });
});

describe('One skill, opened from its card', () => {
  const texts = (text: string | RegExp) =>
    screen.queryAllByText(text, { includeHiddenElements: true });
  /** The description takes `count` lines on the phone, which the renderer does not lay out. */
  const wrapsTo = async (text: string, count: number) => {
    // The card under this screen has the text too, on two lines at most, and the page draws it with a limit.
    const measured = texts(text).find(({ props }) => props.numberOfLines === undefined);
    if (measured === undefined) throw new Error('no description is measured');
    await fireEvent(measured, 'textLayout', { nativeEvent: { lines: Array(count).fill({}) } });
  };

  test('says what it is, when it changed, where it is from and who uses it, before any reply', async () => {
    await open();
    const text = phone.hold(`${skills}/id-commit`);
    await press(/^commit/);
    expect(screen.getByRole('heading', { name: 'commit, Skill, 3 agents' })).toBeOnTheScreen();
    expect(screen.getByText('Skill · 3 agents')).toBeOnTheScreen();
    expect(screen.getByText(/^Updated .*18/)).toBeOnTheScreen();
    expect(screen.getByText('Imported from GitHub')).toBeOnTheScreen();
    expect(screen.getByText(/^Write and validate/)).toBeOnTheScreen();
    expect(rows()).toEqual(['Builder', 'Chief', 'Watchdog']);
    expect(screen.getByText('Turned off for Scout.')).toBeOnTheScreen();
    expect(screen.queryByText(/github\.test/)).not.toBeOnTheScreen();
    await text.release(() => json(503, {}));
  });

  test('leaves out what it does not have, and says that no agent uses it', async () => {
    await opened(/^scratch-notes/);
    expect(
      screen.getByRole('heading', { name: /^scratch-notes, Skill, No agents$/ }),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/^Imported from/)).not.toBeOnTheScreen();
    expect(screen.getByText('Not used by any agent')).toBeOnTheScreen();
    expect(screen.queryByText(/^Turned off/)).not.toBeOnTheScreen();
  });

  test('names who has it turned off when no agent uses it', async () => {
    answer(agents, [agent('Scout', [], ['commit'])]);
    await opened(/^commit/);
    expect(screen.getByText('Not used by any agent')).toBeOnTheScreen();
    expect(screen.getByText('Turned off for Scout.')).toBeOnTheScreen();
  });

  test('shows five lines of a description over six, and the rest once asked', async () => {
    const text = 'Write and validate\ncommit messages.';
    await opened(/^commit/);
    await wrapsTo(text, 6);
    expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeOnTheScreen();
    await wrapsTo(text, 7);
    expect(screen.getByText(text).props.numberOfLines).toBe(5);
    await press('Show all');
    expect(screen.getByText(text).props.numberOfLines).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeOnTheScreen();
  });

  test.each([
    [4, 4],
    [5, 3],
  ])('of %i agents shows %i at first', async (count, shown) => {
    const users = ['A', 'B', 'C', 'D', 'E'].slice(0, count);
    answer(
      agents,
      users.map((name) => agent(name, ['commit'])),
    );
    await opened(/^commit/);
    expect(rows()).toEqual(users.slice(0, shown));
    const more = screen.queryByRole('button', { name: /^Show all \d agents$/ });
    if (shown === count) return expect(more).not.toBeOnTheScreen();
    await press(`Show all ${count} agents`);
    expect(rows()).toEqual(users);
  });

  test('opens an agent, and Back returns with what was expanded still expanded', async () => {
    answer(
      agents,
      ['A', 'B', 'C', 'D', 'E'].map((name) => agent(name, ['commit'])),
    );
    await opened(/^commit/);
    await wrapsTo('Write and validate\ncommit messages.', 9);
    await press('Show all');
    await press('Show all 5 agents');
    await press(/^E, /);
    expect(routes()).toEqual(['Home', 'Team', 'Skills', 'Skill', 'Agent']);
    expect(navigation.getCurrentRoute()?.params).toEqual({ agent: 'id-E' });
    expect(within(screen.getByTestId('agent-detail')).getByText('commit')).toBeOnTheScreen();
    await act(async () => navigation.goBack());
    expect(rows()).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /^Show all/ })).not.toBeOnTheScreen();
  });

  test('follows a rename, then says it is gone, with the way back', async () => {
    await opened(/^commit/);
    answer(skills, [{ ...commit, name: 'commits' }, dispatch]);
    await changed('skill:updated');
    expect(screen.getByRole('heading', { name: /^commits, / })).toBeOnTheScreen();

    answer(skills, [dispatch]);
    await phone.pass('5 seconds');
    await changed('skill:deleted');
    expect(screen.getByText('This skill is no longer available to you.')).toBeOnTheScreen();
    expect(rows()).toEqual([]);
    await press('Back to skills');
    expect(routes()).toEqual(['Home', 'Team', 'Skills']);
    expect(cards()).toHaveLength(1);
  });

  test('is not called gone when an entry could not be read', async () => {
    await opened(/^commit/);
    answer(skills, [{ id: 7 }, dispatch]);
    await changed('skill:updated');
    expect(screen.getByText(/^This skill could not be shown/)).toBeOnTheScreen();
    expect(screen.queryByText(/no longer/)).not.toBeOnTheScreen();
  });

  test('opened from a link before any list, waits for it, says why it failed, then shows the skill', async () => {
    const list = phone.hold(skills);
    await phone.start('/workspace/skills/id-commit');
    await act(() => list.asked);
    await phone.pass('1 second');
    expect(screen.getByText('Loading skills…')).toBeOnTheScreen();

    refuse(skills, 429);
    await list.release(() => json(429, {}));
    await phone.pass('10 seconds');
    expect(screen.queryByText(/no longer available/)).not.toBeOnTheScreen();
    expect(screen.getByText('The server refused: too many requests.')).toBeOnTheScreen();

    answer(skills, [commit, dispatch]);
    await press('Try again');
    await phone.pass('1 second');
    expect(screen.getByRole('heading', { name: 'commit, Skill, 3 agents' })).toBeOnTheScreen();
  });

  // Both lists load at 09:41, and the skills again at 09:51.
  test.each([
    ['skills', skills, 'skill:updated', /^Updated 09:51/],
    ['agents', agents, 'agent:status', /^Updated 09:41/],
  ])(
    'has the date of the list, that of the %s while only they are out of date',
    async (_, path, event, said) => {
      await open();
      await phone.pass('10 minutes');
      await changed('skill:updated');
      const reload = phone.hold(path);
      await phone.event(event);
      await phone.pass(dateDelay);
      await reload.asked;
      await phone.pass(dateDelay);
      expect(date()).toHaveTextContent(said);
      await press(/^commit/);
      expect(date()).toHaveTextContent(said);
      await reload.release(() => json(200, []));
    },
  );

  test('opens from the saved copy with no network, under its date', async () => {
    await opened(/^commit/);
    await phone.disconnect();
    await phone.restart({ at: '/workspace/skills' });
    await press(/^commit/);
    expect(rows()).toEqual(['Builder', 'Chief', 'Watchdog']);
    await phone.pass(dateDelay);
    expect(date()).toBeOnTheScreen();
  });
});
