/** @module-tag integration */
import { act, screen, within } from '@testing-library/react-native';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { dateDelay } from '../../src/app/request-state/list-view';
import { json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { press } from './helpers';
import { navigation } from './render-app';
import { signedIn, testAccount } from './signed-in';

const runtimes = '/api/runtimes';
const agents = '/api/agents';
const phone = controlledPhone(new Date(2026, 11, 21, 9, 41));

/** One tool on the computer `host`, as the server lists it. */
const tool = (host: string, name: string, over: object = {}) => ({
  id: `${host}/${name}`,
  name: `${name} (${host})`,
  daemon_id: host,
  runtime_mode: 'local',
  status: 'online',
  provider: name.toLowerCase(),
  last_seen_at: new Date(2026, 11, 21, 9, 12).toISOString(),
  owner_id: 'someone-else',
  metadata: {},
  ...over,
});
const agent = (name: string, runtime: string, status = 'idle') => ({
  id: name,
  workspace_id: 'a',
  name,
  status,
  runtime_bound: true,
  runtime_id: runtime,
});

/** The person's own computer, with two tools, in the state `status`. */
const buildBox = (status: string) => [
  tool('build-box', 'Codex', {
    status,
    owner_id: testAccount.id,
    metadata: { version: 'codex-cli 0.180.0' },
  }),
  tool('build-box', 'Claude', {
    status,
    owner_id: testAccount.id,
    metadata: { version: '2.1.340 (Claude Code)' },
  }),
];
const studio = tool('studio-mac', 'Claude', { metadata: { version: '2.1.358 (Claude Code)' } });

const answer = (path: string, list: ReadonlyArray<unknown>) =>
  phone.answer(path, () => json(200, list));
const requests = (path: string) => phone.sent().filter((sent) => sent === path).length;
const routes = () => navigation.getRootState()?.routes.map(({ name }) => name);
const spoken = (id: RegExp) =>
  screen.queryAllByTestId(id).map(({ props }) => props.accessibilityLabel as string);
const cards = () => spoken(/^computer /);
const counts = () =>
  [/^Online, \d+$/, /^Offline, \d+$/].map(
    (name) => screen.queryByLabelText(name)?.props.accessibilityLabel,
  );
const date = () => screen.queryByText(/^Updated /);

const line = () => screen.getByRole('button', { name: /^Runtimes/ }).props.accessibilityLabel;

const open = async () => {
  await phone.start();
  await phone.pass('1 second');
  await press(/^Runtimes/);
};

beforeEach(async () => {
  await signedIn();
  answer('/api/workspaces', [{ id: 'a', name: 'Acme', slug: 'acme' }]);
  answer(runtimes, [studio, ...buildBox('offline')]);
  answer(agents, [
    agent('Nightly QA', 'build-box/Claude'),
    agent('Triage', 'build-box/Codex'),
    agent('Builder', 'studio-mac/Claude', 'working'),
    agent('Critic', 'studio-mac/Claude'),
  ]);
});
afterEach(() => phone.reset());

const offlineBox =
  /^build-box, You, Offline, last seen \d\d:12.*, Claude 2\.1\.340, Codex 0\.180\.0, 2 agents cannot start$/;
const onlineBox = 'build-box, You, Online, Claude 2.1.340, Codex 0.180.0, 0 working · 2 agents';
const studioCard = 'studio-mac, Online, Claude 2.1.358, 1 working · 2 agents';

describe('Runtimes, opened from Home', () => {
  test('shows which computer is down, and Back returns to the same Home', async () => {
    await phone.start();
    await phone.pass('1 second');
    const home = navigation.getRootState()?.routes[0]?.key;
    const before = phone.sent().length;
    await press(/^Runtimes/);

    expect(screen.getByRole('heading', { name: 'Runtimes' })).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Workspace: Acme. Switch workspace' }),
    ).toBeOnTheScreen();
    expect(counts()).toEqual(['Online, 1', 'Offline, 1']);
    expect(cards()).toEqual([expect.stringMatching(offlineBox), studioCard]);
    expect(date()).not.toBeOnTheScreen();
    // The screen draws what is held: it sends nothing of its own.
    expect(phone.sent()).toHaveLength(before);

    await act(async () => navigation.goBack());
    expect(navigation.getRootState()?.routes.map(({ key }) => key)).toEqual([home]);
  });

  test('draws the state as a word, and the button between Agents and Account', async () => {
    await phone.start();
    await phone.pass('1 second');
    const names = screen
      .getAllByRole('button')
      .map(({ props }) => props.accessibilityLabel as string);
    expect(names.slice(-3)).toEqual([
      expect.stringMatching(/^Agents, /),
      expect.stringMatching(/^Runtimes, /),
      'Account',
    ]);

    await press(/^Runtimes/);
    const box = within(screen.getByTestId('computer build-box'));
    expect(box.getByText('Offline')).toBeOnTheScreen();
    expect(box.getByText('You')).toBeOnTheScreen();
    expect(box.getByText(/^last seen \d\d:12/)).toBeOnTheScreen();
    expect(box.getByText('2.1.340')).toBeOnTheScreen();
    expect(screen.queryByText(/someone-else/)).not.toBeOnTheScreen();
  });

  test('draws the name, tools, agents and counts, not only their labels', async () => {
    answer(agents, [
      agent('Nightly QA', 'build-box/Claude'),
      agent('Builder', 'studio-mac/Claude', 'working'),
      agent('Critic', 'studio-mac/Claude'),
    ]);
    await open();
    const drawn = {
      'build-box': ['build-box', 'Claude', 'Codex', '1 agent cannot start'],
      'studio-mac': ['studio-mac', 'Claude', '1 working · 2 agents'],
    };
    for (const [name, texts] of Object.entries(drawn)) {
      const card = within(screen.getByTestId(`computer ${name}`));
      for (const text of texts) expect(card.getByText(text)).toBeOnTheScreen();
    }
    for (const label of ['Online, 1', 'Offline, 1'])
      expect(within(screen.getByLabelText(label)).getByText('1')).toBeOnTheScreen();
  });

  test('says how to add one when the person sees none', async () => {
    answer(runtimes, []);
    await open();
    expect(screen.getByText('No runtimes in this workspace')).toBeOnTheScreen();
    expect(counts()).toEqual([undefined, undefined]);
  });

  test('keeps a place for an entry it cannot read, never an empty workspace', async () => {
    answer(runtimes, [{ id: 7 }, studio]);
    await open();
    expect(screen.getByText('This item could not be shown.')).toBeOnTheScreen();
    expect(cards()).toEqual([studioCard]);

    answer(runtimes, [{ id: 7 }]);
    await phone.event('daemon:register');
    await phone.pass('1 second');
    expect(screen.getByText('This item could not be shown.')).toBeOnTheScreen();
    expect(screen.queryByText('No runtimes in this workspace')).not.toBeOnTheScreen();
  });
});

