/** @module-tag integration */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { json } from '../../src/client/test-transport';
import { colorsOf } from '../../src/design/palette';
import { controlledPhone } from './controlled-phone';
import {
  goTo,
  heading,
  inBar,
  isRefreshing,
  openFromMenu,
  openSwitcher,
  placeLine,
  press,
  pullToRefresh,
  routes,
  scrollerOf,
  textsIn,
} from './helpers';
import { navigation, openUrl } from './render-app';
import { signedIn } from './signed-in';

const [autopilots, usage, squads, agents] = [
  '/api/autopilots',
  '/api/autopilots/usage',
  '/api/squads',
  '/api/agents',
];
const phone = controlledPhone(new Date(2026, 11, 24, 10, 42));
/** A time in December 2026, as the server sends it. */
const dec = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).toISOString();

const autopilot = (title: string, over: object = {}) => ({
  id: title,
  title,
  description: 'the prompt, which the app never shows',
  status: 'active',
  pause_reason: null,
  assignee_type: 'agent',
  assignee_id: 'builder',
  last_run_at: dec(24, 9),
  last_run_status: 'issue_created',
  next_run_at: dec(24, 18),
  trigger_kinds: ['schedule'],
  ...over,
});
const paused = { status: 'paused', next_run_at: undefined };
const failed = autopilot('Dependency audit', {
  last_run_status: 'failed',
  last_run_at: dec(24, 7),
  next_run_at: dec(25, 7),
});
const stopped = autopilot('Release notes', {
  ...paused,
  pause_reason: 'agent_runtime_required',
  assignee_id: 'scribe',
  last_run_at: dec(22, 16),
});
const skipped = autopilot('Stale PR sweep', {
  last_run_status: 'skipped',
  last_run_at: dec(24, 8, 30),
  next_run_at: dec(24, 12, 30),
});
const resting = autopilot('Backlog groomer', { ...paused, last_run_at: dec(12, 8) });
const triage = autopilot('Daily triage', { assignee_type: 'squad', assignee_id: 'triage' });

const answer = (...list: ReadonlyArray<unknown>) =>
  phone.answer(autopilots, () => json(200, { autopilots: list, total: list.length }));
/** What the phone's one record whose key ends in `end` holds. */
const stored = async (end: string) => {
  const [key, ...others] = (await AsyncStorage.getAllKeys()).filter((key) => key.endsWith(end));
  if (key === undefined || others.length > 0) throw new Error(`not one record ends in ${end}`);
  return JSON.parse((await AsyncStorage.getItem(key)) ?? '');
};
const requests = (path: string) => phone.sent().filter((sent) => sent === path).length;

/** The words with every time as on a 24-hour clock, whatever the locale of the test. */
const plain = (text: string) =>
  text
    .replace(/(\d\d):(\d\d)\s?(AM|PM)/g, (_, hour, minute, half) => {
      const inDay = (Number(hour) % 12) + (half === 'PM' ? 12 : 0);
      return `${String(inDay).padStart(2, '0')}:${minute}`;
    })
    .replace(/\b(Jan|Dec) (\d+)/g, '$2 $1');
const tile = async () => plain(await placeLine(/^Autopilots/));
/** Each group drawn, with what its rows say, in order. */
const groups = () =>
  screen.queryAllByTestId(/^group /).map((group) => [
    (group.props.testID as string).replace('group ', ''),
    ...within(group)
      .getAllByTestId(/^autopilot /)
      .map(({ props }) => plain(props.accessibilityLabel)),
  ]);
const expectNeedsYou = (count: number) => {
  const group = within(screen.getByTestId('group needs-you'));
  expect(group.getByRole('heading', { name: 'Needs you' })).toBeOnTheScreen();
  expect(group.getByText(String(count))).toBeOnTheScreen();
};
const rows = () => groups().flatMap(([, ...said]) => said);
const line = (start: RegExp) => {
  const found = screen.queryByText(start);
  return found === null ? undefined : plain(String(found.props.children));
};

const start = async () => {
  await phone.start();
  await phone.pass('1 second');
};
const open = async () => {
  await start();
  await goTo(/^Autopilots/);
  await phone.pass('1 second');
};
const back = () => act(async () => navigation.goBack());

