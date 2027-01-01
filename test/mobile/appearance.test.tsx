/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';
import { type ComponentRef, createRef } from 'react';
import { DeviceEventEmitter, NativeModules, StyleSheet, View } from 'react-native';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { welcomeQuestion } from '../../src/app/setup/messages';
import { json } from '../../src/client/test-transport';
import { colorsOf, type Mode, type ThemeName, themeNames } from '../../src/design/palette';
import { type Appearance, defaultAppearance } from '../../src/services/appearance';
import { controlledPhone } from './controlled-phone';
import { confirmSignOut, openFromMenu, press, record, routes, scrollerOf } from './helpers';
import { phoneMode } from './phone-mode.setup';
import { navigation } from './render-app';
import { remembered, signedIn } from './signed-in';

// Settings → Appearance over a controlled phone. How what Android draws itself looks, such as its navigation buttons, is
// the device's to show.

vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: vi.fn(), hide: vi.fn() }));
const statusBar = vi.hoisted(() => ({ style: '' }));
vi.mock('expo-status-bar', () => ({
  StatusBar: ({ style }: { readonly style: string }) => {
    statusBar.style = style;
    return null;
  },
}));

const key = 'settings/appearance';
const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));

type Scheme = 'light' | 'dark';
/** Android's own mode for the app: the phone's, or the one the app asked for. The app hears of a change a moment later. */
const android = {
  asked: undefined as Scheme | undefined,
  drawn: 'light' as Scheme,
  redraw: () => {
    if (android.held) return;
    const next = android.asked ?? phoneMode.current;
    if (next === android.drawn) return;
    android.drawn = next;
    DeviceEventEmitter.emit('appearanceChanged', { colorScheme: next });
  },
  /** What the app asked for waits here until released, as on a busy phone. */
  held: false,
  hold: () => {
    android.held = true;
    return {
      release: () => {
        android.held = false;
        android.redraw();
      },
    };
  },
  /** A phone in this mode, and no app that has asked for one. */
  reset: (scheme: Scheme) => {
    Object.assign(android, { asked: undefined, drawn: scheme, held: false });
    phoneMode.current = scheme;
    NativeModules.Appearance.getColorScheme = () => android.drawn;
    NativeModules.Appearance.setColorScheme = (asked: string) => {
      android.asked = asked === 'light' || asked === 'dark' ? asked : undefined;
      queueMicrotask(android.redraw);
    };
    DeviceEventEmitter.emit('appearanceChanged', { colorScheme: scheme });
  },
};
const phoneTurns = (scheme: Scheme) =>
  act(async () => {
    phoneMode.current = scheme;
    android.redraw();
  });

// The stand-in for app storage is a mock already, so its own behaviour is put back by hand.
const getItem = vi.mocked(AsyncStorage.getItem);
const setItem = vi.mocked(AsyncStorage.setItem);
const reads = getItem.getMockImplementation();
const writes = setItem.getMockImplementation();
/** Makes the read of the appearance end as `end` does, and every other read as the phone does. */
const recordReads = (end: () => Promise<string | null>) =>
  getItem.mockImplementation(async (asked) =>
    asked === key ? end() : ((await reads?.(asked)) ?? null),
  );

const card = (name: string) => screen.getByRole('radio', { name });
const choose = (name: string) => userEvent.press(card(name));
const chosen = () =>
  ['System', 'Light', 'Dark'].filter(
    (name) => card(name).props.accessibilityState?.checked === true,
  );
/** The whole record a choice leaves: what was chosen, and the defaults. */
const recordOf = (chosen: Partial<Appearance>) => record({ ...defaultAppearance, ...chosen });
const chosenBar = () =>
  ['Floating', 'Material'].filter((name) => card(name).props.accessibilityState?.checked === true);
const kept = () => AsyncStorage.getItem(key);
/** The theme and mode the text with these words is drawn in. */
const drawnIn = (words: string) => {
  const { color } = StyleSheet.flatten(screen.getAllByText(words).slice(-1)[0].props.style);
  return themeNames
    .flatMap((theme) => (['L', 'D'] as const).map((mode) => [theme, mode] as const))
    .find(([theme, mode]) => colorsOf(theme, mode).textPrimary === color)
    ?.join(' ');
};
/** The names of the themes in each column's checked keys. */
const themesChosen = () =>
  ['light', 'dark'].map((side) =>
    ['Selectric', 'Heather', 'Lagoon', 'Clay'].filter((name) =>
      Boolean(card(`${name}, ${side}`).props.accessibilityState?.checked),
    ),
  );
