/** @module-tag integration */

import { describe, expect, it } from '@effect/vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { Arbitrary, Effect, Schema } from 'effect';
import { AccessibilityInfo, DeviceEventEmitter, Dimensions, StyleSheet } from 'react-native';
import { afterEach, beforeEach, test, vi } from 'vitest';
import { parameters } from '../../src/client/parameters';
import { json } from '../../src/client/test-transport';
import { connectedTime } from '../../src/design/connection-notice';
import { colorsOf, type ThemeName } from '../../src/design/palette';
import { barHeight, newChatRoom } from '../../src/design/places-bar';
import { offlineDelay } from '../../src/services/connection-status';
import { controlledPhone } from './controlled-phone';
import {
  goTo,
  heading,
  inBar,
  inPlaces,
  openFromMenu,
  openMenu,
  press,
  record,
  routes,
  scrollerOf,
  signOut,
  touchEvent,
} from './helpers';
import { phoneInsets } from './phone-insets';
import { navigation, openUrl } from './render-app';
import { leftSignedOut, remembered, signedIn, testAccount } from './signed-in';

// The places and the bar over the app's own services: where every tap, link and Back leads, and what the bar tells. The
// renderer lays nothing out, so where the last row ends on the screen and the kept scroll position are device checks.

const phone = controlledPhone(new Date(2026, 11, 24, 10, 42));
const time = (hour: number) => new Date(2026, 11, 24, hour).toISOString();
const agent = (id: string, over: object = {}) => ({
  id,
  workspace_id: 'a',
  name: id,
  status: 'idle',
  runtime_bound: true,
  runtime_id: 'studio',
  ...over,
});
const computer = (host: string, status: string) => ({
  id: host,
  workspace_id: 'a',
  name: `Claude (${host})`,
  provider: 'claude',
  runtime_mode: 'local',
  daemon_id: host,
  status,
  last_seen_at: time(9),
  owner_id: 'someone-else',
  metadata: {},
});
const onAttic = { runtime_id: 'attic', runtime_availability: 'offline' };
const waiting = {
  id: 't',
  agent_id: 'Builder',
  status: 'queued',
  issue_id: 'i',
  issue_identifier: 'ACM-1',
  issue_title: 'Older',
  created_at: time(9),
  started_at: null,
};
const autopilot = (id: string, over: object = {}) => ({
  id,
  title: id,
  status: 'active',
  pause_reason: null,
  assignee_type: 'agent',
  assignee_id: 'Builder',
  last_run_at: time(9),
  last_run_status: 'issue_created',
  next_run_at: time(18),
  trigger_kinds: ['schedule'],
  ...over,
});
const squad = {
  id: 'Dev',
  name: 'Dev',
  description: '',
  instructions: '',
  handoff_mode: 'leader',
  avatar_url: null,
  leader_id: 'Builder',
  member_count: 1,
};
const skill = { id: 'commit', name: 'commit', description: '', config: {}, updated_at: time(9) };
const failing = { last_run_status: 'failed' };