describe('Runtimes, kept current', () => {
  test('changes a computer that comes back in its card and the counts, untouched', async () => {
    await open();
    const before = requests(runtimes);
    answer(runtimes, [studio, ...buildBox('online')]);
    await phone.event('daemon:register');
    await phone.pass('1 second');

    expect(cards()).toEqual([onlineBox, studioCard]);
    expect(counts()).toEqual(['Online, 2', 'Offline, 0']);
    expect(requests(runtimes)).toBe(before + 1);
    expect(screen.queryByRole('button', { name: /refresh|try again/i })).not.toBeOnTheScreen();
  });

  test('moves an agent and a tool to the computer they are on now', async () => {
    await open();
    answer(runtimes, [studio, tool('studio-mac', 'Codex'), ...buildBox('offline').slice(1)]);
    answer(agents, [
      agent('Nightly QA', 'build-box/Claude'),
      agent('Triage', 'studio-mac/Codex', 'working'),
      agent('Builder', 'studio-mac/Claude', 'working'),
      agent('Critic', 'studio-mac/Claude'),
    ]);
    await phone.event('daemon:register');
    await phone.pass('1 second');

    expect(cards()).toEqual([
      expect.stringMatching(
        /^build-box, You, Offline, .*, Claude 2\.1\.340, 1 agent cannot start$/,
      ),
      'studio-mac, Online, Claude 2.1.358, Codex, 2 working · 3 agents',
    ]);
    expect(counts()).toEqual(['Online, 1', 'Offline, 1']);
  });

  test('dates the list once a drop lasts, then catches up by itself', async () => {
    await open();
    await phone.disconnect();
    await phone.pass('30 seconds');
    expect(date()).toBeOnTheScreen();
    expect(cards()).toHaveLength(2);

    answer(runtimes, [studio, ...buildBox('online')]);
    phone.reconnect();
    await phone.pass('2 minutes');
    expect(cards()).toEqual([onlineBox, studioCard]);
    expect(counts()).toEqual(['Online, 2', 'Offline, 0']);
    expect(date()).not.toBeOnTheScreen();
  });

  test('dates the cards when only the computers stopped being current', async () => {
    await open();
    await phone.pass('5 minutes');
    phone.answer(runtimes, () => json(403, {}));
    await phone.event('daemon:register');
    await phone.pass('10 seconds');
    // The computers are the older of the two lists: the agents loaded again at 09:46.
    expect(screen.getByText(/^Updated \d\d:41/)).toBeOnTheScreen();
    expect(cards()).toEqual([expect.stringMatching(offlineBox), studioCard]);
  });

  test('dates the cards when only their agents stopped being current', async () => {
    await open();
    await phone.pass('5 minutes');
    phone.answer(agents, () => json(403, {}));
    await phone.event('daemon:register');
    await phone.pass('10 seconds');
    // The agents are the older of the two lists.
    expect(screen.getByText(/^Updated \d\d:41/)).toBeOnTheScreen();
    expect(cards()).toEqual([expect.stringMatching(offlineBox), studioCard]);
  });
});