beforeEach(async () => {
  await signedIn();
  phone.answer('/api/workspaces', () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  phone.answer(agents, () =>
    json(
      200,
      ['Builder', 'Scribe'].map((name) => ({
        id: name.toLowerCase(),
        workspace_id: 'a',
        name,
        status: 'idle',
        runtime_bound: true,
      })),
    ),
  );
  phone.answer(squads, () =>
    json(200, [{ id: 'triage', name: 'Triage squad', leader_id: 'builder', member_count: 1 }]),
  );
  phone.answer('/api/squads/triage/members', () =>
    json(200, [{ member_type: 'agent', member_id: 'builder', role: 'leader' }]),
  );
  answer(resting, skipped, stopped, failed);
});
afterEach(() => phone.reset());

describe('the line under the title of Autopilots', () => {
  test.each([
    [
      'needs the person',
      [failed, stopped, skipped],
      'Autopilots, 1 failed · 1 stopped · 1 scheduled',
    ],
    ['runs', [autopilot('Daily triage', { last_run_status: 'running' })], 'Autopilots, 1 running'],
    ['ran', [triage, resting], 'Autopilots, 1 scheduled · 1 paused'],
    [
      'is late',
      [autopilot('x', { next_run_at: dec(24, 10, 32) }), triage],
      'Autopilots, 1 late · 1 scheduled',
    ],
    ['is paused', [resting, { ...resting, id: 'other' }], 'Autopilots, 2 paused'],
    ['exists', [], 'Autopilots, None yet'],
  ])('says it when what is there %s', async (_, list, said) => {
    answer(...list);
    await start();
    expect(await tile()).toBe(said);
  });

  test('says only its name until the list has loaded, and after a failure', async () => {
    const list = phone.hold(autopilots);
    await start();
    expect(await tile()).toBe('Autopilots');
    phone.answer(autopilots, () => json(503, {}));
    await list.release(() => json(503, {}));
    await phone.pass('5 seconds');
    expect(await tile()).toBe('Autopilots');
  });

  test('says until when runs wait once the allowance is used up', async () => {
    answer(triage);
    phone.answer(usage, () =>
      json(200, { action: 'enforce', reached: true, reset_at: new Date(2027, 0, 1).toISOString() }),
    );
    await start();
    expect(await tile()).toBe('Autopilots, 1 scheduled');
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    expect(screen.getByText('Run allowance used up')).toBeOnTheScreen();
    expect(line(/^Scheduled runs wait/)).toBe(
      'Scheduled runs wait until 1 Jan. Nothing here is broken.',
    );
    expect(rows()).toEqual(['Daily triage. Next after 1 Jan. Triage squad.']);
  });

  test('asks for nothing of its own when it is drawn again', async () => {
    await start();
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    const before = phone.sent().length;
    await openFromMenu(/^Settings/);
    await back();
    expect(await tile()).toBe('Autopilots, 1 failed · 1 stopped · 1 scheduled · 1 paused');
    expect(phone.sent()).toHaveLength(before);
  });
});

describe('the Autopilots list, a place', () => {
  test('puts what needs a person first, each with how it stands and who runs it', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'Autopilots' })).toBeOnTheScreen();
    expect(routes()).toEqual(['Places:Autopilots']);
    expect(groups()).toEqual([
      [
        'needs-you',
        'Dependency audit. Failed 07:00 · next tomorrow 07:00. Builder.',
        'Release notes. Stopped by the server: its agent has no runtime. Scribe.',
      ],
      ['next-up', 'Stale PR sweep. Skipped 08:30 · next 12:30. Builder.'],
      ['paused', 'Backlog groomer. Paused · last ran 12 Dec 08:00. Builder.'],
    ]);
    expectNeedsYou(2);
    // Current, it says no time.
    expect(line(/^(Updated|Saved) /)).toBeUndefined();
  });

  test('has no control that changes an autopilot: each row only opens its page, beside New chat', async () => {
    await open();
    const names = (role: 'button' | 'radio') =>
      screen.getAllByRole(role).map(({ props }) => plain(props.accessibilityLabel));
    expect(names('button')).toEqual([...rows(), 'New chat']);
    expect(names('radio')).toEqual(['All 4', 'Active 2', 'Paused 2']);
  });

  test('narrowed to Paused keeps the stopped and the paused, still in their groups', async () => {
    await open();
    await act(async () => screen.getByRole('radio', { name: 'Paused 2' }).props.onClick());
    expect(screen.getByRole('radio', { name: 'Paused 2' })).toBeChecked();
    expect(groups().map(([group, ...said]) => [group, said.length])).toEqual([
      ['needs-you', 1],
      ['paused', 1],
    ]);
    expectNeedsYou(1);
  });

  test('keeps what it is narrowed to after a visit to another place', async () => {
    //* Given
    await open();
    await userEvent.press(screen.getByRole('radio', { name: 'Paused 2' }));

    //* When
    await goTo(/^Team/);
    expect(routes()).toEqual(['Places:Team']);
    await goTo(/^Autopilots/);
    await phone.pass('1 second');

    //* Then
    expect(screen.getByRole('radio', { name: 'Paused 2' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'All 4' })).not.toBeChecked();
    expect(groups().map(([group]) => group)).toEqual(['needs-you', 'paused']);
  });

  test('tells a failed one from a scheduled one and one that never ran by its symbol and colour', async () => {
    //* Given
    answer(
      failed,
      triage,
      autopilot('Never', {
        last_run_at: undefined,
        last_run_status: undefined,
        next_run_at: undefined,
        trigger_kinds: [],
      }),
    );

    //* When
    await open();

    //* Then
    const colors = colorsOf('selectric', 'L');
    const markOf = (title: string) => {
      const [mark] = screen
        .getByTestId(`autopilot ${title}`)
        .queryAll(({ props }) => props.className?.includes('lucide-'));
      return { icon: mark?.props.className.split(' '), color: mark?.props.stroke };
    };
    for (const [title, icon, color] of [
      ['Dependency audit', 'lucide-circle-x', colors.failed],
      ['Daily triage', 'lucide-clock', colors.offline],
      ['Never', 'lucide-circle', colors.offline],
    ] as const)
      expect(markOf(title)).toEqual({ icon: expect.arrayContaining([icon]), color });
    expect(rows()).toEqual([
      'Dependency audit. Failed 07:00 · next tomorrow 07:00. Builder.',
      'Daily triage. Today 18:00. Triage squad.',
      'Never. Not run yet. Builder.',
    ]);
    expect(screen.getByText('1 failed · 1 scheduled · 1 on request')).toBeOnTheScreen();
  });

  test('draws the title of a failed one, how it stands and who runs it', async () => {
    await open();

    const row = within(screen.getByTestId('autopilot Dependency audit'));
    expect(row.getByText('Dependency audit')).toBeOnTheScreen();
    expect(plain(String(row.getByText(/^Failed /).props.children))).toBe(
      'Failed 07:00 · next tomorrow 07:00 ·',
    );
    expect(row.getByText('Builder')).toBeOnTheScreen();
  });

  test('fills the chosen chip alone and sets its label in bold, wherever the choice goes', async () => {
    //* Given
    const { selected } = colorsOf('selectric', 'L');
    /** The chips drawn with the fill, and those drawn with the bold label. */
    const drawn = () => {
      const chips = screen.getAllByRole('radio').map((chip) => {
        const name: string = chip.props.accessibilityLabel;
        const { fontFamily } = StyleSheet.flatten(within(chip).getByText(name).props.style);
        const { backgroundColor } = StyleSheet.flatten(chip.props.style);
        return {
          name,
          isFilled: backgroundColor === selected,
          isBold: fontFamily === 'Inter-Bold',
        };
      });
      return {
        filled: chips.filter(({ isFilled }) => isFilled).map(({ name }) => name),
        bold: chips.filter(({ isBold }) => isBold).map(({ name }) => name),
      };
    };
    await open();
    expect(drawn()).toEqual({ filled: ['All 4'], bold: ['All 4'] });

    //* When
    await userEvent.press(screen.getByRole('radio', { name: 'Paused 2' }));

    //* Then
    expect(drawn()).toEqual({ filled: ['Paused 2'], bold: ['Paused 2'] });
  });

  test('marks what ran since the last visit until the person leaves, then no more', async () => {
    await open();
    expect(line(/^Since /)).toBeUndefined();
    await back();
    await phone.pass('10 minutes');
    answer(
      resting,
      stopped,
      { ...skipped, last_run_status: 'failed', last_run_at: dec(24, 10, 45) },
      { ...triage, last_run_at: dec(24, 10, 46) },
    );
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    expect(line(/^Since /)).toBe('Since 10:42: 1 failed, 1 ran');
    expect(rows().filter((said) => said.includes(', new.'))).toEqual([
      'Stale PR sweep, new. Failed 10:45 · next 12:30. Builder.',
      'Daily triage, new. Made an issue 10:46 · next 18:00. Triage squad.',
    ]);
    expect(screen.getAllByText('New')).toHaveLength(2);
    // A reload during the visit does not end it.
    await phone.event('autopilot:updated');
    await phone.pass('1 second');
    expect(screen.getAllByText('New')).toHaveLength(2);

    await back();
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    expect(screen.queryByText('New')).not.toBeOnTheScreen();
    expect(line(/^Since /)).toBeUndefined();
  });

  test.each([
    ['keeps', '299 seconds', ['Stale PR sweep', 'Daily triage']],
    ['ends', '300 seconds', ['Daily triage']],
  ] as const)('%s the visit when the person is away for %s', async (_, away, marked) => {
    //* Given
    const marks = () => rows().flatMap((said) => /^(.*), new\./.exec(said)?.[1] ?? []);
    answer(skipped, triage);
    await open();
    await back();
    await phone.pass('10 minutes');
    const ran = { ...skipped, last_run_at: dec(24, 10, 46) };
    answer(ran, triage);
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    expect(marks()).toEqual(['Stale PR sweep']);

    //* When
    await phone.app('background');
    await phone.pass(away);
    answer(ran, { ...triage, last_run_at: dec(24, 10, 54) });
    await phone.app('active');
    await phone.event('autopilot:updated');
    await phone.pass('10 seconds');

    //* Then
    expect(marks()).toEqual(marked);
    expect(line(/^Since /)).toBeDefined();
  });

  test('marks what ran while the app was away, over a list left open', async () => {
    answer(triage);
    await open();
    await phone.app('background');
    await phone.pass('10 seconds');
    const seconds = new Date(2026, 11, 24, 10, 42, 10).toISOString();
    answer({ ...triage, last_run_at: seconds, last_run_status: 'failed' });
    // It loads while nobody looks, which does not count as shown.
    await phone.event('autopilot:updated');
    await phone.pass('1 second');
    expect(rows()[0]).toMatch(/Failed 10:42/);
    await phone.pass('10 minutes');
    await phone.app('active');
    await phone.pass('10 seconds');
    expect(rows()[0]).toMatch(/^Daily triage, new\. Failed 10:42/);
    expect(line(/^Since /)).toBe('Since 10:42: 1 failed');

    await back();
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    expect(screen.queryByText('New')).not.toBeOnTheScreen();
  });

  test('says "state not known" and a stop with no reason, never a blank or a guess', async () => {
    answer(
      { ...triage, last_run_status: 'pondering', assignee_id: 'gone' },
      { ...stopped, pause_reason: 'moon_phase', assignee_id: 'gone' },
      { id: 7 },
    );
    await open();
    expect(rows()).toEqual([
      'Release notes. Stopped by the server. Agent name not known.',
      'Daily triage. Last run 09:00, state not known to this app · next 18:00. Squad name not known.',
    ]);
    expect(screen.getByText('This item could not be shown.')).toBeOnTheScreen();
  });

  test('says how one comes to be when there are none', async () => {
    answer();
    await open();
    expect(screen.getByText('No autopilots yet')).toBeOnTheScreen();
    expect(screen.queryByRole('radio')).not.toBeOnTheScreen();
  });

  test('never says there are none when it could read none of them', async () => {
    answer({ id: 7 });
    await open();
    expect(screen.queryByText('No autopilots yet')).not.toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'All 0' })).toBeOnTheScreen();
  });

  test.each([
    ['its request fails', () => json(503, {})],
    ['some is left', () => json(200, { reached: false, reset_at: dec(31, 0) })],
    ['it has started again', () => json(200, { reached: true, reset_at: dec(24, 10) })],
  ])('says nothing of the allowance when %s', async (_, reply) => {
    phone.answer(usage, reply);
    answer(triage);
    await open();
    expect(screen.queryByText('Run allowance used up')).not.toBeOnTheScreen();
    expect(rows()).toEqual(['Daily triage. Today 18:00. Triage squad.']);
  });
});

