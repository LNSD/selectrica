/** @module-tag integration */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { dateDelay } from '../../src/app/request-state/list-view';
import { json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { openTeamView, press, scrollerOf, textsIn } from './helpers';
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
const date = () => screen.queryByText(/^Saved /);

const line = () => screen.getByRole('button', { name: /^Runtimes/ }).props.accessibilityLabel;

const open = async () => {
  await phone.start();
  await phone.pass('1 second');
  await openTeamView(/^Runtimes/);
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
  /^build-box, You, Offline, last seen \d\d:12.*, Claude, Codex, 2 agents cannot start$/;
const onlineBox = 'build-box, You, Online, Claude, Codex, 0 working · 2 agents';
const studioCard = 'studio-mac, Online, Claude, 1 working · 2 agents';

describe('Runtimes, opened from Team home', () => {
  test('shows which computer is down, and Back returns to Team home and the same Home', async () => {
    await phone.start();
    await phone.pass('1 second');
    const home = navigation.getRootState()?.routes[0]?.key;
    const before = phone.sent().length;
    await openTeamView(/^Runtimes/);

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
    expect(routes()).toEqual(['Home', 'Team']);
    await act(async () => navigation.goBack());
    expect(navigation.getRootState()?.routes.map(({ key }) => key)).toEqual([home]);
  });

  test('draws the state as a word, and the button after those of Agents, Squads and Skills', async () => {
    await phone.start('/workspace/team');
    await phone.pass('1 second');
    const names = screen
      .getAllByRole('button')
      .map(({ props }) => props.accessibilityLabel as string);
    expect(names.slice(-4)).toEqual([
      expect.stringMatching(/^Agents, /),
      expect.stringMatching(/^Squads, /),
      expect.stringMatching(/^Skills, /),
      expect.stringMatching(/^Runtimes, /),
    ]);

    await press(/^Runtimes/);
    const box = within(screen.getByTestId('computer build-box'));
    expect(box.getByText('Offline')).toBeOnTheScreen();
    expect(box.getByText('You · Claude, Codex')).toBeOnTheScreen();
    expect(box.getByText(/^last seen \d\d:12/)).toBeOnTheScreen();
    // The versions are on the computer's own page.
    expect(box.queryByText(/2\.1\.340|0\.180\.0/)).not.toBeOnTheScreen();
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
      'build-box': ['build-box', 'You · Claude, Codex', '1 agent cannot start'],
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
      expect.stringMatching(/^build-box, You, Offline, .*, Claude, 1 agent cannot start$/),
      'studio-mac, Online, Claude, Codex, 2 working · 3 agents',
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
    expect(screen.getByText(/^Saved \d\d:41/)).toBeOnTheScreen();
    expect(cards()).toEqual([expect.stringMatching(offlineBox), studioCard]);
  });

  test('dates the cards when only their agents stopped being current', async () => {
    await open();
    await phone.pass('5 minutes');
    phone.answer(agents, () => json(403, {}));
    await phone.event('daemon:register');
    await phone.pass('10 seconds');
    // The agents are the older of the two lists.
    expect(screen.getByText(/^Saved \d\d:41/)).toBeOnTheScreen();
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
    expect(routes()).toEqual(['Home', 'Team', 'Runtimes']);
  });

  test('dates the saved list when its first load after a restart is refused', async () => {
    await open();
    await phone.pass('5 minutes');
    phone.answer(runtimes, () => json(403, {}));
    // Live updates run and send no event, so only the refused load can date the list.
    await phone.restart({ at: '/workspace/runtimes' });
    await phone.pass('10 seconds');
    expect(cards()).toEqual([expect.stringMatching(offlineBox), studioCard]);
    expect(screen.getByText(/^Saved \d\d:41/)).toBeOnTheScreen();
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
    expect(cards()).toEqual(['studio-mac, Online, Claude, 1 working · 1 agent']);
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
    await act(async () => screen.getByRole('button', { name: /^Beta/ }).props.onClick());
    await phone.pass('2 seconds');
    expect(routes()).toEqual(['Home', 'Team', 'Runtimes']);
    expect(cards()).toEqual([]);
    await list.release(() => json(200, [studio]));
    await phone.pass('1 second');
    expect(cards()).toHaveLength(1);
  });
});

describe('the line on Team home’s Runtimes button', () => {
  const start = async () => {
    await phone.start('/workspace/team');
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
    // Drawn part by part, so a narrow tile can wrap between them.
    const parts = said.split(' · ');
    const [first, ...rest] = parts.map((part, index) =>
      button.getByText(index < parts.length - 1 ? `${part} ·` : part),
    );
    // The offline mark stands before the first part, and before no others.
    const marks = (part = first) => part?.parent?.queryAll(({ type }) => type === 'Svg').length;
    expect(marks()).toBe(said.includes('offline') ? 1 : 0);
    for (const part of rest) expect(marks(part)).toBe(0);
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

  test('keeps the count once a drop lasts', async () => {
    await start();
    await phone.disconnect();
    await phone.pass('30 seconds');
    expect(line()).toBe('Runtimes, 1 offline · 2 computers');
  });

  test('keeps the count once a load is refused while live updates run', async () => {
    await phone.start('/workspace/team');
    await phone.pass('5 minutes');
    expect(line()).toBe('Runtimes, 1 offline · 2 computers');
    const before = requests(runtimes);
    phone.answer(runtimes, () => json(403, {}));
    await phone.event('daemon:register');
    await phone.pass('10 seconds');

    expect(requests(runtimes)).toBeGreaterThan(before);
    expect(line()).toBe('Runtimes, 1 offline · 2 computers');
    // Team home says it once, for all it shows.
    expect(screen.getAllByText(/^Saved \d\d:41/)).toHaveLength(1);
  });

  test('says that a first list loads, then that none is loaded, never a number', async () => {
    const list = phone.hold(runtimes);
    await phone.start('/workspace/team');
    await act(() => list.asked);
    expect(line()).toBe('Runtimes, Loading runtimes…');
    phone.answer(runtimes, () => json(503, {}));
    await list.release(() => json(503, {}));
    await phone.pass('5 seconds');
    expect(line()).toBe('Runtimes, Not loaded yet');
  });
});

describe('One computer, opened from its card', () => {
  const status = () => spoken(/^computer-status$/);
  const labelled = (label: string | RegExp) => screen.queryByLabelText(label);
  const opened = async (name = /^build-box, /) => {
    await open();
    await press(name);
  };
  const heldBack =
    /^Offline, build-box, Last seen today at \d\d:12.*, Its agents cannot start, They start again when this computer is back online\.$/;

  test('says what its state means, its tools and its agents, and sends nothing', async () => {
    answer(runtimes, [
      studio,
      ...buildBox('offline').map((entry) => ({
        ...entry,
        metadata: { ...entry.metadata, cli_version: '0.17.3' },
      })),
    ]);
    await open();
    const before = phone.sent().length;
    const list = navigation.getRootState()?.routes.at(-1)?.key;
    await press(/^build-box, /);

    expect(screen.getByRole('heading', { name: 'Runtime' })).toBeOnTheScreen();
    expect(status()).toEqual([expect.stringMatching(heldBack)]);
    expect(labelled('Claude, 2.1.340, Offline')).toBeOnTheScreen();
    expect(labelled('Codex, 0.180.0, Offline')).toBeOnTheScreen();
    expect(labelled('Multica version, 0.17.3')).toBeOnTheScreen();
    expect(labelled('Owner, You')).toBeOnTheScreen();
    expect(screen.getByText('Agents · 2')).toBeOnTheScreen();
    // The server lists both as idle: the computer is what holds them back, which the page says once above them.
    expect(labelled('Nightly QA, Claude')).toBeOnTheScreen();
    expect(labelled('Triage, Codex')).toBeOnTheScreen();
    expect(screen.queryByText('Idle')).not.toBeOnTheScreen();
    expect(labelled(/^(Builder|Critic), /)).not.toBeOnTheScreen();
    expect(date()).not.toBeOnTheScreen();
    expect(phone.sent()).toHaveLength(before);

    await act(async () => navigation.goBack());
    expect(navigation.getRootState()?.routes.at(-1)?.key).toBe(list);
  });

  test('draws what it says, not only its labels', async () => {
    await opened();
    const card = within(screen.getByTestId('computer-status'));
    for (const text of ['Offline', 'build-box', /^Last seen today at/, 'Its agents cannot start'])
      expect(card.getByText(text)).toBeOnTheScreen();
    // All the row draws, hidden parts too: no letter or initials beside the name.
    expect(textsIn(screen.getByLabelText(/^Claude, \d/))).toEqual(['Claude', '2.1.340', 'Offline']);
    // The tool's logo, not the neutral symbol.
    const claude = screen.getByLabelText(/^Claude, \d/);
    expect(claude.queryAll(({ type }) => /image/i.test(type))).toHaveLength(1);
    // The owner shows with no Multica version beside it.
    expect(within(screen.getByLabelText('Owner, You')).getByText('You')).toBeOnTheScreen();
  });

  test('holds the parts under the state in place only once the state has scrolled by', async () => {
    await opened();
    const page = scrollerOf(screen.getByTestId('computer-status'));
    const held = () => page.props.maintainVisibleContentPosition;
    const scrollTo = (y: number) =>
      fireEvent(page, 'scroll', { nativeEvent: { contentOffset: { x: 0, y } } });
    expect(held()).toEqual({ minIndexForVisible: 0 });
    await scrollTo(200);
    expect(held()).toEqual({ minIndexForVisible: 1 });
    await scrollTo(10);
    expect(held()).toEqual({ minIndexForVisible: 0 });
  });

  test('loads a computer opened by a link once a failed first load is tried again', async () => {
    phone.answer(runtimes, () => json(429, {}));
    await phone.start(`/workspace/runtimes/${encodeURIComponent('["local","build-box"]')}`);
    await phone.pass('10 seconds');
    expect(screen.getByText('The server refused: too many requests.')).toBeOnTheScreen();
    expect(screen.queryByText(/no longer/)).not.toBeOnTheScreen();

    answer(runtimes, buildBox('online'));
    await press('Try again');
    await phone.pass('1 second');
    expect(status()).toEqual(['Online, build-box']);
  });

  test('says so when a link names a computer the workspace does not have', async () => {
    await phone.start(`/workspace/runtimes/${encodeURIComponent('["local","attic"]')}`);
    await phone.pass('1 second');
    expect(screen.getByText('This computer is no longer in this workspace.')).toBeOnTheScreen();
    await press('Back to runtimes');
    expect(routes()).toEqual(['Home', 'Team', 'Runtimes']);
  });

  test('leaves out what it cannot say, and tells a tool that is down from its computer', async () => {
    answer(runtimes, [
      tool('studio-mac', 'Zed', { status: 'resting' }),
      tool('studio-mac', 'Codex', { status: 'offline' }),
      tool('studio-mac', 'Claude'),
    ]);
    answer(agents, []);
    await opened(/^studio-mac, /);

    expect(status()).toEqual(['Online, studio-mac']);
    const tools = screen
      .getAllByLabelText(/^(Claude|Codex|Zed), /)
      .map(({ props }) => props.accessibilityLabel);
    expect(tools).toEqual(['Claude, Online', 'Codex, Offline', 'Zed, Unknown']);
    expect(labelled(/^(Owner|Multica version), /)).not.toBeOnTheScreen();
    expect(screen.queryByText(/someone-else|^Version/)).not.toBeOnTheScreen();
    expect(screen.getByText('No agents')).toBeOnTheScreen();
  });

  test('names an agent whose own tool is down as its page does, on a computer that is online', async () => {
    answer(runtimes, [
      tool('studio-mac', 'Codex', { status: 'offline' }),
      tool('studio-mac', 'Claude'),
    ]);
    answer(agents, [agent('Builder', 'studio-mac/Codex', 'working')]);
    answer('/api/agent-task-snapshot', [
      { id: 'task-1', agent_id: 'Builder', status: 'queued', created_at: '2026-12-21T07:00:00Z' },
    ]);
    await open();
    expect(cards()).toEqual(['studio-mac, Online, Claude, Codex, 0 working · 1 agent']);

    await press(/^studio-mac, /);
    expect(
      screen.getByRole('button', { name: 'Builder, Waiting for its computer, Codex' }),
    ).toBeOnTheScreen();
  });

  test('holds back no agent of an offline computer that has none', async () => {
    answer(agents, [agent('Builder', 'studio-mac/Claude')]);
    await opened();
    expect(status()).toEqual([
      expect.stringMatching(/^Offline, build-box, Last seen today at \d\d:12[^,]*$/),
    ]);
    expect(screen.getByText('No agents')).toBeOnTheScreen();
  });

  test('comes back in place, on the list under it too, with nothing tapped', async () => {
    await opened();
    answer(runtimes, [studio, ...buildBox('online')]);
    await phone.event('daemon:register');
    await phone.pass('1 second');

    expect(status()).toEqual(['Online, build-box']);
    expect(labelled('Codex, 0.180.0, Online')).toBeOnTheScreen();
    expect(labelled('Nightly QA, Idle, Claude')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /refresh|try again/i })).not.toBeOnTheScreen();
    await act(async () => navigation.goBack());
    expect(cards()).toEqual([onlineBox, studioCard]);
  });

  test('stays on its computer when the list regroups and it is renamed', async () => {
    await opened();
    const [, claude] = buildBox('offline');
    answer(runtimes, [
      tool('studio-mac', 'Codex'),
      { ...claude, custom_name: 'Zeus' },
      tool('attic', 'Claude'),
      studio,
    ]);
    answer(agents, [
      agent('Nightly QA', 'build-box/Claude'),
      agent('Triage', 'studio-mac/Codex'),
      agent('Attic hand', 'attic/Claude'),
    ]);
    await phone.event('daemon:register');
    await phone.pass('1 second');

    expect(status()).toEqual([expect.stringMatching(/^Offline, Zeus, /)]);
    expect(screen.getAllByLabelText(/^(Claude|Codex), /)).toHaveLength(1);
    expect(labelled('Claude, 2.1.340, Offline')).toBeOnTheScreen();
    expect(screen.getByText('Agents · 1')).toBeOnTheScreen();
    expect(labelled('Nightly QA, Claude')).toBeOnTheScreen();
    expect(labelled(/^(Triage|Attic hand), /)).not.toBeOnTheScreen();
  });

  test('says that a computer left the workspace while open, with the way back', async () => {
    await opened();
    answer(runtimes, [studio]);
    await phone.event('daemon:register');
    await phone.pass('1 second');

    expect(screen.getByText('build-box is no longer in this workspace.')).toBeOnTheScreen();
    expect(status()).toEqual([]);
    await press('Back to runtimes');
    expect(routes()).toEqual(['Home', 'Team', 'Runtimes']);
    expect(cards()).toEqual([studioCard]);
  });

  test('does not say that a computer is gone when an entry could not be read', async () => {
    await opened();
    answer(runtimes, [{ id: 7 }, studio]);
    await phone.event('daemon:register');
    await phone.pass('1 second');
    expect(screen.getByText(/^This computer could not be shown/)).toBeOnTheScreen();
    expect(screen.queryByText(/no longer/)).not.toBeOnTheScreen();
  });

  test('opens the card pressed when it is not the first, with the word of each agent', async () => {
    answer(agents, [
      agent('Nightly QA', 'build-box/Claude'),
      agent('Builder', 'studio-mac/Claude', 'working'),
      agent('Stuck', 'studio-mac/Claude', 'blocked'),
    ]);
    await opened(/^studio-mac, /);
    expect(status()).toEqual(['Online, studio-mac']);
    expect(labelled('Builder, Working, Claude')).toBeOnTheScreen();
    expect(labelled('Stuck, Blocked, Claude')).toBeOnTheScreen();
  });

  test('gives its date once only the computers stopped being current, and holds the tools under it', async () => {
    await opened();
    await phone.pass('5 minutes');
    phone.answer(runtimes, () => json(403, {}));
    await phone.event('daemon:register');
    await phone.pass('10 seconds');
    expect(status()).toEqual([expect.stringMatching(heldBack)]);
    expect(screen.getByText(/^Saved \d\d:41/)).toBeOnTheScreen();

    const page = scrollerOf(screen.getByTestId('computer-status'));
    await fireEvent(page, 'scroll', { nativeEvent: { contentOffset: { x: 0, y: 300 } } });
    const parts = (page.children[0] as typeof page).children as ReadonlyArray<typeof page>;
    const held = parts[page.props.maintainVisibleContentPosition.minIndexForVisible];
    const labels = held
      ?.queryAll(({ props }) => typeof props.accessibilityLabel === 'string')
      .map(({ props }) => props.accessibilityLabel);
    expect(labels).toEqual([
      expect.stringMatching(/^Claude, \d/),
      expect.stringMatching(/^Codex, \d/),
    ]);
  });

  test('opens the agent pressed when it is not the first', async () => {
    await opened();
    await press('Triage, Codex');
    expect(navigation.getCurrentRoute()?.params).toEqual({ agent: 'Triage' });
    expect(screen.getByRole('heading', { name: /^Triage/ })).toBeOnTheScreen();
  });

  test('opens an agent of the computer, and Back returns to it', async () => {
    await opened();
    await press('Nightly QA, Claude');
    expect(routes()).toEqual(['Home', 'Team', 'Runtimes', 'Runtime', 'Agent']);
    expect(screen.getByRole('heading', { name: /^Nightly QA/ })).toBeOnTheScreen();
    await act(async () => navigation.goBack());
    expect(status()).toEqual([expect.stringMatching(heldBack)]);
  });

  test('opens from the saved copy with no network, under the date of the list', async () => {
    await opened();
    await phone.disconnect();
    await phone.restart({ at: '/workspace/runtimes' });
    await screen.findByTestId('computer build-box');
    await phone.pass(dateDelay);
    const listDate = date()?.props.children;
    await press(/^build-box, /);
    expect(status()).toEqual([expect.stringMatching(heldBack)]);
    expect(listDate).toBeDefined();
    expect(date()?.props.children).toEqual(listDate);
  });
});

describe('Runtimes whose agents could not be loaded', () => {
  const refused = 'The server refused: too many requests.';
  const failed = 'Agents could not be loaded';

  test('says so on each card, once why, and counts them after a retry', async () => {
    phone.answer(agents, () => json(429, {}));
    await open();
    await phone.pass('10 seconds');
    expect(cards()).toEqual([
      expect.stringMatching(/, Agents could not be loaded$/),
      expect.stringMatching(/, Agents could not be loaded$/),
    ]);
    expect(screen.getAllByText(new RegExp(refused))).toHaveLength(1);
    const before = requests(runtimes);

    answer(agents, [agent('Nightly QA', 'build-box/Claude')]);
    await press('Try again');
    await phone.pass('1 second');
    expect(cards()).toEqual([
      expect.stringMatching(/, 1 agent cannot start$/),
      expect.stringMatching(/, No agents$/),
    ]);
    expect(screen.queryByText(new RegExp(refused))).not.toBeOnTheScreen();
    expect(requests(runtimes)).toBe(before);
  });

  test('says so on one computer, claims none held back, and lists them after a retry', async () => {
    phone.answer(agents, () => json(429, {}));
    await open();
    await phone.pass('10 seconds');
    await press(/^build-box, /);
    expect(screen.getByRole('heading', { name: failed })).toBeOnTheScreen();
    expect(screen.getAllByText(refused)).toHaveLength(1);
    expect(screen.queryByText('Its agents cannot start')).not.toBeOnTheScreen();

    answer(agents, [agent('Nightly QA', 'build-box/Claude')]);
    await press('Try again');
    await phone.pass('1 second');
    expect(screen.getByText('Agents · 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Nightly QA, Claude')).toBeOnTheScreen();
    expect(screen.queryByText(failed)).not.toBeOnTheScreen();
    expect(screen.queryByText(refused)).not.toBeOnTheScreen();
  });

  test('says until when a retry waits, on one computer, when it is asked too early', async () => {
    phone.answer(agents, () => json(429, {}, { 'retry-after': '900' }));
    await open();
    await phone.pass('10 seconds');
    await press(/^build-box, /);
    const before = requests(agents);
    await press('Try again');
    await phone.pass('1 second');
    expect(screen.getByText(/^Not sent\. You can try again at/)).toBeOnTheScreen();
    expect(requests(agents)).toBe(before);
  });

  test('offers no retry of a refusal that a retry cannot end', async () => {
    phone.answer(agents, () => json(403, {}));
    await open();
    await phone.pass('10 seconds');
    expect(screen.getByText(/You are not allowed to do this\./)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
    expect(cards()[0]).toMatch(/, Agents could not be loaded$/);
  });

  test('keeps the saved agents when only a later load of them fails', async () => {
    await open();
    phone.answer(agents, () => json(403, {}));
    await phone.event('daemon:register');
    await phone.pass('10 seconds');
    expect(cards()).toEqual([expect.stringMatching(offlineBox), studioCard]);
    expect(screen.queryByText(failed)).not.toBeOnTheScreen();
  });
});