type Drawn = ReturnType<typeof card>;
/** The fill of every view in a control, in the order they are drawn. */
const fillsIn = (view: Drawn): ReadonlyArray<unknown> => [
  ...[StyleSheet.flatten(view.props.style)?.backgroundColor].filter((fill) => fill !== undefined),
  ...view.children.flatMap((child) => (typeof child === 'string' ? [] : fillsIn(child))),
];
/** The colour of every heavy outline in a control. */
const outlinesIn = (view: Drawn): ReadonlyArray<unknown> => {
  const { borderWidth, borderColor } = StyleSheet.flatten(view.props.style) ?? {};
  return [
    ...(borderWidth === 2 ? [borderColor] : []),
    ...view.children.flatMap((child) => (typeof child === 'string' ? [] : outlinesIn(child))),
  ];
};
const open = async (at = '/settings/appearance') => {
  await phone.start(at);
  await phone.pass('1 second');
};

beforeEach(async () => {
  await signedIn();
  phone.answer('/api/workspaces', () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  phone.answer('/api/agents', () => json(200, []));
});
afterEach(async () => {
  if (reads !== undefined) getItem.mockImplementation(reads);
  if (writes !== undefined) setItem.mockImplementation(writes);
  vi.mocked(SplashScreen.hide).mockClear();
  await phone.reset();
  android.reset('light');
});

describe('Appearance', () => {
  test('opens from Settings, whose row names the choice, and applies a tap at once', async () => {
    //* Given
    android.reset('dark');
    await open('/');
    await openFromMenu(/^Settings/);
    await press('Appearance, System · Selectric');
    expect(routes()).toEqual(['Places:Chats', 'Settings', 'Appearance']);
    expect(chosen()).toEqual(['System']);
    expect(screen.getByText('Follows your phone, which is dark now.')).toBeOnTheScreen();
    expect([drawnIn('System'), statusBar.style]).toEqual(['selectric D', 'light']);

    //* When
    await choose('Light');

    //* Then
    expect(chosen()).toEqual(['Light']);
    expect(screen.getByText('Always light, whatever your phone is set to.')).toBeOnTheScreen();
    expect([drawnIn('Light'), statusBar.style]).toEqual(['selectric L', 'dark']);
    await act(async () => navigation.goBack());
    expect(screen.getByRole('button', { name: 'Appearance, Light · Selectric' })).toBeOnTheScreen();
  });

  test('asks for the mode, the theme, the navigation and then the text', async () => {
    await open();

    const titles = screen.getAllByText(/^(Mode|Theme|Navigation|Text)$/);
    expect(titles.map((title) => title.props.children)).toEqual([
      'Mode',
      'Theme',
      'Navigation',
      'Text',
    ]);
  });

  test('follows the phone live with System, and ignores it with a choice', async () => {
    await open();
    await phoneTurns('dark');
    expect(drawnIn('System')).toBe('selectric D');
    expect(screen.getByText('Follows your phone, which is dark now.')).toBeOnTheScreen();
    await phoneTurns('light');
    expect(drawnIn('System')).toBe('selectric L');

    await choose('Dark');
    await phoneTurns('dark');
    await phoneTurns('light');
    expect(drawnIn('Dark')).toBe('selectric D');
    await choose('Light');
    await phoneTurns('dark');
    expect([drawnIn('Light'), android.asked]).toEqual(['selectric L', 'light']);

    // Back to System, Android and the app follow the phone again.
    await choose('System');
    expect([drawnIn('System'), android.asked]).toEqual(['selectric D', undefined]);
    await phoneTurns('light');
    expect(drawnIn('System')).toBe('selectric L');
  });

  test.each([
    ['light', 'Dark', 'selectric L'],
    ['dark', 'Light', 'selectric D'],
  ] as const)(
    'goes back to System on a %s phone at once, before Android has left %s',
    async (scheme, explicit, shown) => {
      //* Given
      android.reset(scheme);
      await open('/settings');
      await press('Appearance, System · Selectric');
      await choose(explicit);
      const slow = android.hold();

      //* When
      await choose('System');

      //* Then
      const line = `Follows your phone, which is ${scheme} now.`;
      expect(android.drawn).toBe(explicit.toLowerCase());
      expect(chosen()).toEqual(['System']);
      expect(drawnIn('System')).toBe(shown);
      expect(screen.getByText(line)).toBeOnTheScreen();

      //* When
      await act(async () => navigation.goBack());
      await act(async () => slow.release());

      //* Then
      expect([android.drawn, drawnIn('Appearance')]).toEqual([scheme, shown]);
      await phoneTurns(scheme === 'dark' ? 'light' : 'dark');
      expect(drawnIn('Appearance')).toBe(scheme === 'dark' ? 'selectric L' : 'selectric D');
    },
  );

  test('goes back to System in the mode the phone took while another was chosen', async () => {
    await open();
    await choose('Dark');
    await phoneTurns('dark');
    await phoneTurns('light');
    await choose('Light');
    await phoneTurns('dark');
    android.hold();

    await choose('System');

    expect([android.drawn, drawnIn('System')]).toEqual(['light', 'selectric D']);
    expect(screen.getByText('Follows your phone, which is dark now.')).toBeOnTheScreen();
  });

  test('keeps the choice over a restart offline and over a sign-out', async () => {
    //* Given
    await signedIn({ kind: 'session' });
    await open();
    await choose('Dark');
    await choose('Material');
    await phone.disconnect();
    await phone.network('none');

    //* When
    await phone.restart({ at: '/settings/appearance' });
    await phone.pass('1 second');

    //* Then
    expect([chosen(), chosenBar()]).toEqual([['Dark'], ['Material']]);
    expect(drawnIn('Dark')).toBe('selectric D');

    //* When
    phone.reconnect();
    await act(async () => navigation.navigate('Account'));
    await press('Sign out');
    await confirmSignOut();
    await phone.pass('30 seconds');

    //* Then
    expect(drawnIn(welcomeQuestion)).toBe('selectric D');
    expect(await kept()).toBe(recordOf({ mode: 'dark', bar: 'material' }));
    // The sign-out has removed the server and all under it.
    expect((await AsyncStorage.getAllKeys()).filter((at) => at.startsWith('environment/'))).toEqual(
      [],
    );
  });

  test('offers a reset only for what was changed, and confirms that of the whole page', async () => {
    //* Given
    await open();
    const unchanged = 'Everything here is as the app came.';
    const resets = () => screen.queryAllByRole('button', { name: /^Reset/ }).length;
    expect([resets(), screen.queryByText(unchanged) !== null]).toEqual([0, true]);
    await choose('Dark');
    expect([resets(), screen.queryByText(unchanged) !== null]).toEqual([2, false]);

    //* When
    await press('Reset mode');

    //* Then
    expect([chosen(), resets(), drawnIn('System')]).toEqual([['System'], 0, 'selectric L']);
    expect(screen.queryByText('Appearance reset')).not.toBeOnTheScreen();

    //* When
    await choose('Dark');
    await press('Reset appearance');

    //* Then
    expect([chosen(), resets(), drawnIn('System')]).toEqual([['System'], 0, 'selectric L']);
    expect(screen.getByText('Appearance reset')).toBeOnTheScreen();
    expect(await kept()).toBe(recordOf({ mode: 'system' }));
  });

  test('changes the mode, the themes and the bar each on its own, and resets each alone', async () => {
    //* Given
    await open();
    expect(chosenBar()).toEqual(['Floating']);

    //* When
    await choose('Dark');
    await choose('Clay, dark');
    await choose('Material');

    //* Then
    expect([chosen(), themesChosen(), chosenBar()]).toEqual([
      ['Dark'],
      [['Selectric'], ['Clay']],
      ['Material'],
    ]);
    expect(await kept()).toBe(recordOf({ mode: 'dark', darkTheme: 'terracotta', bar: 'material' }));

    //* When
    await press('Reset mode');

    //* Then
    expect([chosen(), themesChosen(), chosenBar()]).toEqual([
      ['System'],
      [['Selectric'], ['Clay']],
      ['Material'],
    ]);
    expect(screen.queryByRole('button', { name: 'Reset appearance' })).toBeOnTheScreen();

    //* When
    await choose('Light');
    await press('Reset navigation');

    //* Then
    expect([chosen(), themesChosen(), chosenBar()]).toEqual([
      ['Light'],
      [['Selectric'], ['Clay']],
      ['Floating'],
    ]);
    expect(await kept()).toBe(recordOf({ mode: 'light', darkTheme: 'terracotta' }));
  });

  test('keeps a Material bar through a theme and its reset, and gives it up with the whole page', async () => {
    //* Given
    await AsyncStorage.setItem(key, recordOf({ mode: 'dark', bar: 'material' }));
    await open();

    //* When
    await choose('Clay, dark');

    //* Then
    expect(await kept()).toBe(recordOf({ mode: 'dark', darkTheme: 'terracotta', bar: 'material' }));

    //* When
    await press('Reset theme');

    //* Then
    expect(await kept()).toBe(recordOf({ mode: 'dark', bar: 'material' }));
    expect(chosenBar()).toEqual(['Material']);

    //* When
    await press('Reset appearance');

    //* Then
    expect(await kept()).toBe(recordOf({}));
    expect(chosenBar()).toEqual(['Floating']);
  });

  test('keeps the last of two quick choices, and says nothing of the one it replaced', async () => {
    //* Given
    await open();
    // The phone is still busy with the first when the second comes.
    const busy = Promise.withResolvers<void>();
    let saves = 0;
    setItem.mockImplementation(async (at, value) => {
      if (at === key) saves += 1;
      if (at === key && saves === 1) return busy.promise;
      await writes?.(at, value);
    });

    //* When
    await choose('Dark');
    expect(saves).toBe(1);
    await choose('Light');
    await phone.pass('1 second');

    //* Then
    expect([saves, await kept()]).toEqual([2, recordOf({ mode: 'light' })]);
    expect(screen.queryByText(/couldn't save/)).not.toBeOnTheScreen();

    //* When
    busy.resolve();
    await phone.pass('1 second');

    //* Then
    expect([chosen(), await kept()]).toEqual([['Light'], recordOf({ mode: 'light' })]);
    expect(screen.queryByText(/couldn't save/)).not.toBeOnTheScreen();
  });

  test('applies a choice the phone cannot store, and says that it will not last', async () => {
    //* Given
    await open();
    setItem.mockImplementation(async (at, value) => {
      if (at === key) throw new Error('disk full');
      await writes?.(at, value);
    });

    //* When
    await choose('Dark');
    await phone.pass('1 second');

    //* Then
    expect(drawnIn('Dark')).toBe('selectric D');
    expect(
      screen.getByText("This phone couldn't save your choice. It lasts until the app closes."),
    ).toBeOnTheScreen();
  });
});

describe('the themes', () => {
  test('are chosen for each side alone, and the phone turning dark brings the other one', async () => {
    //* Given
    await open();
    expect(themesChosen()).toEqual([['Selectric'], ['Selectric']]);
    expect(screen.getByText('Light · now')).toBeOnTheScreen();

    //* When
    await choose('Heather, light');
    await choose('Clay, dark');

    //* Then
    expect([themesChosen(), chosen(), drawnIn('System')]).toEqual([
      [['Heather'], ['Clay']],
      ['System'],
      'violet L',
    ]);
    expect(await kept()).toBe(recordOf({ lightTheme: 'violet', darkTheme: 'terracotta' }));

    //* When
    await phoneTurns('dark');

    //* Then
    expect(drawnIn('System')).toBe('terracotta D');
    expect(screen.getByText('Dark · now')).toBeOnTheScreen();
    expect(screen.queryByText('Light · now')).not.toBeOnTheScreen();

    //* When
    await choose('Light');

    //* Then
    expect([themesChosen(), drawnIn('Light')]).toEqual([[['Heather'], ['Clay']], 'violet L']);
    expect(screen.getByText('Light · now')).toBeOnTheScreen();

    //* When
    await phone.restart({ at: '/settings/appearance' });
    await phone.pass('1 second');

    //* Then
    expect([themesChosen(), chosen(), drawnIn('Light')]).toEqual([
      [['Heather'], ['Clay']],
      ['Light'],
      'violet L',
    ]);
  });

  test('are both set by a tap on a name, and Settings names what is in use', async () => {
    await open('/');
    await openFromMenu(/^Settings/);
    await press('Appearance, System · Selectric');
    await press('Lagoon, light and dark');
    expect([themesChosen(), drawnIn('System')]).toEqual([[['Lagoon'], ['Lagoon']], 'teal L']);

    await choose('Heather, dark');
    await act(async () => navigation.goBack());
    expect(
      screen.getByRole('button', { name: 'Appearance, System · Lagoon and Heather' }),
    ).toBeOnTheScreen();
  });

  test('go back to Selectric with their own reset, which leaves the mode, and with the one of the page', async () => {
    //* Given
    await open();
    await choose('Dark');
    await choose('Clay, light');

    //* When
    await press('Reset theme');

    //* Then
    expect(await kept()).toBe(recordOf({ mode: 'dark' }));
    expect([themesChosen(), chosen()]).toEqual([[['Selectric'], ['Selectric']], ['Dark']]);
    expect(screen.queryByRole('button', { name: 'Reset theme' })).not.toBeOnTheScreen();

    //* When
    await press('Reset mode');
    await press('Lagoon, light and dark');
    await press('Reset appearance');

    //* Then
    expect(await kept()).toBe(recordOf({}));
    expect(themesChosen()).toEqual([['Selectric'], ['Selectric']]);
  });

  test('are pictured by keys and mode cards in their own colours, not those in use', async () => {
    //* Given
    await AsyncStorage.setItem(key, recordOf({ lightTheme: 'violet', darkTheme: 'terracotta' }));
    await open();
    const [light, dark] = [colorsOf('violet', 'L'), colorsOf('terracotta', 'D')];

    //* Then
    const names = { selectric: 'Selectric', violet: 'Heather', teal: 'Lagoon', terracotta: 'Clay' };
    const keys = themeNames.flatMap((theme) =>
      (['light', 'dark'] as const).map((side) => ({
        name: `${names[theme]}, ${side}`,
        own: colorsOf(theme, side === 'dark' ? 'D' : 'L'),
      })),
    );
    const isChosen = (name: string) => ['Heather, light', 'Clay, dark'].includes(name);
    for (const { name, own } of keys) {
      // The check of a chosen key is filled as the app's primary button is.
      const check = isChosen(name) ? [light.primaryFill] : [];
      expect([name, fillsIn(card(name))]).toEqual([name, [own.background, own.accent, ...check]]);
      expect(within(card(name)).getByText('Aa')).toHaveStyle({ color: own.textPrimary });
      expect(card(name)).toHaveStyle({
        borderColor: isChosen(name) ? light.primaryFill : light.raised,
      });
    }

    // The chosen mode and the chosen bar are outlined in the theme in use.
    const outlined = ['System', 'Light', 'Dark', 'Floating', 'Material'].filter((name) =>
      outlinesIn(card(name)).includes(light.primaryFill),
    );
    expect(outlined).toEqual(['System', 'Floating']);

    // Each small phone is told by its background: System has both, light first.
    const phones = ['System', 'Light', 'Dark'].map((name) =>
      fillsIn(card(name)).filter((fill) => [light.background, dark.background].includes(`${fill}`)),
    );
    expect(phones).toEqual([
      [light.background, dark.background],
      [light.background],
      [dark.background],
    ]);
  });

  test('fall back alone, with no message, when this build does not know the one kept', async () => {
    const stored = record({ mode: 'dark', lightTheme: 'violet', darkTheme: 'moss' });
    await AsyncStorage.setItem(key, stored);
    await open();

    expect([themesChosen(), chosen(), drawnIn('Dark')]).toEqual([
      [['Heather'], ['Selectric']],
      ['Dark'],
      'selectric D',
    ]);
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
    expect(await kept()).toBe(stored);
  });

  test.each(
    themeNames.flatMap((theme) =>
      (['light', 'dark'] as const).map((side) => [theme, side] as const),
    ),
  )('draw the app in %s, %s', async (theme: ThemeName, side) => {
    await AsyncStorage.setItem(
      key,
      record({
        mode: side,
        lightTheme: 'selectric',
        darkTheme: 'selectric',
        [`${side}Theme`]: theme,
      }),
    );
    await open();
    const palette = colorsOf(theme, side === 'dark' ? 'D' : 'L');

    expect(StyleSheet.flatten(screen.getByText('Mode').props.style).color).toBe(
      palette.textSecondary,
    );
    // The card of the mode in use has the theme's own selected fill.
    expect(card(side === 'dark' ? 'Dark' : 'Light')).toHaveStyle({
      backgroundColor: palette.selected,
    });
    expect(screen.getByRole('button', { name: 'Reset appearance' })).toHaveStyle({
      backgroundColor: palette.background,
      borderColor: palette.controlOutline,
    });
  });
});

/** The size, the line height and the face the last text with these words is drawn in. */
const setIn = (words: string | RegExp) => {
  const { fontSize, lineHeight, fontFamily, fontWeight } = StyleSheet.flatten(
    screen.getAllByText(words, { includeHiddenElements: true }).slice(-1)[0].props.style,
  );
  return { fontSize, lineHeight, face: fontFamily ?? fontWeight };
};

/** What every native view inherits `measureInWindow` from. No host test lays anything out, so a test sets its answer. */
const measuredViews = async () => {
  const ref = createRef<ComponentRef<typeof View>>();
  await render(<View ref={ref} />);
  let methods: object | null = ref.current;
  while (methods !== null && !Object.hasOwn(methods, 'measureInWindow'))
    methods = Object.getPrototypeOf(methods);
  await cleanup();
  if (methods === null) throw new Error('No view has measureInWindow.');
  return methods as ComponentRef<typeof View>;
};

describe('the text', () => {
  const larger = () => screen.getByRole('button', { name: 'Larger text' });
  const smaller = () => screen.getByRole('button', { name: 'Smaller text' });
  const sample = /^The deploy finished/;

  test('grows and shrinks by a step, size and line height together, and stops at each end', async () => {
    //* Given
    await open();
    const seen = () => [screen.getByText(/^(Default|\d+%)$/).props.children, setIn(sample)];
    const at = (words: string, fontSize: number, lineHeight: number) => [
      words,
      { fontSize, lineHeight, face: 'Inter-Regular' },
    ];
    expect(seen()).toEqual(at('Default', 17, 24));

    //* When
    const grown: Array<unknown> = [];
    for (let step = 0; step < 3; step++) {
      await userEvent.press(larger());
      grown.push(seen());
    }

    //* Then
    expect(grown).toEqual([at('110%', 18.7, 26.4), at('120%', 20.4, 28.8), at('130%', 22.1, 31.2)]);
    expect(larger()).toBeDisabled();

    //* When
    for (let step = 0; step < 4; step++) await userEvent.press(smaller());

    //* Then
    expect(seen()).toEqual(at('90%', 15.3, 21.6));
    expect(smaller()).toBeDisabled();
    expect(larger()).toBeEnabled();
  });

  test('scrolls the page by as much as a step moved the size buttons, and again two frames later', async () => {
    //* Given
    const views = await measuredViews();
    const { default: commands } = await vi.importActual<{
      default: { scrollTo: (view: unknown, x: number, y: number, animated: boolean) => void };
    }>('react-native/Libraries/Components/ScrollView/ScrollViewCommands');
    const scrolls: Array<{ readonly to: number; readonly at: number }> = [];
    const scrollTo = vi
      .spyOn(commands, 'scrollTo')
      .mockImplementation((_view, _x, y) => scrolls.push({ to: y, at: Date.now() }));
    onTestFinished(() => scrollTo.mockRestore());
    await open();
    await fireEvent(scrollerOf(screen.getByText('Text size')), 'scroll', {
      nativeEvent: { contentOffset: { x: 0, y: 200 } },
    });
    // The buttons stand at 400 before the step and at 440 after it.
    const measured = vi
      .spyOn(views, 'measureInWindow')
      .mockImplementation((answer) =>
        answer(0, setIn(sample).fontSize === 17 ? 400 : 440, 300, 100),
      );
    onTestFinished(() => measured.mockRestore());

    //* When
    await userEvent.press(larger());
    await phone.pass(100);

    //* Then
    expect(scrolls.map(({ to }) => to)).toEqual([240, 240]);
    // The next frame comes within 16 ms on this clock, so more than that is the one after it.
    expect(scrolls[1].at - scrolls[0].at).toBeGreaterThan(16);
  });

  test('has its size and font on every screen, and after a restart', async () => {
    //* Given
    await open('/');
    await openFromMenu(/^Settings/);
    await press('Appearance, System · Selectric');

    //* When
    for (let step = 0; step < 3; step++) await userEvent.press(larger());
    await choose('System font');

    //* Then
    const kept130 = recordOf({ textSize: 130, font: 'system' });
    expect(await kept()).toBe(kept130);
    await act(async () => navigation.goBack());
    // The app bar's title, then a row's.
    expect(setIn('Settings')).toEqual({ fontSize: 22.1, lineHeight: 31.2, face: '600' });
    expect(setIn('About this app')).toEqual({ fontSize: 22.1, lineHeight: 31.2, face: '600' });

    //* When
    await phone.restart({ at: '/settings/appearance' });
    await phone.pass('1 second');

    //* Then
    expect(setIn(sample)).toEqual({ fontSize: 22.1, lineHeight: 31.2, face: '400' });
    expect(card('System font')).toBeChecked();
    expect(card('Inter font')).not.toBeChecked();
    expect(await kept()).toBe(kept130);
  });

  test('is offered in each font drawn in its own face, whichever is chosen', async () => {
    await open();
    const faces = () => ['Inter', 'System'].map((name) => setIn(name).face);
    expect(faces()).toEqual(['Inter-Medium', '500']);

    await choose('System font');
    expect(faces()).toEqual(['Inter-Medium', '500']);
  });

  test('keeps its size in a box that does not grow', async () => {
    await AsyncStorage.setItem(key, recordOf({ textSize: 130 }));
    await open('/dev/catalogue');

    // A person's initials, a workspace's, then a digit of a code.
    expect(setIn('AM').fontSize).toBe(15);
    expect(setIn('S').fontSize).toBe(17);
    expect(setIn('8').fontSize).toBe(24);
    expect(setIn('Design system').fontSize).toBeCloseTo(36.4);
  });

  test('goes back to its default with its own reset, which leaves the rest, and with the one of the page', async () => {
    //* Given
    await AsyncStorage.setItem(
      key,
      recordOf({ mode: 'dark', lightTheme: 'teal', textSize: 120, font: 'system' }),
    );
    await open();

    //* When
    await press('Reset text');

    //* Then
    expect(await kept()).toBe(recordOf({ mode: 'dark', lightTheme: 'teal' }));
    expect(setIn(sample)).toEqual({ fontSize: 17, lineHeight: 24, face: 'Inter-Regular' });
    expect(screen.queryByRole('button', { name: 'Reset text' })).not.toBeOnTheScreen();

    //* When
    await userEvent.press(smaller());
    await press('Reset appearance');

    //* Then
    expect(await kept()).toBe(recordOf({}));
    expect(screen.getByText('Everything here is as the app came.')).toBeOnTheScreen();
  });
});

describe('the catalogue', () => {
  test('shows every theme in both modes, and leaves the choice of the app alone', async () => {
    //* Given
    const stored = recordOf({ lightTheme: 'teal' });
    await AsyncStorage.setItem(key, stored);
    await open('/dev/catalogue');
    expect(drawnIn('Design system')).toBe('teal L');

    //* When
    const seen: Array<string | undefined> = [];
    for (const name of ['Selectric', 'Heather', 'Lagoon', 'Clay']) {
      await press(`${name}, light and dark`);
      for (const side of ['Light', 'Dark']) {
        await choose(side);
        seen.push(drawnIn('Design system'));
      }
    }

    //* Then
    expect(seen).toEqual(themeNames.flatMap((theme) => [`${theme} L`, `${theme} D`]));
    expect(await kept()).toBe(stored);

    //* When
    await act(async () => navigation.navigate('Appearance'));

    //* Then
    expect([themesChosen(), chosen(), drawnIn('System')]).toEqual([
      [['Lagoon'], ['Selectric']],
      ['System'],
      'teal L',
    ]);
  });
});

describe('a start', () => {
  const hide = vi.mocked(SplashScreen.hide);

  test('draws first in the mode kept, never in the phone’s', async () => {
    //* Given
    await AsyncStorage.setItem(key, record({ mode: 'dark' }));
    const read = Promise.withResolvers<void>();
    recordReads(async () => {
      await read.promise;
      return (await reads?.(key)) ?? null;
    });
    await phone.start('/settings/appearance');
    await phone.pass(500);
    expect(hide).not.toHaveBeenCalled();
    expect(screen.queryByText('Mode')).not.toBeOnTheScreen();
    let first: string | undefined;
    hide.mockImplementationOnce(() => {
      first = drawnIn('Dark');
    });

    //* When
    read.resolve();
    await phone.pass(400);

    //* Then
    expect(hide).toHaveBeenCalledTimes(1);
    expect(first).toBe('selectric D');
  });

  test('tells Android the choice that was kept', async () => {
    android.reset('dark');
    await AsyncStorage.setItem(key, record({ mode: 'light' }));
    await open();

    expect([drawnIn('Light'), android.asked]).toEqual(['selectric L', 'light']);
  });

  test.each([
    ['fails', () => Promise.reject(new Error('storage unavailable'))],
    ['never ends', () => new Promise<never>(() => {})],
    ['gives a damaged record', async () => '{"version":1,"val'],
    ['gives choices this build does not know', async () => record({ mode: 'sepia', bar: 'rail' })],
  ])('whose read of the appearance %s opens the app on the defaults', async (_, end) => {
    //* Given
    android.reset('dark');
    recordReads(end);

    //* When
    await open();
    await phone.pass('1 second');

    //* Then
    expect(hide).toHaveBeenCalledTimes(1);
    expect([chosen(), chosenBar()]).toEqual([['System'], ['Floating']]);
    expect(drawnIn('System')).toBe('selectric D');
    // The app is whole: a choice still applies.
    await choose('Light');
    expect(drawnIn('Light')).toBe('selectric L');
  });

  test('that cannot open the app’s services says so in the mode kept', async () => {
    await AsyncStorage.setItem(key, record({ mode: 'dark' }));
    await AsyncStorage.setItem('environments', '{"version":99}');
    await open('/');

    expect(drawnIn("Couldn't read your saved server")).toBe('selectric D');

    // Starting over takes the choice with everything else, and the app shows that at once.
    await press('Start over');
    await screen.findByRole('heading', { name: 'Start over?' });
    await userEvent.press(screen.getAllByRole('button', { name: 'Start over' }).slice(-1)[0]);
    expect(await screen.findByText(welcomeQuestion)).toBeOnTheScreen();
    await phone.pass('1 second');
    expect([await kept(), drawnIn(welcomeQuestion)]).toEqual([null, 'selectric L']);
  });
});

describe('a change of appearance under a sign-in being sent', () => {
  /** A code asked for and not answered yet, with the address typed, in a theme for light and another for dark. */
  const sending = async () => {
    await phone.reset();
    await remembered();
    await AsyncStorage.setItem(key, recordOf({ lightTheme: 'violet', darkTheme: 'teal' }));
    const code = phone.hold('/auth/send-code');
    await open('/sign-in');
    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.org');
    await press(/^(Send|Email me a) code|^Continue/);
    await phone.pass('2 seconds');
    return code;
  };

  test.each([
    ['the phone', () => phoneTurns('dark')],
    [
      'the preference',
      async () => {
        await act(async () => navigation.navigate('Appearance'));
        await choose('Dark');
        await act(async () => navigation.goBack());
      },
    ],
    [
      'the theme',
      async () => {
        await act(async () => navigation.navigate('Appearance'));
        await press('Lagoon, light and dark');
        await act(async () => navigation.goBack());
      },
      'L',
    ],
    [
      'the text size and font',
      async () => {
        await act(async () => navigation.navigate('Appearance'));
        await press('Larger text');
        await choose('System font');
        await press('Lagoon, light and dark');
        await act(async () => navigation.goBack());
        const { fontSize, fontWeight } = StyleSheet.flatten(
          screen.getByLabelText('Email').props.style,
        );
        expect([fontSize, fontWeight]).toEqual([18.7, '400']);
      },
      'L',
    ],
  ] as ReadonlyArray<[string, () => Promise<void>, Mode?]>)(
    'by %s keeps the text, the busy state and the page it scrolls',
    async (_, change, mode = 'D') => {
      //* Given
      const code = await sending();
      const field = screen.getByLabelText('Email');
      const page = scrollerOf(field);
      const busy = screen.getByRole('button', { name: /^Sending/ });

      //* When
      await change();

      //* Then
      expect(StyleSheet.flatten(field.props.style).color).toBe(colorsOf('teal', mode).textPrimary);
      expect(screen.getByLabelText('Email')).toBe(field);
      expect(field).toHaveDisplayValue('ada@example.org');
      expect(screen.getByRole('button', { name: /^Sending/ })).toBe(busy);
      // The same native view, which is what holds how far the page is scrolled.
      expect(scrollerOf(screen.getByLabelText('Email'))).toBe(page);
      await code.release(() => json(400, {}));
    },
  );
});