describe('the Autopilots list, kept current', () => {
  test('says nothing more of the allowance once a later request for it fails', async () => {
    answer(triage);
    phone.answer(usage, () =>
      json(200, { reached: true, reset_at: new Date(2027, 0, 1).toISOString() }),
    );
    await open();
    expect(screen.getByText('Run allowance used up')).toBeOnTheScreen();
    phone.answer(usage, () => json(503, {}));
    await pullToRefresh(screen.getByText('Next up'));
    await phone.pass('2 seconds');
    expect(screen.queryByText('Run allowance used up')).not.toBeOnTheScreen();
    expect(rows()).toEqual(['Daily triage. Today 18:00. Triage squad.']);
  });

  test('loads again when it opens, on a pull and on a live message', async () => {
    await start();
    const before = requests(autopilots);
    const squadsBefore = requests(squads);
    await goTo(/^Autopilots/);
    await phone.pass('2 seconds');
    expect(requests(autopilots)).toBe(before + 1);
    // The squads name who runs one, and keep themselves current without the list.
    expect(requests(squads)).toBe(squadsBefore);

    await pullToRefresh(screen.getByText('Needs you'));
    await phone.pass('2 seconds');
    expect(requests(autopilots)).toBe(before + 2);
    expect(requests(squads)).toBe(squadsBefore + 1);

    answer(triage);
    await phone.event('autopilot:run_done');
    await phone.pass('2 seconds');
    expect(requests(autopilots)).toBe(before + 3);
    expect(rows()).toHaveLength(1);
  });

  describe('the indicator of a pull, which Android hides for good on a screen it takes out of sight', () => {
    const turns = () =>
      isRefreshing(screen.getByText('Needs you', { includeHiddenElements: true }));
    const leaveAndReturn = {
      Team: [() => goTo(/^Team/), () => goTo(/^Autopilots/)],
      'the page of an autopilot': [() => press(/^Dependency audit/), back],
    } as const;

    test.each(Object.entries(leaveAndReturn))(
      'turns again after a visit to %s, until the load ends',
      async (_, [leave, comeBack]) => {
        await open();
        const held = phone.hold(autopilots);
        await pullToRefresh(screen.getByText('Needs you'));
        expect(turns()).toBe(true);

        // Android draws it again only for a change, so it has to be given up while away.
        await leave();
        await phone.pass('1 second');
        expect(turns()).toBe(false);
        await comeBack();
        await phone.pass('1 second');
        expect(turns()).toBe(true);

        await held.release(() => json(200, { autopilots: [failed, stopped], total: 2 }));
        await phone.pass('1 second');
        expect(turns()).toBe(false);
      },
    );

    test.each([
      ['ended', () => json(200, { autopilots: [failed, stopped], total: 2 })],
      ['failed', () => json(500, {})],
    ])('is gone on return when the load %s meanwhile', async (_, answer) => {
      await open();
      const held = phone.hold(autopilots);
      await pullToRefresh(screen.getByText('Needs you'));
      await goTo(/^Team/);
      await held.release(answer);
      await phone.pass('1 second');
      await goTo(/^Autopilots/);
      await phone.pass('1 second');
      expect(turns()).toBe(false);
    });
  });

  test('adds nothing over its rows when the connection drops or returns', async () => {
    //* Given
    await open();
    /** Everything the page draws under its heading, in order. */
    const drawn = () =>
      textsIn(scrollerOf(screen.getByTestId('workspace-heading')), { spare: false }).slice(
        heading().length,
      );
    const online = drawn();
    const [name, ...titleAndState] = heading();

    //* When
    await phone.disconnect();
    await phone.pass('30 seconds');

    //* Then
    expect(heading().map(plain)).toEqual([name, '· saved 10:42', ...titleAndState]);
    expect(drawn()).toEqual(online);

    //* When
    phone.reconnect();
    await phone.pass('60 seconds');

    //* Then
    expect(heading()).toEqual([name, ...titleAndState]);
    expect(drawn()).toEqual(online);
  });

  test('keeps the room of its online and its offline words, so neither moves the rows', async () => {
    //* Given
    answer(
      autopilot('Runs', { last_run_status: 'running' }),
      // Late online, and offline its last run with "next was", which is longer.
      { ...skipped, next_run_at: dec(24, 10, 30) },
      triage,
    );
    await open();
    /** The words each line has room for, seen or not, in one order. */
    const room = () =>
      [
        screen.getByTestId('workspace-heading'),
        ...['Runs', 'Stale PR sweep', 'Daily triage'].map((title) =>
          screen.getByTestId(`autopilot ${title}`),
        ),
      ].map((part) =>
        textsIn(part)
          .map(plain)
          .filter((said) => !said.startsWith('· saved '))
          .sort(),
      );
    /** How the words that are not shown are laid out: unseen, and still taking up their room. */
    const unseen = () =>
      screen.getAllByTestId('spare-words', { includeHiddenElements: true }).map(({ props }) => {
        const { opacity, position, display } = StyleSheet.flatten(props.style);
        return { opacity, inLayout: position !== 'absolute' && display !== 'none' };
      });
    // The heading and the late one: the others say the same offline.
    const keepsRoom = Array(2).fill({ opacity: 0, inLayout: true });
    const online = room();
    expect(heading()).toContain('1 late · 1 running · 1 scheduled');
    expect(unseen()).toEqual(keepsRoom);

    //* When
    await phone.disconnect();
    await phone.pass('30 seconds');

    //* Then
    expect(heading()).toContain('3 scheduled');
    expect(rows()).toContain('Stale PR sweep. Skipped 08:30 · next was 10:30. Builder.');
    expect(room()).toEqual(online);
    expect(unseen()).toEqual(keepsRoom);
  });

  test('says "next was" once the connection is gone, then late after it is back', async () => {
    const due = { ...triage, next_run_at: dec(24, 10, 50) };
    answer(due);
    await open();
    await phone.disconnect();
    await phone.pass('18 minutes');
    expect(rows()).toEqual(['Daily triage. Next was 10:50. Triage squad.']);
    expect(line(/^· saved /)).toBe('· saved 10:42');
    expect(line(/^Saved (?!copies)/)).toBeUndefined();
    await back();
    expect(await tile()).toBe('Autopilots, 1 scheduled');
    await goTo(/^Autopilots/);

    phone.reconnect();
    await phone.pass('2 minutes');
    expect(rows()).toEqual(['Daily triage. Late: was due 10:50. Triage squad.']);
  });

  test('asks once more when a run it knows of is five minutes past, and then says it is late', async () => {
    answer({ ...triage, next_run_at: dec(24, 10, 50) });
    await open();
    const before = requests(autopilots);
    await phone.pass('7 minutes');
    expect(requests(autopilots)).toBe(before);
    await phone.pass('8 minutes');
    expect(requests(autopilots)).toBe(before + 1);
    expect(rows()[0]).toMatch(/^Daily triage\. Late: was due /);
  });

  test('stores what its rows say of each autopilot, and neither its prompt nor its webhook', async () => {
    answer(
      { ...triage, webhook_url: 'the webhook', webhook_token: 'the webhook' },
      { ...stopped, trigger_kinds: ['webhook'] },
    );
    await open();
    expect(await stored('/a/autopilots')).toEqual({
      version: 1,
      value: {
        autopilots: [
          {
            id: 'Daily triage',
            title: 'Daily triage',
            status: 'active',
            runner: { kind: 'squad', id: 'triage' },
            lastRunAt: Date.parse(dec(24, 9)),
            lastRun: 'issue_created',
            nextRunAt: Date.parse(dec(24, 18)),
            triggers: ['schedule'],
          },
          {
            id: 'Release notes',
            title: 'Release notes',
            status: 'paused',
            stopReason: 'agent_runtime_required',
            runner: { kind: 'agent', id: 'scribe' },
            lastRunAt: Date.parse(dec(22, 16)),
            lastRun: 'issue_created',
            triggers: ['webhook'],
          },
        ],
        unreadable: 0,
        loadedAt: expect.any(Number),
      },
    });
    expect(await stored('/a/autopilots-last-shown')).toEqual({
      version: 1,
      value: { loadedAt: expect.any(Number) },
    });
    const everything = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(JSON.stringify(everything)).not.toMatch(/the prompt|the webhook/);
  });
});

