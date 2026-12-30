/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent } from '@testing-library/react-native';
import { useReducer } from 'react';
import { StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { appClientLayer, transportFailure } from '../../src/client/test-transport';
import { Text } from '../../src/design/text';
import { writeTo } from '../../src/trace/trace';
import { goTo, record, scrollerOf } from './helpers';
import { phoneInsets } from './phone-insets';
import { navigation, renderApp } from './render-app';
import { signedIn } from './signed-in';

/** What Team holds, which only the test of a place draws. */
vi.mock('../../src/app/team/screen', () => ({
  default: () => {
    throw new TypeError('Team failed');
  },
}));

// A screen that throws while rendering, in the app's own stack. That the app stays open on a phone is the device's to
// show.

const path = 'fixtures/failing';
const secret = 'mul_synthetic_secret';
const title = "Couldn't show this screen";

let failing = true;
let lines: Array<string> = [];
let previous: ReturnType<typeof writeTo>;

/** Draws the screen again, as fresh data does. */
let redraw: () => void;

const Failing = () => {
  [, redraw] = useReducer((drawn: number) => drawn + 1, 0);
  if (failing) throw new TypeError(`cannot read ${secret}`);
  return <Text>Runs of today</Text>;
};

/** Opens the failing screen over About, as a tap there would. */
const openOverAbout = async () => {
  await renderApp({ initialUrl: '/about', routes: { [path]: Failing } });
  await act(() => navigation.navigate(path as 'About'));
};

const failures = () =>
  lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter(({ message }) => message === 'screen failed to render');

beforeEach(() => {
  failing = true;
  lines = [];
  previous = writeTo((line) => lines.push(line));
  // React reports a caught error on the console as well.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  await cleanup();
  await AsyncStorage.clear();
  writeTo(previous);
  vi.restoreAllMocks();
});

describe('a screen that throws while rendering', () => {
  test('shows what happened, that saved data is unchanged and what to do', async () => {
    //* When
    await openOverAbout();

    //* Then
    expect(await screen.findByText(title)).toBeOnTheScreen();
    expect(screen.getByText(/What's saved on this phone was not changed\./)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  test('says so under the status bar on a place, which has no title bar, and leaves the bar', async () => {
    //* Given
    phoneInsets({ top: 52 });
    await signedIn();
    await AsyncStorage.setItem(
      'environment/e0/account/account-1/workspaces',
      record({
        workspaces: [{ id: 'a', name: 'Acme', slug: 'acme' }],
        unreadable: 0,
        loadedAt: 0,
      }),
    );

    //* When
    await renderApp({ initialUrl: '/workspace/team', client: appClientLayer(transportFailure) });

    //* Then
    const { contentContainerStyle } = scrollerOf(await screen.findByText(title)).props;
    expect(StyleSheet.flatten(contentContainerStyle).paddingTop).toBe(52 + 16);
    await goTo('Autopilots');
    expect(screen.getByRole('heading', { name: 'Autopilots' })).toBeOnTheScreen();
  });

  test('leaves Back to the screen beneath', async () => {
    //* Given
    await openOverAbout();
    await screen.findByText(title);

    //* When
    await act(() => navigation.goBack());

    //* Then
    expect(navigation.getCurrentRoute()?.name).toBe('About');
    expect(screen.queryByText(title)).toBeNull();
    expect(screen.getByRole('heading', { name: 'About this app' })).toBeOnTheScreen();
  });

  test('renders on Try again once it stops throwing, and says so again until then', async () => {
    //* Given
    await openOverAbout();
    await userEvent.press(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(title)).toBeOnTheScreen();
    failing = false;

    //* When
    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));

    //* Then
    expect(await screen.findByText('Runs of today')).toBeOnTheScreen();
    expect(screen.queryByText(title)).toBeNull();
  });

  test('renders afresh when the person comes back from a screen opened over it', async () => {
    //* Given
    await openOverAbout();
    await screen.findByText(title);
    await act(() => navigation.navigate('SelfHosted'));
    failing = false;

    //* When
    await act(() => navigation.goBack());

    //* Then
    expect(await screen.findByText('Runs of today')).toBeOnTheScreen();
    expect(screen.queryByText(title)).toBeNull();
  });

  test('that starts failing under another screen leaves that one open, and shows the message on return', async () => {
    //* Given
    failing = false;
    await openOverAbout();
    await screen.findByText('Runs of today');
    await act(() => navigation.navigate('SelfHosted'));
    failing = true;

    //* When
    await act(() => redraw());

    //* Then
    expect(navigation.getCurrentRoute()?.name).toBe('SelfHosted');
    expect(failures()).toHaveLength(1);
    await act(() => navigation.goBack());
    expect(await screen.findByText(title)).toBeOnTheScreen();
  });

  test('records its name and the class of the error, never the words of the error', async () => {
    //* When
    await openOverAbout();
    await screen.findByText(title);

    //* Then
    expect(failures()).toEqual([
      expect.objectContaining({
        type: 'log',
        level: 'Error',
        outcome: 'defect',
        failure: 'TypeError',
        attributes: { screen: path },
      }),
    ]);
    expect(lines.join('\n')).not.toContain(secret);
  });
});
