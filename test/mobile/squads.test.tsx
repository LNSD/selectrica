/** @module-tag integration */
import { act, screen, within } from '@testing-library/react-native';
import { UrlParams } from 'effect/http';
import { StyleSheet, type TextStyle } from 'react-native';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { resetAllMocks, setDimensions } from 'vitest-native/helpers';
import { dateDelay } from '../../src/app/request-state/list-view';
import { unreadableItemText } from '../../src/app/request-state/messages';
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
const issue = (key: string, minutes: number, over: object = {}) => ({
  identifier: key,
  title: `Title of ${key}`,
  status: 'in_progress',
  status_name: '',
  updated_at: minutesAgo(minutes),
  ...over,
});
/** Answers with the issues of each squad named, and none of any other's. */
const giveWork = (work: Readonly<Record<string, ReadonlyArray<object>>>) =>
  phone.answer('/api/issues', ({ urlParams }) => {
    const query = new URLSearchParams(UrlParams.toString(urlParams));
    const id = (query.get('assignee_filters') ?? '').replace('squad:', '');
    const issues = (work[id] ?? []).map((entry) => ({
      assignee_type: 'squad',
      assignee_id: id,
      ...entry,
    }));
    return json(200, { issues, total: issues.length });
  });
/** When each of the latest issues changed, as its row draws it. */
const workAsides = () =>
  within(screen.getByTestId('work rows'))
    .queryAllByText(/^(\d\d:\d\d|\d+ (min|h) ago)/)
    .map(({ props }) => props.children as string);
const workTitles = () => screen.queryAllByTestId(/^work Title of/).map(({ props }) => props.testID);
const workRequests = () => phone.sent().filter((path) => path === '/api/issues');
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

  test('keeps its counts on a copy that may be out of date', async () => {
    await open();
    await phone.disconnect();
    await phone.restart({ at: '/workspace/team' });
    await phone.pass(dateDelay);
    expect(tile()).toBe('Squads, 2 squads · 1 needs attention');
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
    await act(async () => screen.getByRole('button', { name: /^Beta/ }).props.onClick());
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
    await act(async () => screen.getByRole('button', { name: /^Beta/ }).props.onClick());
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

  test('says why a member cannot start, and never that it is idle', async () => {
    answer('/api/runtimes', [
      { id: 'studio', name: 'claude (studio)', runtime_mode: 'local', status: 'offline' },
    ]);
    answer('/api/agent-task-snapshot', [
      { id: 'task-2', agent_id: 'Lead', status: 'queued', created_at: minutesAgo(8) },
    ]);
    await open('/workspace/squads/Dev');

    expect(memberRows()[0]).toMatch(/^Lead, Waiting for its computer\./);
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
    expect(screen.getByText(/^Saved \d\d:10/)).toBeOnTheScreen();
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
  ])(
    'has %s, with the members and then their work at the right',
    async (_name, width, fontScale, two) => {
      giveWork({ Dev: [issue('ACM-9', 6)] });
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
        const headings = right.getAllByText(/^(Members|Latest issues)$/);
        expect(headings.map(({ props }) => props.children)).toEqual(['Members', 'Latest issues']);
        expect(scrollerOf(right.getByText('Members'))).toBe(scrollerOf(left.getByText('Dev team')));
      }
    },
  );

  test('cuts no words once the text is larger', async () => {
    await phoneOf(360, 2);
    await open('/workspace/squads/Dev');
    const cut = within(screen.getByTestId('member Busy'))
      .getAllByText(/./)
      .filter(({ props }) => props.numberOfLines !== undefined);
    expect(cut).toEqual([]);
  });
});