describe('the autopilots after a restart', () => {
  test('open with no connection from the saved copy, dated, with "next was" and nothing late', async () => {
    //* Given
    answer(
      failed,
      { ...triage, next_run_at: dec(24, 10, 50) },
      // Late when it was saved.
      { ...skipped, next_run_at: dec(24, 10, 30) },
    );
    await open();
    expect(rows().join()).toMatch(/Late: was due 10:30/);
    await phone.disconnect();

    //* When
    await phone.pass('18 minutes');
    await phone.restart();
    await phone.pass('10 seconds');

    //* Then
    expect(await tile()).toBe('Autopilots, 1 failed · 2 scheduled');
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    expect(line(/^· saved /)).toBe('· saved 10:42');
    expect(line(/^Saved (?!copies)/)).toBeUndefined();
    expect(rows()).toEqual([
      'Dependency audit. Failed 07:00 · next tomorrow 07:00. Builder.',
      'Stale PR sweep. Skipped 08:30 · next was 10:30. Builder.',
      'Daily triage. Next was 10:50. Triage squad.',
    ]);
  });

  test.each([
    ['late', { next_run_at: dec(24, 10, 30) }, 'Autopilots, 1 late', 'Autopilots, 1 scheduled'],
    ['running', { last_run_status: 'running' }, 'Autopilots, 1 running', 'Autopilots, 1 scheduled'],
  ])(
    'never call one %s from the saved copy while the new list loads',
    async (_, over, now, saved) => {
      //* Given
      answer({ ...triage, ...over });
      await start();
      expect(await tile()).toBe(now);
      await phone.stop();
      const list = phone.hold(autopilots);

      //* When
      await phone.start();
      await act(() => list.asked);

      //* Then
      expect(await tile()).toBe(saved);
      await list.release(() => json(200, { autopilots: [{ ...triage, ...over }], total: 1 }));
      await phone.pass('1 second');
      expect(await tile()).toBe(now);
    },
  );

  test('mark what ran since the last visit, until the list has been shown', async () => {
    //* Given
    answer(triage, skipped);
    await open();
    await phone.stop();
    answer({ ...triage, last_run_at: dec(24, 10, 45) }, skipped);

    //* When
    await phone.pass('10 minutes');
    await start();
    await phone.disconnect();
    // Straight on the list, which can be drawn before the phone has read when it was last shown.
    await phone.restart({ at: '/workspace/autopilots' });
    await phone.pass('10 seconds');

    //* Then
    expect(rows().filter((said) => said.includes(', new.'))).toEqual([
      'Daily triage, new. Made an issue 10:45 · next 18:00. Triage squad.',
    ]);
    expect(line(/^Since /)).toBe('Since 10:42: 1 ran');
    await phone.restart();
    await phone.pass('10 seconds');
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    expect(rows()).toHaveLength(2);
    expect(screen.queryByText('New')).not.toBeOnTheScreen();
    expect(line(/^Since /)).toBeUndefined();
  });

  test('mark what ran while the page of one autopilot was over the list', async () => {
    //* Given
    answer(triage, skipped);
    await open();
    await press(/^Daily triage/);
    expect(routes()).toEqual(['Places:Autopilots', 'Autopilot']);
    await phone.pass('5 minutes');

    //* When
    answer(triage, { ...skipped, last_run_at: dec(24, 10, 45) });
    const before = requests(autopilots);
    await phone.event('autopilot:run_done');
    await phone.pass('10 seconds');
    expect(requests(autopilots)).toBeGreaterThan(before);
    await phone.restart({ at: '/workspace/autopilots' });
    await phone.pass('5 seconds');

    //* Then
    expect(rows().filter((said) => said.includes(', new.'))).toEqual([
      'Stale PR sweep, new. Skipped 10:45 · next 12:30. Builder.',
    ]);
  });

  test('keep New after the page of one autopilot, and count what loaded under it as shown once back', async () => {
    //* Given
    answer(triage, skipped);
    await open();
    await back();
    await phone.pass('10 minutes');
    const ran = { ...triage, last_run_at: dec(24, 10, 45) };
    answer(ran, { ...skipped, last_run_at: dec(24, 10, 46) });
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    expect(screen.getAllByText('New')).toHaveLength(2);

    //* When
    await press(/^Daily triage/);
    expect(routes()).toEqual(['Places:Autopilots', 'Autopilot']);
    await phone.pass('5 minutes');
    answer(ran, { ...skipped, last_run_at: dec(24, 10, 55) });
    await phone.event('autopilot:run_done');
    await phone.pass('10 seconds');
    await back();
    await phone.pass('1 second');

    //* Then
    expect(rows().join()).toMatch(/Skipped 10:55/);
    expect(screen.getAllByText('New')).toHaveLength(2);
    await phone.restart({ at: '/workspace/autopilots' });
    await phone.pass('5 seconds');
    expect(rows()).toHaveLength(2);
    expect(screen.queryByText('New')).not.toBeOnTheScreen();
  });
});