describe('Runtimes without the network or a list', () => {
  test('shows the saved list at once after a restart, then its date', async () => {
    await open();
    await phone.disconnect();
    await phone.restart({ at: '/workspace/runtimes' });
    await screen.findByTestId('computer build-box');
    expect(cards()).toEqual([expect.stringMatching(offlineBox), studioCard]);
    await phone.pass(dateDelay);
    expect(date()).toBeOnTheScreen();
    expect(routes()).toEqual(['Home', 'Runtimes']);
  });

  test('dates the saved list when its first load after a restart is refused', async () => {
    await open();
    await phone.pass('5 minutes');
    phone.answer(runtimes, () => json(403, {}));
    // Live updates run and send no event, so only the refused load can date the list.
    await phone.restart({ at: '/workspace/runtimes' });
    await phone.pass('10 seconds');
    expect(cards()).toEqual([expect.stringMatching(offlineBox), studioCard]);
    expect(screen.getByText(/^Updated \d\d:41/)).toBeOnTheScreen();
  });

  test('says that a first list loads, then why it failed, never that there are none', async () => {
    const list = phone.hold(runtimes);
    await phone.start('/workspace/runtimes');
    await act(() => list.asked);
    // The words follow the indicator after a short delay.
    await phone.pass('1 second');
    expect(screen.getByText('Loading runtimes…')).toBeOnTheScreen();

    phone.answer(runtimes, () => json(403, {}));
    await list.release(() => json(403, {}));
    await phone.pass('10 seconds');
    expect(screen.queryByText('Loading runtimes…')).not.toBeOnTheScreen();
    expect(screen.queryByText('No runtimes in this workspace')).not.toBeOnTheScreen();
    expect(screen.getByText('You are not allowed to do this.')).toBeOnTheScreen();
  });

  test('loads a first list that failed when the person tries again', async () => {
    phone.answer(runtimes, () => json(429, {}));
    await phone.start('/workspace/runtimes');
    await phone.pass('10 seconds');
    expect(cards()).toEqual([]);
    expect(screen.getByText('The server refused: too many requests.')).toBeOnTheScreen();
    const before = requests(runtimes);

    answer(runtimes, [studio]);
    await press('Try again');
    await phone.pass('1 second');
    expect(cards()).toEqual([studioCard]);
    expect(requests(runtimes)).toBe(before + 1);
  });

  test('loads the agents the cards count too when the person tries again', async () => {
    phone.answer(runtimes, () => json(429, {}));
    phone.answer(agents, () => json(429, {}));
    await phone.start('/workspace/runtimes');
    await phone.pass('10 seconds');

    answer(runtimes, [studio]);
    answer(agents, [agent('Builder', 'studio-mac/Claude', 'working')]);
    await press('Try again');
    await phone.pass('1 second');
    expect(cards()).toEqual(['studio-mac, Online, Claude 2.1.358, 1 working · 1 agent']);
  });

  test('never shows another workspace’s computers after a switch', async () => {
    answer('/api/workspaces', [
      { id: 'a', name: 'Acme', slug: 'acme' },
      { id: 'b', name: 'Beta', slug: 'beta' },
    ]);
    await open();
    expect(cards()).toHaveLength(2);
    const list = phone.hold(runtimes);
    await press('Workspace: Acme. Switch workspace');
    await act(async () => screen.getByRole('radio', { name: /^Beta/ }).props.onClick());
    await press('Switch to Beta');
    await phone.pass('2 seconds');
    expect(routes()).toEqual(['Home', 'Runtimes']);
    expect(cards()).toEqual([]);
    await list.release(() => json(200, [studio]));
    await phone.pass('1 second');
    expect(cards()).toHaveLength(1);
  });
});