/** Signed in, to a workspace where one agent and two autopilots need the person. */
const ready = async () => {
  await signedIn();
  phone.reconnect();
  phone.answer('/api/workspaces', () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  phone.answer('/api/agents', () => json(200, [agent('Builder', onAttic), agent('Critic')]));
  phone.answer('/api/runtimes', () =>
    json(200, [computer('studio', 'online'), computer('attic', 'offline')]),
  );
  phone.answer('/api/agent-task-snapshot', () => json(200, [waiting]));
  phone.answer('/api/squads', () => json(200, [squad]));
  phone.answer('/api/squads/Dev/members', () =>
    json(200, [{ member_type: 'agent', member_id: 'Builder', role: 'leader' }]),
  );
  phone.answer('/api/skills', () => json(200, [skill]));
  const listed = [autopilot('Audit', failing), autopilot('Sweep', failing), autopilot('Triage')];
  phone.answer('/api/autopilots', () => json(200, { autopilots: listed, total: listed.length }));
};
const start = async (at = '/') => {
  await phone.start(at);
  await phone.pass('1 second');
};
const link = (path: string) => act(async () => openUrl(path));
/** A place with another key is built again, and loses its scroll and its filter. */
const keysOfPlaces = () =>
  navigation.getRootState()?.routes[0]?.state?.routes.map(({ key }) => key);
/** Where the bar in sight is on its screen. It shares that with New chat. */
const barPlace = () => StyleSheet.flatten(bars().slice(-1)[0].parent?.parent?.props.style);
/** The style a person would say the bar in sight has: a Material one runs to the edges of the screen. */
const barStyle = () => (barPlace().left === 0 ? 'material' : 'floating');
const chooseBar = (name: 'Floating' | 'Material') =>
  userEvent.press(screen.getByRole('radio', { name }));
/** The chosen style, as a start finds it on the phone. */
const keptBar = (bar: 'floating' | 'material') =>
  AsyncStorage.setItem('settings/appearance', record({ mode: 'system', bar }));
/** The Floating bar in this theme and mode, as a start finds them on the phone. */
const keptTheme = (theme: ThemeName, mode: 'light' | 'dark') =>
  AsyncStorage.setItem(
    'settings/appearance',
    record({ mode, bar: 'floating', [`${mode}Theme`]: theme }),
  );
const rootKeys = () => navigation.getRootState()?.routes.map(({ key }) => key);
const back = () => act(async () => navigation.goBack());
/** The bars in sight: that of a place, and the menu's own over it. */
const bars = () => screen.queryAllByTestId('places-bar');
const marked = () =>
  within(bars().slice(-1)[0])
    .getAllByRole('tab', { selected: true })
    .map(({ props }) => (props.accessibilityLabel as string).replace(/,.*/, ''));

beforeEach(() => {
  vi.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(async () => {
  await phone.reset();
  vi.restoreAllMocks();
});

describe('the places', () => {
  /** The place the person was on last, which a list is over. A link to one opens it over Team. */
  let lastPlace = 'Places:Team';
  const isList = (route: string) => /^Places:(Agents|Squads|Skills|Runtimes)$/.test(route);
  /** The style the walk chose last. */
  let chosen: 'Floating' | 'Material' = 'Floating';
  const steps = {
    'tap Chats': () => tapPlace(/^Chats/),
    'tap Team': () => tapPlace(/^Team/),
    'tap Autopilots': () => tapPlace(/^Autopilots/),
    'tap More': () => tapPlace('More'),
    'open Agents from the menu': () => pick(/^Agents/),
    'open Settings from the menu': () => pick(/^Settings/),
    'open Squads from the menu': () => pick(/^Squads/),
    'open Skills from the menu': () => pick(/^Skills/),
    'open Runtimes from the menu': () => pick(/^Runtimes/),
    'open the switcher from the menu': () => pick(/^Workspace: /),
    'open New chat': async () => {
      // Over a place, and beside the menu over a floating bar.
      const button = screen.queryAllByRole('button', { name: 'New chat' }).at(-1);
      if (button !== undefined && bars().length > 0) await userEvent.press(button);
    },
    'open an agent': async () => {
      const row = screen.queryByTestId('agent Critic');
      if (row !== null) await userEvent.press(row);
    },
    Back: async () => {
      const before = routes() ?? [];
      if (!navigation.canGoBack()) {
        expect(before).toEqual(['Places:Chats']);
        return;
      }
      await back();
      // From a list, to the place the person was on; from a place, to the opening one.
      if (before.length === 1)
        expect(routes()).toEqual([isList(before[0] ?? '') ? lastPlace : 'Places:Chats']);
    },
    'link to /': () => link('/'),
    'link to a path of no screen': () => link('/nowhere'),
    'link to Chats': () => link('/workspace/chats'),
    'link to a conversation': () => link('/workspace/chats/c1'),
    'link to Team': () => link('/workspace/team'),
    'link to Autopilots': () => link('/workspace/autopilots'),
    'link to the agents': () => link('/workspace'),
    'link to the squads': () => link('/workspace/squads'),
    'link to the skills': () => link('/workspace/skills'),
    'link to the runtimes': () => link('/workspace/runtimes'),
    'link to an agent': () => link('/workspace/agent/Critic'),
    'link to an autopilot': () => link('/workspace/autopilots/Audit'),
    'link to the switcher': () => link('/workspace/switch'),
    'link to Account': () => link('/account'),
    'link to setup': () => link('/setup'),
    'change the style of the bar': async () => {
      await link('/settings/appearance');
      const other = chosen === 'Floating' ? 'Material' : 'Floating';
      const [open, keys] = [routes(), rootKeys()];
      await chooseBar(other);
      chosen = other;
      expect(screen.getByRole('radio', { name: other })).toBeChecked();
      expect([routes(), rootKeys()]).toEqual([open, keys]);
      holds();
      await back();
    },
  } as const satisfies Record<string, () => Promise<void>>;
  type Step = keyof typeof steps;
  const tapPlace = async (name: string | RegExp) => {
    if (bars().length > 0) await userEvent.press(inPlaces(name));
  };
  const pick = async (name: RegExp) => {
    const menu = screen.queryByTestId('full-menu');
    if (menu !== null) await userEvent.press(within(menu).getByRole('button', { name }));
  };

  const holds = () => {
    const open = routes() ?? [];
    expect(open.filter((name) => name.startsWith('Places'))).toEqual([open[0]]);
    expect(open[0]).toMatch(/^Places:(Chats|Team|Autopilots|Agents|Squads|Skills|Runtimes)$/);
    const front = open.at(-1) ?? '';
    expect(open.slice(0, -1)).not.toContain('Menu');
    // Over a Material bar the menu is a sheet that covers it.
    if (front === 'Menu') {
      expect(screen.getAllByTestId('full-menu')).toHaveLength(1);
      if (chosen === 'Material') expect(bars()).toEqual([]);
      else expect(marked()).toEqual(['More']);
    } else if (front === open[0]) {
      expect(bars()).toHaveLength(1);
      expect(marked()).toEqual([isList(front) ? 'More' : front.replace('Places:', '')]);
    } else expect(bars()).toEqual([]);
    if (!isList(open[0] ?? '')) lastPlace = open[0] ?? '';
  };

  const Walk = Arbitrary.array(
    Arbitrary.schema(Schema.Literals(Object.keys(steps) as ReadonlyArray<Step> as [Step])),
    { minLength: 8, maxLength: 14 },
  );

  it.effect.prop(
    'are open once and never built again, under everything, with one current and its bar in no detail or sheet, wherever taps, links and Back lead',
    {
      from: Arbitrary.schema(Schema.Literals(['/', '/workspace/autopilots', '/workspace'])),
      walk: Walk,
    },
    ({ from, walk }) =>
      Effect.tryPromise(async () => {
        try {
          chosen = 'Floating';
          lastPlace = 'Places:Team';
          await ready();
          await start(from);
          holds();
          const built = keysOfPlaces();
          for (const step of walk) {
            await steps[step]();
            await act(async () => {});
            holds();
            expect(keysOfPlaces()).toEqual(built);
          }
        } finally {
          await phone.reset();
        }
      }),
    { timeout: 60_000, arbitrary: { runs: 8, maxShrinks: 30 }, tags: 'property' },
  );
});

describe('Back', () => {
  /** Each row of the Back table: where the person came from, and the screens open before and after Back. */
  test.each<[string, () => Promise<unknown>, ReadonlyArray<string>, ReadonlyArray<string>]>([
    ['the full menu', () => openMenu(), ['Places:Chats', 'Menu'], ['Places:Chats']],
    [
      'the workspace switcher',
      () => openFromMenu(/^Workspace: /),
      ['Places:Chats', 'SwitchWorkspace'],
      ['Places:Chats'],
    ],
    [
      'the sign-in prompt',
      () => act(async () => navigation.navigate('SignInAgain')),
      ['Places:Chats', 'SignInAgain'],
      ['Places:Chats'],
    ],
    [
      'an agent opened from its list',
      async () => {
        await goTo(/^Team/);
        await openFromMenu(/^Agents/);
        await userEvent.press(await screen.findByTestId('agent Critic'));
      },
      ['Places:Agents', 'Agent'],
      ['Places:Agents'],
    ],
    [
      'an agent opened from Team',
      async () => {
        await goTo(/^Team/);
        await press(/^Builder, needs attention/);
      },
      ['Places:Team', 'Agent'],
      ['Places:Team'],
    ],
    [
      'a runtime opened from its list',
      async () => {
        await goTo(/^Team/);
        await openFromMenu(/^Runtimes/);
        await press(/^studio/);
      },
      ['Places:Runtimes', 'Runtime'],
      ['Places:Runtimes'],
    ],
    [
      'an autopilot',
      async () => {
        await goTo(/^Autopilots/);
        await press(/^Audit/);
      },
      ['Places:Autopilots', 'Autopilot'],
      ['Places:Autopilots'],
    ],
    [
      'a page of Settings',
      async () => {
        await openFromMenu(/^Settings/);
        await press(/^Account, /);
      },
      ['Places:Chats', 'Settings', 'Account'],
      ['Places:Chats', 'Settings'],
    ],
    [
      'Settings opened from the menu, which stays closed',
      async () => {
        await goTo(/^Autopilots/);
        await openFromMenu(/^Settings/);
      },
      ['Places:Autopilots', 'Settings'],
      ['Places:Autopilots'],
    ],
    [
      'the agents opened from the menu on another place',
      async () => {
        await goTo(/^Autopilots/);
        await openFromMenu(/^Agents/);
      },
      ['Places:Agents'],
      ['Places:Autopilots'],
    ],
    [
      'the runtimes opened from the menu on another place',
      async () => {
        await goTo(/^Autopilots/);
        await openFromMenu(/^Runtimes/);
      },
      ['Places:Runtimes'],
      ['Places:Autopilots'],
    ],
    ['Autopilots', () => goTo(/^Autopilots/), ['Places:Autopilots'], ['Places:Chats']],
    ['Team', () => goTo(/^Team/), ['Places:Team'], ['Places:Chats']],
  ])('from %s returns to what is under it', async (_, open, before, after) => {
    await ready();
    await start();
    await open();
    expect(routes()).toEqual(before);
    await back();
    expect(routes()).toEqual(after);
  });

  test('from a list leads to the place it was opened on, then to the opening one, then out', async () => {
    await ready();
    await start('/workspace/autopilots');
    await openFromMenu(/^Agents/);
    await openFromMenu(/^Squads/);
    expect(routes()).toEqual(['Places:Squads']);
    expect(marked()).toEqual(['More']);
    await back();
    expect(routes()).toEqual(['Places:Autopilots']);
    await back();
    expect(routes()).toEqual(['Places:Chats']);
    expect(navigation.canGoBack()).toBe(false);
  });

  test('from a place tapped on a list leads to the opening one, also once the app was away', async () => {
    await ready();
    await start();
    const built = keysOfPlaces();
    for (const isAway of [false, true]) {
      await goTo(/^Team/);
      await openFromMenu(/^Agents/);
      if (isAway) {
        await phone.app('background');
        await phone.pass('10 minutes');
        await phone.app('active');
        await phone.pass('1 second');
      }
      expect(routes()).toEqual(['Places:Agents']);
      await goTo(/^Autopilots/);
      expect(routes()).toEqual(['Places:Autopilots']);
      await back();
      expect(routes()).toEqual(['Places:Chats']);
      expect(navigation.canGoBack()).toBe(false);
    }
    expect(keysOfPlaces()).toEqual(built);
  });

  test('from the opening place leaves the app, however often the places were switched', async () => {
    await ready();
    await start();
    expect(navigation.canGoBack()).toBe(false);
    await goTo(/^Autopilots/);
    await goTo(/^Team/);
    await goTo(/^Autopilots/);
    await back();
    expect(routes()).toEqual(['Places:Chats']);
    expect(navigation.canGoBack()).toBe(false);
  });
});

describe('a link', () => {
  const isList = (place: string) => /:(Agents|Squads|Skills|Runtimes)$/.test(place);
  const runtime = encodeURIComponent('["local","studio"]');
  const links = [
    ['/', 'Places:Chats', undefined],
    ['/workspace/chats', 'Places:Chats', undefined],
    ['/workspace/chats/archived', 'Places:Chats', undefined],
    ['/workspace/chats/c1', 'Places:Chats', 'Conversation'],
    ['/workspace/team', 'Places:Team', undefined],
    ['/workspace/autopilots', 'Places:Autopilots', undefined],
    ['/workspace', 'Places:Agents', undefined],
    ['/workspace/agent/Critic', 'Places:Team', 'Agent'],
    ['/workspace/runtimes', 'Places:Runtimes', undefined],
    [`/workspace/runtimes/${runtime}`, 'Places:Team', 'Runtime'],
    ['/workspace/squads', 'Places:Squads', undefined],
    ['/workspace/squads/Dev', 'Places:Team', 'Squad'],
    ['/workspace/skills', 'Places:Skills', undefined],
    ['/workspace/skills/commit', 'Places:Team', 'Skill'],
    ['/workspace/skills/commit/file/notes.md', 'Places:Team', 'SkillFile'],
    ['/workspace/autopilots/Audit', 'Places:Autopilots', 'Autopilot'],
    ['/workspace/autopilots/Audit/runs', 'Places:Autopilots', 'AutopilotRuns'],
    ['/workspace/switch', 'Places:Chats', 'SwitchWorkspace'],
    ['/settings', 'Places:Chats', 'Settings'],
    ['/account', 'Places:Chats', 'Account'],
    ['/connection', 'Places:Chats', 'Connection'],
    ['/connection/diagnostics', 'Places:Chats', 'Diagnostics'],
    ['/about', 'Places:Chats', 'About'],
  ] as const;

  test.each(links)('to %s opens over %s on a cold start, then Back leads out', async (...row) => {
    const [path, place, opened] = row;
    await ready();
    await start(path);
    expect(routes()).toEqual(opened === undefined ? [place] : [place, opened]);
    if (opened !== undefined) {
      expect(bars()).toEqual([]);
      await back();
    }
    expect(routes()).toEqual([place]);
    expect(bars()).toHaveLength(1);
    if (isList(place)) {
      expect(marked()).toEqual(['More']);
      await back();
      expect(routes()).toEqual(['Places:Team']);
    }
    if (place !== 'Places:Chats') await back();
    expect(routes()).toEqual(['Places:Chats']);
    expect(navigation.canGoBack()).toBe(false);
  });

  // A place or a list is among those there are; any other screen opens over what the person sees.
  test.each(links)('to %s with the app open keeps the one set of places', async (...row) => {
    const [path, place, opened] = row;
    await ready();
    await start();
    await goTo(/^Autopilots/);
    const [{ key } = { key: '' }] = navigation.getRootState()?.routes ?? [];
    await link(path);
    const under = opened === undefined ? place : 'Places:Autopilots';
    expect(routes()).toEqual(opened === undefined ? [under] : [under, opened]);
    expect(navigation.getRootState()?.routes[0]?.key).toBe(key);
    await back();
    const isOver = opened !== undefined || isList(place);
    expect(routes()).toEqual([isOver ? 'Places:Autopilots' : 'Places:Chats']);
  });
});

// Back from a page leads to the screen it was opened on, and from a list to the place it was opened on (adr-017 decision 3).
describe('a link with a page open', () => {
  const open = async () => {
    await ready();
    const instructions = Array.from({ length: 40 }, (_, line) => `Rule ${line}`).join('\n');
    phone.answer('/api/agents', () =>
      json(200, [agent('Orion', { ...onAttic, instructions }), agent('Vega', { instructions })]),
    );
    phone.answer('/api/agent-task-snapshot', () => json(200, [{ ...waiting, agent_id: 'Orion' }]));
    await start();
  };
  const openOrion = async () => {
    await open();
    await goTo(/^Team/);
    await press(/^Orion, needs attention/);
    expect(routes()).toEqual(['Places:Team', 'Agent']);
  };

  test('to another agent leads back to the first, as it was left', async () => {
    //* Given
    await openOrion();
    await press('Show all');
    expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeOnTheScreen();
    const before = rootKeys();

    //* When
    await link('/workspace/agent/Vega');
    expect(screen.getByRole('heading', { name: /^Vega/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Show all' })).toBeOnTheScreen();
    await back();

    //* Then
    expect(rootKeys()).toEqual(before);
    expect(screen.getByRole('heading', { name: /^Orion/ })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Show all' })).not.toBeOnTheScreen();
  });

  test('to another autopilot leads back to the first', async () => {
    //* Given
    await open();
    await goTo(/^Autopilots/);
    await press(/^Audit/);
    const before = rootKeys();

    //* When
    await link('/workspace/autopilots/Sweep');
    expect(screen.getByRole('heading', { name: /^Sweep/ })).toBeOnTheScreen();
    await back();

    //* Then
    expect(rootKeys()).toEqual(before);
    expect(screen.getByRole('heading', { name: /^Audit/ })).toBeOnTheScreen();
  });

  test('to the page itself adds no second one', async () => {
    await openOrion();
    const before = rootKeys();
    await link('/workspace/agent/Orion');
    expect(rootKeys()).toEqual(before);
  });

  test.each<[string, () => Promise<unknown>, string, string, string]>([
    ['the agents over an agent', openOrion, '/workspace', 'Agents', 'Team'],
    [
      'the runtimes over Appearance',
      async () => {
        await open();
        await openFromMenu(/^Settings/);
        await press(/^Appearance, /);
      },
      '/workspace/runtimes',
      'Runtimes',
      'Chats',
    ],
    [
      'the runtimes already open under a runtime',
      async () => {
        await open();
        await goTo(/^Autopilots/);
        await openFromMenu(/^Runtimes/);
        await press(/^studio/);
      },
      '/workspace/runtimes',
      'Runtimes',
      'Autopilots',
    ],
  ])('to %s closes it, and leads back to the place', async (_, given, path, list, place) => {
    //* Given
    await given();
    const places = keysOfPlaces();

    //* When
    await link(path);
    expect(screen.getByRole('heading', { name: list })).toBeOnTheScreen();
    await back();

    //* Then
    expect(routes()).toEqual([`Places:${place}`]);
    expect(marked()).toEqual([place]);
    expect(keysOfPlaces()).toEqual(places);
  });
});

describe('a link to setup, which an account has no use for', () => {
  test.each(['/setup', '/setup/sign-in'])(
    '%s with the app open leaves the place as it was',
    async (path) => {
      await ready();
      await start();
      await goTo(/^Autopilots/);
      await act(async () => screen.getByRole('radio', { name: 'Paused 0' }).props.onClick());
      const built = keysOfPlaces();
      await link(path);
      await phone.pass('1 second');
      expect(routes()).toEqual(['Places:Autopilots']);
      expect(keysOfPlaces()).toEqual(built);
      expect(screen.getByRole('radio', { name: 'Paused 0' })).toBeChecked();
    },
  );
});

describe('a change of the bar’s style', () => {
  test('with a place and a detail beneath leaves every screen as it was', async () => {
    //* Given
    await ready();
    await start();
    await goTo(/^Autopilots/);
    await act(async () => screen.getByRole('radio', { name: 'Paused 0' }).props.onClick());
    expect(barStyle()).toBe('floating');
    await link('/workspace/agent/Critic');
    await link('/settings');
    await press(/^Appearance, /);
    const [open, keys, places] = [routes(), rootKeys(), keysOfPlaces()];
    expect(open).toEqual(['Places:Autopilots', 'Agent', 'Settings', 'Appearance']);

    //* When
    await chooseBar('Material');

    //* Then
    expect([routes(), rootKeys(), keysOfPlaces()]).toEqual([open, keys, places]);
    await back();
    expect(routes()).toEqual(['Places:Autopilots', 'Agent', 'Settings']);
    await back();
    expect(routes()).toEqual(['Places:Autopilots', 'Agent']);
    await back();
    expect(routes()).toEqual(['Places:Autopilots']);
    expect(screen.getByRole('radio', { name: 'Paused 0' })).toBeChecked();
    expect([barStyle(), marked()]).toEqual(['material', ['Autopilots']]);
    await goTo(/^Team/);
    expect(routes()).toEqual(['Places:Team']);
  });

  test('draws the same places, in the same order, with the same counts', async () => {
    const tabs = () =>
      within(bars()[0])
        .getAllByRole('tab')
        .map(({ props }) => props.accessibilityLabel);
    await ready();
    await start();
    const floating = tabs();
    await link('/settings/appearance');
    await chooseBar('Material');
    await back();
    expect(barStyle()).toBe('material');
    expect(tabs()).toEqual(floating);
    expect(tabs()).toEqual([
      'Chats',
      'Team, 1 needs attention',
      'Autopilots, 2 need attention',
      'More',
    ]);
  });
});

describe('New chat with a floating bar', () => {
  /** How the two stand, and the room kept under the last row. */
  const stands = async (width: number, fontScale: number) => {
    vi.spyOn(Dimensions, 'get').mockReturnValue({ width, height: 800, scale: 2, fontScale });
    await ready();
    await start('/workspace/team');
    const { flexDirection } = StyleSheet.flatten(bars()[0].parent?.props.style);
    const list = scrollerOf(screen.getByRole('button', { name: /^attic/ }));
    return [
      flexDirection,
      StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom,
    ] as const;
  };

  test.each([
    ['360', 360, 1.3],
    ['412', 412, 1.3],
    ['320', 320, 1],
  ])(
    'stands over it, with room under the last row, once the titles need the width: %s',
    async (_, width, fontScale) => {
      const [beside, room] = await stands(360, 1);
      expect(beside).toBe('row');
      await phone.reset();
      expect(await stands(width, fontScale)).toEqual(['column-reverse', room + newChatRoom]);
    },
  );
});

describe('the page behind a Floating bar', () => {
  const fades = () => screen.queryAllByTestId('bar-fade');

  test('fades out below the room of the last row, and takes no touch', async () => {
    //* Given
    phoneInsets({ bottom: 48 });
    await ready();
    await start();
    await goTo(/^Team/);
    await phone.pass('1 second');

    //* Then
    const [fade, ...others] = fades();
    expect(others).toEqual([]);
    expect(fade?.props.pointerEvents).toBe('none');
    const { bottom, height } = StyleSheet.flatten(fade?.props.style);
    expect(bottom).toBe(0);
    // It starts at the middle of the bar, so behind it, and the last row ends above the bar.
    expect(height).toBe(Number(barPlace().bottom) + barHeight / 2);
    const list = scrollerOf(screen.getByRole('button', { name: /^attic/ }));
    const room = StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom;
    expect(room).toBeGreaterThan(Number(barPlace().bottom) + barHeight);

    //* When the menu dims the page, whose fade is under it already
    await openMenu();

    //* Then its own copy of the bar has none, which would stand out from the dimmed page
    expect(bars()).toHaveLength(1);
    expect(fades()).toEqual([]);
  });

  test('does not fade with a Material bar, nor while the keyboard has the bar’s place', async () => {
    await ready();
    await start();
    expect(fades()).toHaveLength(1);
    await act(() =>
      DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 300 } }),
    );
    expect(fades()).toHaveLength(0);
    await act(() => DeviceEventEmitter.emit('keyboardDidHide'));
    expect(fades()).toHaveLength(1);

    await link('/settings/appearance');
    await chooseBar('Material');
    await back();
    expect(barStyle()).toBe('material');
    expect(fades()).toHaveLength(0);
  });

  test.each([
    ['teal', 'light', 'L'],
    ['terracotta', 'dark', 'D'],
  ] as const)(
    'fades to its own background by the bar’s lower edge: %s, %s',
    async (theme, mode, key) => {
      //* Given
      phoneInsets({ bottom: 48 });
      await keptTheme(theme, mode);
      await ready();

      //* When
      await start();

      //* Then
      const { backgroundImage, height } = StyleSheet.flatten(fades()[0]?.props.style);
      const [, from, to, end] =
        /^linear-gradient\(to bottom, (\S+), (\S+) ([\d.]+)%\)$/.exec(backgroundImage) ?? [];
      const { background } = colorsOf(theme, key);
      expect([from, to]).toEqual([`${background}00`, background]);
      expect((Number(end) / 100) * height).toBeCloseTo(barHeight / 2);
    },
  );
});

describe('the look of a Floating bar', () => {
  test('has an outline that shows on a dark page', async () => {
    await keptTheme('terracotta', 'dark');
    await ready();
    await start();
    expect(StyleSheet.flatten(bars()[0].props.style).boxShadow).toContain(
      `0px 0px 0px 1px ${colorsOf('terracotta', 'D').controlOutline}`,
    );
  });

  test('has only the name of the current place in bold', async () => {
    const bold = () =>
      within(bars()[0])
        .getAllByText(/^(Chats|Team|Autopilots|More)$/)
        .filter(({ props }) => StyleSheet.flatten(props.style).fontFamily === 'Inter-Bold')
        .map(({ props }) => props.children);
    await ready();
    await start();
    expect(bold()).toEqual(['Chats']);
    await goTo(/^Team/);
    expect(bold()).toEqual(['Team']);
  });
});

describe('the full menu over a Material bar', () => {
  /** Drags the handle of the sheet down this far, and lifts the finger. */
  const drag = async (distance: number) => {
    const handle = screen.getByTestId('menu-handle').props;
    const from = { x: 0, y: 0, time: 1 };
    const taken = { x: 0, y: 10, time: 101 };
    const first = touchEvent(taken, from, from);
    const end = touchEvent({ x: 0, y: 10 + distance, time: 201 }, from, taken);
    handle.onStartShouldSetResponderCapture(touchEvent(from, from, from));
    handle.onMoveShouldSetResponderCapture(first);
    expect(handle.onMoveShouldSetResponder(first)).toBe(true);
    await act(() => handle.onResponderGrant(first));
    await act(() => handle.onResponderMove(end));
    await act(() => handle.onResponderRelease(end));
  };

  test('lists the same views, covers the bar, and closes by a long drag of its handle', async () => {
    //* Given
    await keptBar('material');
    await ready();
    await start();
    const menu = await openMenu();
    const names = menu.getAllByRole('button').map(({ props }) => props.accessibilityLabel);
    expect(names.map((name: string) => name.replace(/[:,].*/, ''))).toEqual([
      'Workspace',
      'Agents',
      'Squads',
      'Skills',
      'Runtimes',
      'Settings',
    ]);
    expect(bars()).toEqual([]);

    //* When
    await drag(40);

    //* Then
    expect(routes()).toEqual(['Places:Chats', 'Menu']);

    //* When
    await drag(100);

    //* Then
    expect(routes()).toEqual(['Places:Chats']);
  });
});

describe('a second tap where More was, as the menu opens over a Material bar', () => {
  // The renderer lays nothing out, so that Android gives the tap to the cover and not to a row is a device check.
  const insets = { bottom: 48, left: 52, right: 24 };
  const cover = () => screen.queryByTestId('more-cover');
  const opened = async () => {
    phoneInsets(insets);
    await keptBar('material');
    await ready();
    await start();
    await goTo('More');
  };

  test.each([
    ['the default', 1, barHeight],
    ['twice the', 2, 76],
  ])(
    'meets a cover over the sheet, as large as More with the system bar under it, at %s text size',
    async (_, fontScale, tall) => {
      //* Given
      vi.spyOn(Dimensions, 'get').mockReturnValue({ width: 412, height: 915, scale: 2, fontScale });
      phoneInsets(insets);
      await keptBar('material');
      await ready();
      await start();
      const [row] = bars()[0].queryAll(({ props }) => props.role === 'tablist');
      expect(StyleSheet.flatten(row.props.style).minHeight).toBe(tall);

      //* When
      await goTo('More');

      //* Then
      const placed = cover()?.parent;
      const last = placed?.parent?.children.at(-1);
      expect(last).toBe(placed);
      expect(StyleSheet.flatten(placed?.props.style)).toMatchObject({
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        paddingLeft: insets.left,
        paddingRight: insets.right,
        alignItems: 'flex-end',
      });
      expect(placed?.props.pointerEvents).toBe('box-none');
      expect(StyleSheet.flatten(cover()?.props.style)).toEqual({
        width: '25%',
        height: tall + insets.bottom,
      });
    },
  );

  test('meets the cover for half a second, and again each time the menu opens', async () => {
    const covered = async () => {
      const seen = [cover() !== null];
      for (const wait of ['450 millis', '100 millis'] as const) {
        await phone.pass(wait);
        seen.push(cover() !== null);
      }
      return seen;
    };
    await opened();
    expect(await covered()).toEqual([true, true, false]);
    await back();
    await goTo('More');
    expect(await covered()).toEqual([true, true, false]);
  });

  test.each([
    ['another row at once', '0 millis', /^Agents/, ['Places:Agents']],
    ['Settings once the cover is gone', '600 millis', /^Settings/, ['Places:Chats', 'Settings']],
  ] as const)('leaves a tap on %s to open its screen', async (_, wait, row, opens) => {
    //* Given
    await opened();
    await phone.pass(wait);

    //* When
    await press(row);

    //* Then
    expect(routes()).toEqual(opens);
  });
});

describe('the system bars and the camera under a Material bar', () => {
  const insets = { bottom: 48, left: 52, right: 24 };
  const opened = async () => {
    phoneInsets(insets);
    await keptBar('material');
    await ready();
    await start();
  };

  test('are kept clear of by its places, though it runs to the edges itself', async () => {
    //* When
    await opened();

    //* Then
    expect(barStyle()).toBe('material');
    const [bar] = bars();
    let view = inPlaces('More').parent;
    while (view !== null && view.props.role !== 'tablist') view = view.parent;
    if (view === null) throw new Error('The places are in no list.');
    const kept = { bottom: 0, left: 0, right: 0 };
    for (view = view.parent; view !== null && view !== bar; view = view.parent) {
      const { paddingBottom, paddingLeft, paddingRight } =
        StyleSheet.flatten(view.props.style) ?? {};
      kept.bottom += paddingBottom ?? 0;
      kept.left += paddingLeft ?? 0;
      kept.right += paddingRight ?? 0;
    }
    expect(view).toBe(bar);
    expect(kept).toEqual(insets);
  });

  test('are kept clear of by the rows and the notice of the menu’s sheet', async () => {
    //* Given
    await opened();

    //* When
    await openMenu();

    //* Then
    const { paddingBottom, paddingLeft, paddingRight } = StyleSheet.flatten(
      screen.getByTestId('full-menu').props.style,
    );
    expect(paddingBottom).toBeGreaterThanOrEqual(insets.bottom);
    expect([paddingLeft, paddingRight]).toEqual([insets.left, insets.right]);
  });
});

describe('a session with nothing to show in the places', () => {
  const at = `environment/e0/account/${testAccount.id}/workspaces`;
  const saved = (workspaces: ReadonlyArray<object>) =>
    AsyncStorage.setItem(at, record({ workspaces, unreadable: 0, loadedAt: 0 }));

  test('forgets on a sign-out which place was current, so the next account opens on Chats', async () => {
    await ready();
    await start();
    await goTo(/^Autopilots/);
    await openFromMenu(/^Settings/);
    await press(/^Account, /);
    await signOut();
    await phone.pass('5 seconds');
    expect(bars()).toEqual([]);
    expect(routes()).toEqual(['Places:Chats']);
  });

  test.each(['/', '/workspace', '/workspace/autopilots', '/workspace/agent/Critic', '/account'])(
    'never shows the bar without an account, from a cold link to %s or a later one',
    async (path) => {
      for (const given of [async () => {}, remembered, leftSignedOut]) {
        await phone.disconnect();
        await given();
        await start(path);
        expect(bars()).toEqual([]);
        await link(path);
        await phone.pass('1 second');
        expect(bars()).toEqual([]);
        expect(screen.queryByTestId('workspace-heading')).toBeNull();
        await phone.reset();
      }
    },
  );

  test.each(['/', '/workspace', '/workspace/autopilots', '/workspace/agent/Critic'])(
    'never shows the bar without a workspace, from a cold link to %s, and says why',
    async (path) => {
      await ready();
      phone.answer('/api/workspaces', () => json(200, []));
      await saved([]);
      await start(path);
      if (screen.queryByText('No workspace on this server') === null) await back();
      expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
      expect(bars()).toEqual([]);
    },
  );
});

describe('the bar and the full menu', () => {
  test('scroll a place to its top on a tap while it is current, not on the tap that opens it', async () => {
    //* Given
    const { default: commands } = await vi.importActual<{
      default: { scrollTo: (list: unknown, x: number, y: number, animated: boolean) => void };
    }>('react-native/Libraries/Components/ScrollView/ScrollViewCommands');
    const scrollTo = vi.spyOn(commands, 'scrollTo').mockImplementation(() => {});
    await ready();
    await start();

    //* When
    await goTo(/^Autopilots/);
    await phone.pass('1 second');

    //* Then
    expect(routes()).toEqual(['Places:Autopilots']);
    expect(scrollTo).not.toHaveBeenCalled();

    //* When
    await goTo(/^Autopilots/);
    await phone.pass('1 second');

    //* Then
    expect(scrollTo.mock.calls.map(([, , y]) => y)).toEqual([0]);
    expect(routes()).toEqual(['Places:Autopilots']);
  });

  test.each([
    ['outside it', () => press('Close')],
    ['on More again', () => goTo('More')],
    ['on the current place in the bar', () => goTo(/^Chats/)],
  ])('close the menu on a tap %s', async (_, tap) => {
    await ready();
    await start();
    await openMenu();
    expect(routes()).toEqual(['Places:Chats', 'Menu']);
    await tap();
    expect(routes()).toEqual(['Places:Chats']);
  });

  test('count what needs the person on a place not opened yet, with no request for it', async () => {
    //* Given
    await ready();
    await start();
    const before = phone.sent().length;

    //* Then
    expect(inPlaces('Chats')).toBeSelected();
    expect(inPlaces('Team, 1 needs attention')).toBeOnTheScreen();
    expect(inPlaces('Autopilots, 2 need attention')).toBeOnTheScreen();
    expect(within(inPlaces(/^Autopilots/)).getByText('2')).toBeOnTheScreen();
    expect(phone.sent()).toHaveLength(before);
  });

  test('name the five views the bar does not hold, each with its state, in the same words on a list', async () => {
    await ready();
    await start();
    await goTo(/^Autopilots/);
    const menu = await openMenu();
    await phone.pass('1 second');
    expect(menu.getAllByRole('button').map(({ props }) => props.accessibilityLabel)).toEqual([
      'Workspace: Acme. Switch workspace',
      'Agents, 2 agents · 1 idle',
      'Squads, 1 squad · 1 needs attention',
      'Skills, 1 skill',
      'Runtimes, 1 offline · 2 computers',
      'Settings, Connected',
    ]);
    await userEvent.press(menu.getByRole('button', { name: /^Agents/ }));
    expect(routes()).toEqual(['Places:Agents']);
    const again = await openMenu();
    expect(again.queryByRole('button', { selected: true })).toBeNull();
    await userEvent.press(again.getByRole('button', { name: /^Agents/ }));
    expect(routes()).toEqual(['Places:Agents']);
  });

  test('show the workspace as text on a place, with no way to switch it there', async () => {
    await ready();
    await start();
    expect(heading()[0]).toBe('Acme');
    expect(screen.queryByRole('button', { name: /^Workspace: / })).toBeNull();
  });

  // A name that wrapped once the time joins it would move every row under it.
  test.each([/^Team/, /^Autopilots/])(
    'cut a long workspace name on %s to one line, and never the time beside it',
    async (place) => {
      //* Given
      const name = 'The workspace of a customer whose name is too long for one line';
      await ready();
      phone.answer('/api/workspaces', () => json(200, [{ id: 'a', name, slug: 'acme' }]));
      await start();
      await goTo(place);
      const room = (words: string | RegExp) => {
        const { numberOfLines, style } = screen.getByText(words).props;
        return { lines: numberOfLines, shrinks: StyleSheet.flatten(style).flexShrink };
      };
      expect(room(name)).toEqual({ lines: 1, shrinks: 1 });

      //* When
      await phone.disconnect();
      await phone.pass('30 seconds');

      //* Then
      expect(room(name)).toEqual({ lines: 1, shrinks: 1 });
      expect(room(/^· saved /)).toEqual({ lines: undefined, shrinks: undefined });
    },
  );
});

describe('the connection notice', () => {
  type Told = {
    readonly tell: () => Promise<void>;
    readonly title: string;
    readonly spoken: string;
    readonly undrawn?: RegExp;
    readonly action?: string;
  };
  /** Any request, which finds how the server is. */
  const asks = async () => {
    await phone.event('agent:status');
    await phone.pass('5 seconds');
  };
  const notices: Record<string, Told> = {
    'phone offline': {
      tell: async () => {
        await phone.disconnect();
        await phone.network('none');
        await phone.pass(offlineDelay);
      },
      title: 'Phone offline',
      spoken: 'Phone offline. Saved copies only.',
      undrawn: /Saved copies only/,
      action: 'Try again',
    },
    'server unreachable': {
      tell: async () => {
        await phone.disconnect();
        await phone.pass(parameters.pauseDelay);
        await phone.pass('10 seconds');
      },
      title: 'Server unreachable',
      spoken: 'Server unreachable. Check VPN or server.',
      undrawn: /Check VPN/,
      action: 'Try again',
    },
    'server problem': {
      tell: async () => {
        phone.answer('/api/agents', () => json(503, {}));
        await asks();
      },
      title: 'Server problem',
      spoken: 'Server problem. Saved copies only.',
      undrawn: /Saved copies only/,
      action: 'Try again',
    },
    'signed out': {
      tell: async () => {
        phone.answer('/api/agents', () => json(401, {}));
        await asks();
        if (navigation.getCurrentRoute()?.name === 'SignInAgain') await back();
      },
      title: 'Signed out',
      spoken: 'Signed out. Saved copies only.',
      undrawn: /Saved copies only/,
      action: 'Sign in again',
    },
  };
  const hosts = [
    ['a place', '/', true],
    ['a list', '/workspace', true],
    ['a detail', '/workspace/agent/Critic', false],
  ] as const;
  const cases = Object.entries(notices).flatMap(([name, told]) =>
    hosts.map(([on, path, hasBar]) => [name, on, { ...told, path, hasBar }] as const),
  );

  test.each(cases)('says %s once on %s, with its one action', async (_, __, given) => {
    const { tell, title, spoken, undrawn, action, path, hasBar } = given;
    //* When
    await ready();
    await start(path);
    await tell();

    //* Then
    const notice = within(screen.getByTestId('connection-bar'));
    expect(notice.getByText(title)).toBeOnTheScreen();
    expect(notice.getByLabelText(spoken)).toBeOnTheScreen();
    expect(notice.queryByText(undrawn ?? /^$/)).toBeNull();
    expect(notice.getByRole('button', { name: action })).toBeOnTheScreen();
    expect(screen.getAllByText(title)).toHaveLength(1);
    const cap = bars().flatMap((bar) => within(bar).queryAllByTestId('connection-bar'));
    expect(cap).toHaveLength(hasBar ? 1 : 0);

    //* When its words are tapped
    if (title === 'Signed out') {
      expect(notice.queryByRole('button', { name: spoken })).toBeNull();
      await userEvent.press(notice.getByRole('button', { name: action }));
      expect(routes()?.at(-1)).toBe('SignInAgain');
      return;
    }
    await userEvent.press(notice.getByRole('button', { name: spoken }));
    expect(routes()?.at(-1)).toBe('Connection');
    expect(screen.queryByTestId('connection-bar')).toBeNull();
    await back();

    //* When it is tried again with the server back
    await ready();
    await phone.network('wifi');
    if (screen.queryByRole('button', { name: action }) !== null) await press(action ?? '');
    await phone.pass('1 second');

    //* Then
    expect(inBar('Connected')).toBeOnTheScreen();
    expect(screen.getAllByText('Connected')).toHaveLength(1);
    expect(within(screen.getByTestId('connection-bar')).queryByRole('button')).toBeNull();
    await phone.pass(connectedTime + 1000);
    expect(screen.queryByTestId('connection-bar')).toBeNull();
  });

  test.each([
    ['Team', 'floating', /^attic/],
    ['Autopilots', 'floating', /^Triage/],
    ['Agents', 'floating', /^Critic/],
    ['Squads', 'floating', /^Dev/],
    ['Skills', 'floating', /^commit/],
    ['Runtimes', 'floating', /^studio/],
    ['Team', 'material', /^attic/],
    ['Autopilots', 'material', /^Triage/],
    ['Agents', 'material', /^Critic/],
    ['Squads', 'material', /^Dev/],
    ['Skills', 'material', /^commit/],
    ['Runtimes', 'material', /^studio/],
  ] as const)(
    'leaves room under the last row of %s for the %s bar, and for itself as its cap',
    async (place, style, row) => {
      //* Given
      phoneInsets({ bottom: 48 });
      await keptBar(style);
      await ready();
      await start();
      const name = new RegExp(`^${place}`);
      await (place === 'Team' || place === 'Autopilots' ? goTo(name) : openFromMenu(name));
      await phone.pass('1 second');
      const room = () => {
        const list = scrollerOf(screen.getByRole('button', { name: row }));
        return StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom;
      };
      const { bottom } = barPlace();
      const before = room();

      //* Then
      expect(barStyle()).toBe(style);
      // A floating bar keeps clear of the system bar. A Material one fills it, and holds its places above it.
      if (style === 'floating') expect(bottom).toBeGreaterThan(48);
      else expect(bottom).toBe(0);
      expect(before).toBeGreaterThanOrEqual(
        Math.max(bottom, 48) + barHeight + (style === 'material' ? newChatRoom : 0),
      );

      //* When
      await notices['server problem']?.tell();
      const [cap] = within(bars()[0]).getByTestId('connection-bar').children;
      if (cap === undefined || typeof cap === 'string') throw new Error('The cap holds nothing.');
      await fireEvent(cap, 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 336, height: 40 } },
      });

      //* Then
      expect(room()).toBe(before + 40);
    },
  );

  test('stays on the bar with the full menu open, where its action works', async () => {
    await ready();
    await start();
    await notices['server problem']?.tell();
    const menu = await openMenu();
    expect(inBar('Server problem')).toBeOnTheScreen();

    // The card reaches behind the notice once that has its height, so nothing of the page shows between them.
    const card = () => StyleSheet.flatten(screen.getByTestId('full-menu').props.style);
    const place = () =>
      StyleSheet.flatten(screen.getByTestId('full-menu').parent?.props.style).bottom;
    const apart = place();
    expect(apart).toBeGreaterThan(Number(barPlace().bottom) + barHeight);
    const [cap] = within(bars().slice(-1)[0]).getByTestId('connection-bar').children;
    if (cap === undefined || typeof cap === 'string') throw new Error('The cap holds nothing.');
    await fireEvent(cap, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 336, height: 48 } },
    });
    const noticeTop = Number(barPlace().bottom) + barHeight + 48;
    expect(place()).toBeLessThan(noticeTop);
    expect(place() + card().paddingBottom).toBeGreaterThanOrEqual(noticeTop);

    await ready();
    await press('Try again');
    await phone.pass('1 second');
    expect(inBar('Connected')).toBeOnTheScreen();
    expect(menu.getByRole('button', { name: /^Settings/ })).toBeOnTheScreen();
    expect(routes()).toEqual(['Places:Chats', 'Menu']);
  });

  test('leaves the menu’s card clear of New chat where that stands between the two', async () => {
    //* Given
    vi.spyOn(Dimensions, 'get').mockReturnValue({
      width: 360,
      height: 800,
      scale: 2,
      fontScale: 1.3,
    });
    await ready();
    await start();
    await notices['server problem']?.tell();
    await openMenu();

    //* When
    const [cap] = within(bars().slice(-1)[0]).getByTestId('connection-bar').children;
    if (cap === undefined || typeof cap === 'string') throw new Error('The cap holds nothing.');
    await fireEvent(cap, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 336, height: 48 } },
    });

    //* Then
    const card = screen.getByTestId('full-menu');
    const newChatTop = Number(barPlace().bottom) + barHeight + 48 + newChatRoom;
    expect(StyleSheet.flatten(card.parent?.props.style).bottom).toBeGreaterThan(newChatTop);
    expect(StyleSheet.flatten(card.props.style).paddingBottom).toBe(0);
  });

  test('stays through a change of the bar’s style, and ends the menu’s sheet with its action', async () => {
    //* Given
    await ready();
    await start();
    await notices['server problem']?.tell();
    await link('/settings/appearance');

    //* When
    await chooseBar('Material');
    await back();

    //* Then
    expect(barStyle()).toBe('material');
    expect(within(bars()[0]).getByText('Server problem')).toBeOnTheScreen();

    //* When
    const menu = await openMenu();

    //* Then
    // The Settings row names the state in the same words.
    expect(
      within(menu.getByTestId('connection-bar')).getByText('Server problem'),
    ).toBeOnTheScreen();
    expect(screen.getAllByTestId('connection-bar')).toHaveLength(1);
    await ready();
    await userEvent.press(menu.getByRole('button', { name: 'Try again' }));
    await phone.pass('1 second');
    expect(inBar('Connected')).toBeOnTheScreen();
    expect(routes()).toEqual(['Places:Chats', 'Menu']);
  });

  test('stands above the keyboard, which takes the place of the bar', async () => {
    await ready();
    await start();
    await notices['server problem']?.tell();
    await act(() =>
      DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 300 } }),
    );
    expect(bars()).toEqual([]);
    expect(inBar('Server problem')).toBeOnTheScreen();
    await act(() => DeviceEventEmitter.emit('keyboardDidHide'));
    expect(bars()).toHaveLength(1);
    expect(within(bars()[0]).getByText('Server problem')).toBeOnTheScreen();
  });

  test('is on every signed-in screen but the ones that tell the connection themselves', async () => {
    await ready();
    await start();
    await notices['server problem']?.tell();
    const told = async (path: string) => {
      await link(path);
      await phone.pass('500 millis');
      return screen.queryAllByTestId('connection-bar').length;
    };
    const paths = [
      '/workspace/team',
      '/workspace/autopilots',
      '/workspace',
      '/workspace/runtimes',
      '/workspace/skills',
      '/workspace/squads',
      '/workspace/autopilots/Audit',
      '/workspace/autopilots/Audit/runs',
      '/workspace/switch',
      '/settings',
      '/account',
    ];
    for (const path of paths) expect([path, await told(path)]).toEqual([path, 1]);
    for (const path of ['/connection', '/connection/diagnostics'])
      expect([path, await told(path)]).toEqual([path, 0]);
  });
});