describe('the Autopilots list without a list', () => {
  test('says that it loads, then leaves a server problem to the bar, whose Try again loads it', async () => {
    const list = phone.hold(autopilots);
    await phone.start('/workspace/autopilots');
    await act(() => list.asked);
    await phone.pass('1 second');
    expect(screen.getByText('Loading autopilots')).toBeOnTheScreen();

    phone.answer(autopilots, () => json(503, {}));
    await list.release(() => json(503, {}));
    await phone.pass('10 seconds');
    expect(screen.queryByText('No autopilots yet')).not.toBeOnTheScreen();
    expect(inBar('Server problem')).toBeOnTheScreen();
    expect(screen.getByText('Nothing saved for this screen')).toBeOnTheScreen();

    answer(triage);
    await press('Try again');
    await phone.pass('1 second');
    expect(rows()).toHaveLength(1);
    expect(routes()).toEqual(['Places:Autopilots']);
  });

  test('says that it did not load once the server answers for the rest, and loads on Try again', async () => {
    phone.answer(autopilots, () => json(503, {}));
    await phone.start('/workspace/autopilots');
    await phone.pass('10 seconds');
    await phone.event('agent:status');
    await phone.pass('10 seconds');
    expect(screen.getByText('Autopilots did not load')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'The server did not answer and nothing is saved on this phone yet. Nothing was changed.',
      ),
    ).toBeOnTheScreen();

    answer(triage);
    await press('Try again');
    await phone.pass('1 second');
    expect(rows()).toHaveLength(1);
    expect(screen.queryByText('Autopilots did not load')).not.toBeOnTheScreen();
  });

  test('says why when the server did answer', async () => {
    phone.answer(autopilots, () => json(429, {}));
    await open();
    await phone.pass('10 seconds');
    expect(screen.getByText('Autopilots did not load')).toBeOnTheScreen();
    expect(screen.getByText(/^The server refused: too many requests\./)).toBeOnTheScreen();
  });

  test('tells a guest that they are not available, in the menu and in place of the list', async () => {
    const refuse = () => json(403, { error: 'insufficient permissions' });
    phone.answer(autopilots, refuse);
    phone.answer(usage, refuse);
    phone.answer(squads, () => json(200, []));
    await start();
    expect(await tile()).toBe('Autopilots, Not available to this account');
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    expect(
      screen.getByText('They are not available to this account in this workspace.'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
  });

  test('gives way to that when access is lost while it is open, and so does the tile', async () => {
    answer(triage);
    await open();
    expect(rows()).toHaveLength(1);
    phone.answer(autopilots, () => json(403, { error: 'insufficient permissions' }));
    await phone.event('autopilot:updated');
    await phone.pass('2 seconds');
    expect(rows()).toEqual([]);
    expect(
      screen.getByText('They are not available to this account in this workspace.'),
    ).toBeOnTheScreen();
    await back();
    expect(await tile()).toBe('Autopilots, Not available to this account');
  });

  test('marks nothing on a first visit to another workspace, and what ran since on the next', async () => {
    phone.answer('/api/workspaces', () =>
      json(200, [
        { id: 'a', name: 'Acme', slug: 'acme' },
        { id: 'b', name: 'Beta', slug: 'beta' },
      ]),
    );
    await open();
    await phone.pass('10 minutes');
    // It ran after the list of Acme was shown.
    answer({ ...triage, last_run_at: dec(24, 10, 50) });
    await openSwitcher();
    await act(async () => screen.getByRole('button', { name: /^Beta/ }).props.onClick());
    await phone.pass('2 seconds');
    expect(rows()).toEqual(['Daily triage. Today 18:00. Triage squad.']);
    expect(line(/^Since /)).toBeUndefined();

    // From then on that workspace has a last visit of its own.
    await back();
    await phone.pass('10 minutes');
    answer({ ...triage, last_run_at: dec(24, 10, 57) });
    await goTo(/^Autopilots/);
    await phone.pass('1 second');
    expect(rows()).toEqual(['Daily triage, new. Made an issue 10:57 · next 18:00. Triage squad.']);
  });

  test('never shows the previous workspace’s autopilots after a switch', async () => {
    phone.answer('/api/workspaces', () =>
      json(200, [
        { id: 'a', name: 'Acme', slug: 'acme' },
        { id: 'b', name: 'Beta', slug: 'beta' },
      ]),
    );
    await open();
    const list = phone.hold(autopilots);
    await openSwitcher();
    await act(async () => screen.getByRole('button', { name: /^Beta/ }).props.onClick());
    await phone.pass('2 seconds');
    expect(rows()).toEqual([]);
    await list.release(() => json(200, { autopilots: [triage], total: 1 }));
    await phone.pass('1 second');
    expect(rows()).toHaveLength(1);
    expect(screen.queryByText('New')).not.toBeOnTheScreen();
  });

  test('a link to it while it is open adds no second one', async () => {
    await open();
    await act(async () => openUrl('/workspace/autopilots'));
    expect(routes()).toEqual(['Places:Autopilots']);
  });
});