describe('the latest issues on a squad’s page', () => {
  const askedToWait = () => json(429, {}, { 'retry-after': '900' });
  const work = [
    issue('ACM-9', 6),
    issue('ACM-7', 120, { status: 'custom_2', status_name: 'Waiting for design' }),
  ];

  test('stands between the members and how work moves, the last changed first, to read only', async () => {
    giveWork({ Dev: work });
    await open('/workspace/squads/Dev');

    const texts = screen
      .getAllByText(/^(Members|Latest issues|ACM-[79].*|Title of .*|.* ago|How work moves)$/)
      .map(({ props }) => props.children);
    expect(texts).toEqual([
      'Members',
      'Latest issues',
      'ACM-9 · In progress',
      '6 min ago',
      'Title of ACM-9',
      'ACM-7 · Waiting for design',
      '2 h ago',
      'Title of ACM-7',
      'How work moves',
    ]);
    expect(screen.getByText('Title of ACM-9').props.numberOfLines).toBe(2);
    const rows = screen.getByTestId('work rows');
    expect(within(rows).queryAllByRole('button')).toEqual([]);
    expect(rows.queryAll(({ props }) => props.onClick !== undefined)).toEqual([]);
  });

  test('is one line of text with the time in it, and whole titles, once the text is larger', async () => {
    giveWork({ Dev: work });
    await phoneOf(360, 2);
    await open('/workspace/squads/Dev');
    expect(screen.getByText('ACM-9 · In progress · 6 min ago')).toBeOnTheScreen();
    expect(screen.getByText('Title of ACM-9').props.numberOfLines).toBeUndefined();
  });

  test('reads each issue as one item that says what the time is', async () => {
    giveWork({ Dev: work });
    await open('/workspace/squads/Dev');
    expect(
      screen.getByLabelText('ACM-9, In progress. changed 6 min ago. Title of ACM-9.'),
    ).toBeOnTheScreen();
  });

  test('says that there is none', async () => {
    await open('/workspace/squads/Docs');
    expect(screen.getByText('No issue has been given to this squad yet.')).toBeOnTheScreen();
  });

  test('says that it loads, in room for its rows, and then takes the height they have', async () => {
    //* Given
    const reply = phone.hold('/api/issues');
    await open('/workspace/squads/Dev');
    expect(screen.getByText('Loading the latest issues…')).toBeOnTheScreen();
    expect(screen.getByText('How work moves')).toBeOnTheScreen();
    const room = () => StyleSheet.flatten(screen.getByTestId('work room').props.style).minHeight;
    const before = room();

    //* When
    giveWork({ Dev: work });
    const given = work.map((entry) => ({ ...entry, assignee_type: 'squad', assignee_id: 'Dev' }));
    await reply.release(() => json(200, { issues: given, total: 2 }));
    await phone.pass('2 seconds');

    //* Then
    expect(workTitles()).toHaveLength(2);
    expect(screen.queryByText('Loading the latest issues…')).not.toBeOnTheScreen();
    expect(before).toBeGreaterThan(0);
    expect(screen.queryByTestId('work room')).not.toBeOnTheScreen();
  });

  test('of a squad with no issues leaves no room under its line, on a first visit and the next', async () => {
    const reply = phone.hold('/api/issues');
    await open('/workspace/squads/Docs');
    expect(screen.getByTestId('work room')).toBeOnTheScreen();
    await reply.release(() => json(200, { issues: [], total: 0 }));
    await phone.pass('2 seconds');
    const none = 'No issue has been given to this squad yet.';
    expect(screen.getByText(none)).toBeOnTheScreen();
    expect(screen.queryByTestId('work room')).not.toBeOnTheScreen();

    await back();
    await act(async () => openUrl('/workspace/squads/Docs'));
    await phone.pass('2 seconds');
    expect(screen.getByText(none)).toBeOnTheScreen();
    expect(screen.queryByTestId('work room')).not.toBeOnTheScreen();
  });

  test('keeps room for five rows of two-line titles, with each line rounded up to whole pixels', async () => {
    //* Given
    const scale = 2.625;
    await act(async () => setDimensions({ width: 411, height: 914, scale, fontScale: 1 }));
    const five = [1, 2, 3, 4, 5].map((minutes) => issue(`ACM-${minutes}`, minutes));

    //* When
    const reply = phone.hold('/api/issues');
    await open('/workspace/squads/Dev');
    const room = StyleSheet.flatten(screen.getByTestId('work room').props.style).minHeight;
    giveWork({ Dev: five });
    const given = five.map((entry) => ({ ...entry, assignee_type: 'squad', assignee_id: 'Dev' }));
    await reply.release(() => json(200, { issues: given, total: 5 }));
    await phone.pass('2 seconds');

    //* Then
    const styleOf = ({ props }: { props: { style?: unknown } }): TextStyle =>
      StyleSheet.flatten(props.style as TextStyle) ?? {};
    const heights = five.map(({ identifier, title }) => {
      const row = screen.getByTestId(`work ${title}`);
      const line = (text: RegExp | string) =>
        Math.ceil(Number(styleOf(within(row).getByText(text)).lineHeight) * scale) / scale;
      const { paddingVertical, borderBottomWidth = 0 } = styleOf(row);
      const words = line(new RegExp(`^${identifier} ·`)) + 2 * line(title);
      return words + 2 * Number(paddingVertical) + borderBottomWidth;
    });
    expect(room).toBeCloseTo(heights.reduce((sum, height) => sum + height));
  });

  test('keeps no room once the first load fails', async () => {
    const reply = phone.hold('/api/issues');
    await open('/workspace/squads/Dev');
    expect(screen.getByTestId('work room')).toBeOnTheScreen();

    phone.answer('/api/issues', askedToWait);
    await reply.release(askedToWait);
    await phone.pass('2 seconds');

    expect(screen.getByText('Couldn’t load the latest issues.')).toBeOnTheScreen();
    expect(screen.queryByTestId('work room')).not.toBeOnTheScreen();
  });

  test('answers a try before the time the server stated by saying when to, and sends nothing', async () => {
    phone.answer('/api/issues', askedToWait);
    await open('/workspace/squads/Dev');
    const before = workRequests().length;

    await press('Try again');
    await phone.pass('1 second');

    expect(screen.getByText(/^Not sent\. You can try again at/)).toBeOnTheScreen();
    expect(workRequests()).toHaveLength(before);
  });

  test('says why it did not load and loads on another try, and the rest of the page stays', async () => {
    phone.answer('/api/issues', () => json(200, { wrong: true }));
    await open('/workspace/squads/Dev');
    expect(screen.getByText('Couldn’t load the latest issues.')).toBeOnTheScreen();
    expect(memberRows()).toHaveLength(5);
    expect(screen.getByText('How work moves')).toBeOnTheScreen();

    giveWork({ Dev: work });
    await press('Try again');
    await phone.pass('2 seconds');

    expect(workTitles()).toHaveLength(2);
    expect(screen.queryByText('Couldn’t load the latest issues.')).not.toBeOnTheScreen();
  });

  test.each([
    ['the reply cannot be read', () => json(200, { wrong: true })],
    ['the server asks to wait', askedToWait],
  ])('keeps its rows, each with the time it changed, when %s', async (_name, reply) => {
    giveWork({ Dev: work });
    await open('/workspace/squads/Dev');
    phone.answer('/api/issues', reply);

    await phone.event('issue:updated');
    await phone.pass('3 seconds');

    expect(workTitles()).toHaveLength(2);
    // Counted from what may be out of date, how long ago would be wrong.
    expect(workAsides()).toEqual([
      expect.stringMatching(/\d\d:0\d/),
      expect.stringMatching(/\d\d:1\d/),
    ]);
    expect(screen.queryByText(/last known/)).not.toBeOnTheScreen();
    expect(screen.getByLabelText(/^ACM-9, In progress\. changed .*\d\d:0\d/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  });

  test('says under its rows that the server failed this read, and nothing more once it answers', async () => {
    giveWork({ Dev: work });
    await open('/workspace/squads/Dev');
    phone.answer('/api/issues', () => json(500, {}));
    await phone.event('issue:updated');
    await phone.pass('3 seconds');
    expect(workTitles()).toHaveLength(2);
    expect(screen.getByText('Couldn’t load the latest issues.')).toBeOnTheScreen();

    giveWork({ Dev: work });
    await phone.event('issue:updated');
    await phone.pass('10 seconds');
    expect(screen.queryByText('Couldn’t load the latest issues.')).not.toBeOnTheScreen();
    expect(workTitles()).toHaveLength(2);
  });

  test('says that an issue could not be shown, and not that there is none', async () => {
    phone.answer('/api/issues', () => json(200, { issues: [{ id: 'wrong' }], total: 1 }));
    await open('/workspace/squads/Dev');
    const rows = within(screen.getByTestId('work rows'));
    expect(rows.getByText(unreadableItemText)).toBeOnTheScreen();
    expect(screen.queryByText('No issue has been given to this squad yet.')).not.toBeOnTheScreen();
  });

  test('is left out, and the rest of the page is not, by a server too old to give it', async () => {
    phone.answer('/api/issues', () =>
      json(200, {
        issues: [issue('ACM-1', 1, { assignee_type: 'agent', assignee_id: 'Busy' })],
        total: 1,
      }),
    );
    await open('/workspace/squads/Dev');
    expect(screen.queryByText('Latest issues')).not.toBeOnTheScreen();
    expect(screen.queryByText(/ACM-1$/)).not.toBeOnTheScreen();
    expect(memberRows()).toHaveLength(5);
    expect(screen.getByText('How work moves')).toBeOnTheScreen();
  });

  test('is read once as the page is pulled down', async () => {
    await open('/workspace/squads/Dev');
    const before = workRequests().length;
    await pullToRefresh(screen.getByTestId('squad-page'));
    await phone.pass('3 seconds');
    expect(workRequests()).toHaveLength(before + 1);
  });

  test('shows offline when each issue changed if this phone read it, and else says that it is not saved', async () => {
    //* Given
    giveWork({ Dev: work, Docs: work });
    await open('/workspace/squads');
    await press(/^Dev team/);
    await phone.pass('2 seconds');
    expect(workTitles()).toHaveLength(2);

    //* When
    await phone.disconnect();
    await phone.restart({ at: '/workspace/squads' });
    await phone.pass(dateDelay);
    await press(/^Dev team/);
    await phone.pass('1 second');

    //* Then
    const part = within(screen.getByTestId('work rows'));
    expect(workTitles()).toHaveLength(2);
    expect(part.getByText('ACM-7 · Waiting for design')).toBeOnTheScreen();
    expect(workAsides()).toHaveLength(2);
    expect(new Set(workAsides()).size).toBe(2);
    for (const aside of workAsides()) expect(aside).toMatch(/^\d\d:\d\d/);
    expect(screen.queryByText(/last known/)).not.toBeOnTheScreen();
    expect(screen.queryByText(/^Not saved on this phone/)).not.toBeOnTheScreen();
    expect(part.queryByText(/ago/)).not.toBeOnTheScreen();
    await back();
    await press(/^Docs team/);
    await phone.pass('1 second');
    expect(
      screen.getByText('Not saved on this phone. It shows here when you are back online.'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('work room')).not.toBeOnTheScreen();
    expect(workTitles()).toEqual([]);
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
    expect(screen.getAllByText(/^Saved \d\d:10/)).not.toEqual([]);
    for (const [name, members] of [
      [/^Dev team/, 5],
      [/^Docs team/, 1],
    ] as const) {
      await press(name);
      expect(memberRows()).toHaveLength(members);
      expect(memberRows().join('\n')).not.toMatch(/\d min/);
      expect(screen.getAllByText(/^Saved \d\d:10/)).not.toEqual([]);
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
