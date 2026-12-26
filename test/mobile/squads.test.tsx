/** @module-tag integration */
import { act, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { resetAllMocks, setDimensions } from 'vitest-native/helpers';
import { dateDelay } from '../../src/app/request-state/list-view';
import { imageReply } from '../../src/client/test-images';
import { json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { press, pullToRefresh, scrollerOf } from './helpers';
import { navigation, openUrl } from './render-app';
import { signedIn } from './signed-in';

// The squads from Team home to a member's page, over the app's own services. What a phone draws, the scroll position on
// Back among it, is a device check.

const now = new Date(2026, 11, 21, 9, 10);
const phone = controlledPhone(now);
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
const answer = (path: string, list: ReadonlyArray<unknown>) =>
  phone.answer(path, () => json(200, list));

const agent = (name: string, over: object = {}) => ({
  id: name,
  workspace_id: 'a',
  name,
  status: 'idle',
  runtime_bound: true,
  runtime_id: 'studio',
  ...over,
});
const squad = (id: string, over: object = {}) => ({
  id,
  name: `${id} team`,
  description: `What ${id} does`,
  instructions: 'Keep it short.',
  handoff_mode: 'leader',
  avatar_url: null,
  leader_id: 'Lead',
  member_count: 1,
  ...over,
});
const inSquad = (id: string, role = '', type = 'agent') => ({
  member_type: type,
  member_id: id,
  role,
});
const rosterPath = (id: string) => `/api/squads/${id}/members`;
const steps = Array.from({ length: 9 }, (_, at) => `Step ${at + 1}`).join('\n');

const routes = () => navigation.getRootState()?.routes.map(({ name }) => name);
const back = () => act(async () => navigation.goBack());
const labels = (id: RegExp) =>
  screen.queryAllByTestId(id).map(({ props }) => props.accessibilityLabel as string);
const squadRows = () => labels(/^squad (?!page|left|right|rows)/);
const memberRows = () => labels(/^member /);
const squadRow = (id: string) => screen.getByTestId(`squad ${id} team`);
type Drawn = ReturnType<typeof squadRow>;
const images = (part: Drawn) => part.queryAll(({ type }) => /image/i.test(type));
/** The shapes of the symbols in a part, which have no words to find them by. */
const symbols = (part: Drawn) =>
  part
    .queryAll(({ props }) => ['d', 'r', 'points', 'x1'].some((key) => props[key] !== undefined))
    .map(({ props: { d, r, points, x1 } }) => ({ d, r, points, x1 }));
const tile = () => screen.getByRole('button', { name: /^Squads/ }).props.accessibilityLabel;
const squadRequests = () => phone.sent().filter((path) => path.startsWith('/api/squads'));
const phoneOf = (width: number, fontScale = 1) =>
  act(async () => setDimensions({ width, height: 800, scale: 2, fontScale }));

const open = async (at = '/workspace/team') => {
  await phone.start(at);
  // The lists load, and once more after live updates are accepted.
  await phone.pass('3 seconds');
};

beforeEach(async () => {
  await signedIn();
  answer('/api/workspaces', [
    { id: 'a', name: 'Acme', slug: 'acme' },
    { id: 'b', name: 'Beta', slug: 'beta' },
  ]);
  answer('/api/agents', [
    agent('Lead'),
    agent('Busy', { status: 'working' }),
    agent('Broken', { status: 'error' }),
    agent('Failing', { status: 'error' }),
  ]);
  answer('/api/agent-task-snapshot', [
    {
      id: 'task-1',
      agent_id: 'Busy',
      status: 'running',
      issue_id: 'issue-1',
      issue_identifier: 'ACM-1',
      issue_title: 'Review the form',
      created_at: minutesAgo(8),
      started_at: minutesAgo(8),
    },
  ]);
  answer('/api/workspaces/a/members', [{ user_id: 'dana', name: 'Dana Reyes', role: 'member' }]);
  answer('/api/squads', [
    squad('Dev', { handoff_mode: 'direct', instructions: steps, member_count: 5 }),
    // Its count is older than its members, who are read after it.
    squad('Docs', { description: '', member_count: 3 }),
  ]);
  answer(rosterPath('Dev'), [
    inSquad('Busy', 'implementer'),
    inSquad('dana', 'reviewer', 'member'),
    inSquad('Lead', 'release-captain'),
    inSquad('Hidden', 'tester'),
    inSquad('Broken'),
  ]);
  answer(rosterPath('Docs'), [inSquad('Lead', 'leader')]);
});
afterEach(async () => {
  resetAllMocks();
  await phone.reset();
});

describe('the Squads tile on Team home', () => {
  test.each([
    [
      'a squad needs attention',
      ['Busy', 'Broken'],
      ['Busy'],
      'Squads, 2 squads · 1 needs attention',
    ],
    [
      'two members of one squad do',
      ['Broken', 'Failing'],
      ['Lead'],
      'Squads, 2 squads · 1 needs attention',
    ],
    ['both do', ['Broken'], ['Broken'], 'Squads, 2 squads · 2 need attention'],
    ['squads only work', ['Busy'], ['Busy', 'Lead'], 'Squads, 2 squads · 2 working'],
    ['nothing goes on', ['Lead'], [], 'Squads, 2 squads'],
  ] as const)('counts squads, not members, when %s', async (_name, dev, docs, line) => {
    answer(
      rosterPath('Dev'),
      dev.map((id) => inSquad(id)),
    );
    answer(
      rosterPath('Docs'),
      docs.map((id) => inSquad(id)),
    );

    await open();

    expect(tile()).toBe(line);
  });

  test('says that there are none', async () => {
    answer('/api/squads', []);
    await open();
    expect(tile()).toBe('Squads, No squads');
  });

  test('says the date alone of a copy that may be out of date', async () => {
    await open();
    await phone.disconnect();
    await phone.restart({ at: '/workspace/team' });
    await phone.pass(dateDelay);
    expect(tile()).toMatch(/^Squads, Updated \d\d:10[^·]*$/);
  });
});

describe('the list of squads', () => {
  test('has one row each in the server’s order, with a state only where there is one', async () => {
    await open();
    await press(/^Squads/);

    expect(squadRows()).toEqual([
      'Dev team. Led by Lead, 5 members. 1 needs attention, 1 working. What Dev does.',
      'Docs team. Led by Lead, 1 member.',
    ]);
    // What a row draws, not only its label. The description alone is cut.
    const row = within(screen.getByTestId('squad Dev team'));
    expect(row.getByText('Dev team').props.numberOfLines).toBeUndefined();
    expect(row.getByText('What Dev does').props.numberOfLines).toBe(2);
    expect(row.getByText('Led by Lead · 5 members')).toBeOnTheScreen();
    expect(row.getByText('1 needs attention · 1 working')).toBeOnTheScreen();
  });

  test('draws each squad’s own picture or emoji', async () => {
    phone.answer('/dev.png', () => imageReply());
    answer('/api/squads', [
      squad('Dev', { avatar_url: 'https://cdn.test/dev.png' }),
      squad('Docs', { avatar_url: 'emoji:🦊' }),
    ]);
    await open('/workspace/squads');

    expect(images(squadRow('Dev'))).toHaveLength(1);
    expect(images(squadRow('Docs'))).toHaveLength(0);
    expect(
      within(squadRow('Docs')).getByText('🦊', { includeHiddenElements: true }),
    ).toBeOnTheScreen();
  });

  test('says that the leader is not shown when the Agents list does not have it', async () => {
    answer('/api/squads', [squad('Docs', { leader_id: 'Hidden' })]);
    await open('/workspace/squads');
    expect(within(squadRow('Docs')).getByText(/^Led by an agent not shown/)).toBeOnTheScreen();
  });

  test('says that there are none, and what a squad is', async () => {
    answer('/api/squads', []);
    await open('/workspace/squads');
    expect(screen.getByText('No squads in this workspace')).toBeOnTheScreen();
  });

  test('says that it loads, then offers another try when it did not', async () => {
    //* Given
    const list = phone.hold('/api/squads');
    await open('/workspace/squads');
    expect(screen.getByText('Loading squads…')).toBeOnTheScreen();

    //* When
    await list.release(() => json(500, { error: 'no' }));
    await phone.pass('5 seconds');
    expect(squadRows()).toEqual([]);
    answer('/api/squads', [squad('Docs')]);
    await press('Try again');
    await phone.pass('2 seconds');

    //* Then
    expect(squadRows()).toHaveLength(1);
  });

  test.each([
    ['is refused', () => json(403, { error: 'no' })],
    ['comes too soon', () => json(429, {})],
  ])('stays with a warning and no button when a refresh %s, until one works', async (_, reply) => {
    //* Given
    await open('/workspace/squads');
    const before = squadRows();
    phone.answer('/api/squads', reply);

    //* When
    await pullToRefresh(screen.getByTestId('squad-rows'));
    await phone.pass('2 seconds');

    //* Then
    const warning = 'This list may be out of date.';
    expect(squadRows()).toHaveLength(before.length);
    expect(screen.getByText(warning)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
    answer('/api/squads', [squad('Docs')]);
    answer(rosterPath('Docs'), [inSquad('Lead', 'leader')]);
    await pullToRefresh(screen.getByTestId('squad-rows'));
    await phone.pass('2 seconds');
    expect(squadRows()).toHaveLength(1);
    expect(screen.queryByText(warning)).not.toBeOnTheScreen();
  });

  test('gives the count and no state of a squad whose members could not be read', async () => {
    phone.answer(rosterPath('Dev'), () => json(404, { error: 'gone' }));
    await open('/workspace/squads');
    expect(squadRows()[0]).toBe('Dev team. Led by Lead, 5 members. What Dev does.');
  });

  test('never shows another workspace’s squads after a switch', async () => {
    await open('/workspace/squads');
    const later = phone.hold('/api/squads');

    await press('Workspace: Acme. Switch workspace');
    await act(async () => screen.getByRole('radio', { name: /^Beta/ }).props.onClick());
    await press('Switch to Beta');
    await phone.pass('2 seconds');

    expect(squadRows()).toEqual([]);
    await later.release(() => json(200, []));
  });
});

describe('a squad’s page', () => {
  test('gives way to the other workspace’s list after a switch', async () => {
    //* Given
    await open('/workspace/squads');
    await press(/^Dev team/);
    expect(routes()).toEqual(['Home', 'Team', 'Squads', 'Squad']);
    answer('/api/squads', [squad('Other')]);
    answer(rosterPath('Other'), [inSquad('Lead', 'leader')]);

    //* When
    await press('Workspace: Acme. Switch workspace');
    await act(async () => screen.getByRole('radio', { name: /^Beta/ }).props.onClick());
    await press('Switch to Beta');
    await phone.pass('3 seconds');

    //* Then
    expect(routes()).toEqual(['Home', 'Team', 'Squads']);
    expect(squadRow('Other')).toBeOnTheScreen();
  });

  test('has its members, how work moves and its instructions, in that order', async () => {
    await open('/workspace/squads');
    await press(/^Dev team/);

    expect(routes()).toEqual(['Home', 'Team', 'Squads', 'Squad']);
    const headings = screen.getAllByRole('heading').map(({ props }) => props.children);
    expect(headings.slice(-5).flat()).toEqual(
      expect.arrayContaining(['Members', 'How work moves', 'Instructions', 'Squads']),
    );
    const texts = screen
      .getAllByText(
        /^(Dev team|Led by Lead · 5 members|What Dev does|Members|How work moves|Instructions)$/,
      )
      .map(({ props }) => props.children);
    expect(texts).toEqual([
      'Dev team',
      'Led by Lead · 5 members',
      'What Dev does',
      'Members',
      'How work moves',
      'Instructions',
    ]);
  });

  test('lists the leader first, then the rest as they joined, each with its role and state', async () => {
    await open('/workspace/squads/Dev');

    expect(memberRows()).toEqual([
      'Lead, Idle. Leader, release-captain.',
      'Busy, Working. implementer. ACM-1, Review the form, 8 min.',
      'Dana Reyes. Person, reviewer.',
      'Agent not shown. tester. It may be archived or private.',
      expect.stringMatching(/^Broken, Failed\./),
    ]);
  });

  test('says Leader alone for the role the server gives the one that leads', async () => {
    await open('/workspace/squads/Docs');
    expect(memberRows()).toEqual(['Lead, Idle. Leader.']);
  });

  test('opens agents only, and offers nothing that changes the squad', async () => {
    await open('/workspace/squads/Dev');
    const buttons = screen
      .getAllByRole('button')
      .map(({ props }) => props.accessibilityLabel as string)
      .filter((name) => name !== undefined);
    expect(buttons.filter((name) => /^(Lead|Busy|Broken|Dana|Agent not)/.test(name))).toHaveLength(
      3,
    );
    expect(buttons.join('\n')).not.toMatch(/assign|add|remove|edit|new/i);
    expect(screen.queryAllByRole('radio')).toEqual([]);
  });

  test('opens the page of the agent that was tapped, by its ID', async () => {
    answer('/api/agents', [agent('Lead'), agent('Busy', { id: 'agent-7' })]);
    answer(rosterPath('Dev'), [inSquad('Lead'), inSquad('agent-7')]);
    await open('/workspace/squads/Dev');
    await press(/^Busy, /);
    expect(navigation.getCurrentRoute()).toMatchObject({
      name: 'Agent',
      params: { agent: 'agent-7' },
    });
  });

  test('comes Back from a member with the instructions still open', async () => {
    //* Given
    await open('/workspace/squads');
    await press(/^Dev team/);
    await phone.pass('2 seconds');
    expect(screen.getByText(/Step 1/).props.numberOfLines).toBe(6);
    await press('Show all');
    const before = squadRequests().length;

    //* When
    await press(/^Busy, /);
    expect(routes()).toEqual(['Home', 'Team', 'Squads', 'Squad', 'Agent']);
    await phone.pass('2 seconds');
    await back();

    //* Then
    expect(screen.getByText(/Step 9/).props.numberOfLines).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeOnTheScreen();
    expect(squadRequests()).toHaveLength(before);
  });

  test.each([
    [
      'direct',
      'Members hand off directly',
      ['3 times', '20 times in 24 hours', 'goes back to Lead'],
    ],
    ['leader', 'The leader assigns every step', []],
    ['relay', 'Not known', []],
  ])('states how work moves for the mode %s', async (mode, title, limits) => {
    answer('/api/squads', [squad('Docs', { handoff_mode: mode })]);
    await open('/workspace/squads/Docs');
    expect(screen.getByText(title)).toBeOnTheScreen();
    for (const limit of limits) expect(screen.getByText(new RegExp(limit))).toBeOnTheScreen();
    expect(screen.queryByText('Limits') === null).toBe(limits.length === 0);
  });

  test('says that it has no instructions and no members', async () => {
    answer('/api/squads', [squad('Docs', { instructions: '', member_count: 0 })]);
    answer(rosterPath('Docs'), []);
    await open('/workspace/squads/Docs');
    expect(screen.getByText('No instructions')).toBeOnTheScreen();
    expect(screen.getByText('No members yet. Members are added in Multica.')).toBeOnTheScreen();
  });

  test('says that the members did not load, and loads them on another try', async () => {
    phone.answer(rosterPath('Dev'), () => json(404, { error: 'gone' }));
    await open('/workspace/squads/Dev');
    expect(screen.getByText('The members could not be loaded.')).toBeOnTheScreen();
    expect(memberRows()).toEqual([]);

    answer(rosterPath('Dev'), [inSquad('Lead', 'leader')]);
    await press('Try again');
    await phone.pass('2 seconds');

    expect(memberRows()).toEqual(['Lead, Idle. Leader.']);
  });

  test('keeps members that could not be read again, and says so with their date', async () => {
    await open('/workspace/squads/Dev');
    phone.answer(rosterPath('Dev'), () => json(404, { error: 'gone' }));

    await phone.event('squad:updated');
    await phone.pass('3 seconds');

    expect(screen.getByText('The members could not be refreshed.')).toBeOnTheScreen();
    expect(screen.getByText(/^Updated \d\d:10/)).toBeOnTheScreen();
    expect(memberRows()).toHaveLength(5);
  });

  test('says that its squad is gone while open, and leads back to the list', async () => {
    await open('/workspace/squads/Dev');
    answer('/api/squads', [squad('Docs')]);

    await phone.event('squad:deleted');
    await phone.pass('3 seconds');

    expect(screen.getByText('This squad is no longer in the workspace.')).toBeOnTheScreen();
    await press('Back to squads');
    expect(routes()).toEqual(['Home', 'Team', 'Squads']);
    expect(squadRows()).toHaveLength(1);
  });

  test.each([
    ['one column upright', 360, 1, false],
    ['two on its side', 800, 1, true],
    ['one on its side at 200% text', 800, 2, false],
  ])('has %s, with the members at the right', async (_name, width, fontScale, two) => {
    await phoneOf(width, fontScale);
    await open('/workspace/squads/Dev');

    const page = screen.getByTestId('squad-page');
    expect(StyleSheet.flatten(page.props.style).flexDirection ?? 'column').toBe(
      two ? 'row' : 'column',
    );
    if (two) {
      const left = within(screen.getByTestId('squad-left'));
      const right = within(screen.getByTestId('squad-right'));
      for (const words of ['Dev team', 'How work moves', 'Instructions'])
        expect(left.getByText(words)).toBeOnTheScreen();
      expect(right.getByText('Members')).toBeOnTheScreen();
      expect(scrollerOf(right.getByText('Members'))).toBe(scrollerOf(left.getByText('Dev team')));
    }
  });

  test('cuts no words once the text is larger', async () => {
    await phoneOf(360, 2);
    await open('/workspace/squads/Dev');
    const cut = within(screen.getByTestId('member Busy'))
      .getAllByText(/./)
      .filter(({ props }) => props.numberOfLines !== undefined);
    expect(cut).toEqual([]);
  });
});

describe('the squads offline', () => {
  test('all open from the phone after a restart, dated and with nothing told as live', async () => {
    //* Given
    await open();
    await phone.disconnect();
    await phone.restart({ at: '/workspace/team' });
    await phone.pass(dateDelay);

    //* When
    await press(/^Squads/);

    //* Then
    expect(squadRows()).toHaveLength(2);
    expect(screen.getAllByText(/^Updated \d\d:10/)).not.toEqual([]);
    for (const [name, members] of [
      [/^Dev team/, 5],
      [/^Docs team/, 1],
    ] as const) {
      await press(name);
      expect(memberRows()).toHaveLength(members);
      expect(memberRows().join('\n')).not.toMatch(/\d min/);
      expect(screen.getAllByText(/^Updated \d\d:10/)).not.toEqual([]);
      await back();
    }
  });
});

describe('a squad’s row offline', () => {
  const restartOffline = async () => {
    await phone.disconnect();
    await phone.restart({ at: '/workspace/squads' });
    await phone.pass(dateDelay);
  };

  test('has a mark for its saved state that is not the live one', async () => {
    await open('/workspace/squads');
    const live = symbols(squadRow('Dev'));
    expect(live).not.toEqual([]);

    await restartOffline();

    expect(within(squadRow('Dev')).getByText(/1 needs attention/)).toBeOnTheScreen();
    expect(symbols(squadRow('Dev'))).not.toEqual(live);
  });

  test('keeps its picture after the workspace’s logo changed', async () => {
    //* Given
    const workspaceWith = (logo: string) =>
      answer('/api/workspaces', [
        { id: 'a', name: 'Acme', slug: 'acme', avatar_url: `https://cdn.test${logo}` },
      ]);
    for (const path of ['/one.png', '/two.png', '/dev.png']) phone.answer(path, () => imageReply());
    workspaceWith('/one.png');
    answer('/api/squads', [squad('Dev', { avatar_url: 'https://cdn.test/dev.png' })]);
    await open('/workspace/squads');
    expect(images(squadRow('Dev'))).toHaveLength(1);

    //* When
    workspaceWith('/two.png');
    await phone.restart({ at: '/workspace/squads' });
    await phone.pass('3 seconds');
    expect(phone.sent()).toContain('/two.png');
    await restartOffline();

    //* Then
    expect(images(squadRow('Dev'))).toHaveLength(1);
  });
});

describe('the requests for squads', () => {
  const whole = ['/api/squads', rosterPath('Dev'), rosterPath('Docs')];
  const since = (before: number) => squadRequests().slice(before).sort();

  test('are sent once as the list or a squad opens, and as the list is pulled down', async () => {
    await open();
    for (const act of [
      () => press(/^Squads/),
      () => press(/^Dev team/),
      () => pullToRefresh(screen.getByTestId('squad-page')),
    ]) {
      const before = squadRequests().length;
      await act();
      await phone.pass('3 seconds');
      expect(since(before)).toEqual(whole);
    }
  });

  test('are not sent for what an agent does, which its squad shows all the same', async () => {
    await open('/workspace/squads');
    const before = squadRequests().length;
    answer('/api/agents', [agent('Lead', { status: 'error' }), agent('Busy'), agent('Broken')]);
    answer('/api/agent-task-snapshot', []);

    await phone.event('agent:status');
    await phone.event('task:completed');
    await phone.pass('3 seconds');

    expect(squadRequests()).toHaveLength(before);
    expect(squadRows()).toEqual([
      'Dev team. Led by Lead, 5 members. 1 needs attention. What Dev does.',
      'Docs team. Led by Lead, 1 member. 1 needs attention.',
    ]);
  });
});

describe('a link', () => {
  test.each([
    ['/workspace/squads', ['Home', 'Team', 'Squads']],
    ['/workspace/squads/Dev', ['Home', 'Team', 'Squad']],
  ])('to %s has Team home and Home on its way back, once each', async (path, stack) => {
    await open(path);
    expect(routes()).toEqual(stack);
    await act(async () => openUrl(path));
    expect(routes()).toEqual(stack);
    for (let left = stack.length - 1; left > 0; left -= 1) {
      await back();
      expect(routes()).toEqual(stack.slice(0, left));
    }
  });
});