describe('the line on Home’s Runtimes button', () => {
  const start = async () => {
    await phone.start();
    await phone.pass('1 second');
  };

  test.each([
    ['one of two computers offline', [studio, ...buildBox('offline')], '1 offline · 2 computers'],
    ['the only computer offline', buildBox('offline'), '1 offline · 1 computer'],
    ['none offline', [studio, ...buildBox('online')], '2 computers online'],
    ['one computer, online', [studio], '1 computer online'],
    ['no runtime', [], 'No runtimes'],
    ['a list none of which can be read', [{ id: 7 }], 'Runtimes could not be shown'],
  ])('says what %s means', async (_name, list, said) => {
    answer(runtimes, list);
    await start();
    expect(line()).toBe(`Runtimes, ${said}`);
    const button = within(screen.getByRole('button', { name: /^Runtimes/ }));
    const words = button.getByText(said);
    expect(words).toBeOnTheScreen();
    // The offline mark stands before the words, and before no others.
    const marks = words.parent?.queryAll(({ type }) => type === 'Svg');
    expect(marks).toHaveLength(said.includes('offline') ? 1 : 0);
  });

  test('changes in place as a computer stops and comes back, as the list does', async () => {
    answer(runtimes, [studio, ...buildBox('online')]);
    await start();
    const before = requests(runtimes);

    answer(runtimes, [studio, ...buildBox('offline')]);
    await phone.event('daemon:register');
    await phone.pass('1 second');
    expect(line()).toBe('Runtimes, 1 offline · 2 computers');
    // The one reload the event asks for serves the line and the screen.
    expect(requests(runtimes)).toBe(before + 1);
    await press(/^Runtimes/);
    expect(counts()).toEqual(['Online, 1', 'Offline, 1']);
    await act(async () => navigation.goBack());

    answer(runtimes, [studio, ...buildBox('online')]);
    await phone.event('daemon:register');
    await phone.pass('10 seconds');
    expect(line()).toBe('Runtimes, 2 computers online');
    expect(requests(runtimes)).toBe(before + 2);
  });

  test('gives the date in place of the count once a drop lasts, then the count again', async () => {
    await start();
    await phone.disconnect();
    await phone.pass('30 seconds');
    expect(line()).toMatch(/^Runtimes, Updated \d\d:41/);

    phone.reconnect();
    await phone.pass('2 minutes');
    expect(line()).toBe('Runtimes, 1 offline · 2 computers');
  });

  test('gives the date, with no mark, once a load is refused while live updates run', async () => {
    await phone.start();
    await phone.pass('5 minutes');
    expect(line()).toBe('Runtimes, 1 offline · 2 computers');
    const before = requests(runtimes);
    phone.answer(runtimes, () => json(403, {}));
    await phone.event('daemon:register');
    await phone.pass('10 seconds');

    expect(requests(runtimes)).toBeGreaterThan(before);
    // The agents are still current, so no problem of the connection dates the line.
    expect(screen.getByRole('button', { name: /^Agents, \d/ })).toBeOnTheScreen();
    expect(line()).toMatch(/^Runtimes, Updated \d\d:41/);
    const button = within(screen.getByRole('button', { name: /^Runtimes/ }));
    const words = button.getByText(/^Updated /);
    expect(words.parent?.queryAll(({ type }) => type === 'Svg')).toHaveLength(0);
  });

  test('says that a first list loads, then that none is loaded, never a number', async () => {
    const list = phone.hold(runtimes);
    await phone.start();
    await act(() => list.asked);
    expect(line()).toBe('Runtimes, Loading runtimes…');
    phone.answer(runtimes, () => json(503, {}));
    await list.release(() => json(503, {}));
    await phone.pass('5 seconds');
    expect(line()).toBe('Runtimes, Not loaded yet');
  });
});
