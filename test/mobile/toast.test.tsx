/** @module-tag integration */
import { type NavigationProp, type ParamListBase, useNavigation } from '@react-navigation/native';
import { act, fireEvent, screen, userEvent } from '@testing-library/react-native';
import { useState } from 'react';
import { AppState, DeviceEventEmitter, StyleSheet } from 'react-native';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ToastHost, type ToastOptions, useToast } from '../../src/design/toast';
import { phoneInsets } from './phone-insets';
import { navigation, renderApp } from './render-app';

// The toast of adr-016 decision 19: when it leaves, what replaces it, what lifts it and what cannot be written. Where
// it sits on the glass and what a tap beneath it reaches are the device's to show.

let raise: ReturnType<typeof useToast>;
let setOptions: NavigationProp<ParamListBase>['setOptions'];

const Raiser = () => {
  raise = useToast();
  return null;
};

/** A screen of the stack that raises toasts, and can take its title bar away. */
const RaisingScreen = () => {
  ({ setOptions } = useNavigation<NavigationProp<ParamListBase>>());
  return <Raiser />;
};

let tellProblem: () => void;

/** A host of its own, over an edge that a problem can take. */
const HostWithProblem = () => {
  const [told, setTold] = useState(false);
  tellProblem = () => setTold(true);
  return (
    <ToastHost topEdge={0} bottomEdge={0} outranked={told}>
      <Raiser />
    </ToastHost>
  );
};

const renderRaiser = () =>
  renderApp({ initialUrl: '/fixtures/toast', routes: { 'fixtures/toast': RaisingScreen } });

const show = (words: string, options?: ToastOptions) => act(() => raise(words, options));
/** Lets time pass in short steps, as the phone draws, so each step of a toast starts when the one before it ends. */
const wait = async (milliseconds: number) => {
  for (let passed = 0; passed < milliseconds; passed += 50)
    await act(() => vi.advanceTimersByTimeAsync(50));
};

/** How far from that edge of the screen the toast with these words is held. */
const heldAt = (words: string, edge: 'top' | 'bottom' = 'bottom') => {
  let view: ReturnType<typeof screen.getByText> | null = screen.getByText(words);
  while (view !== null) {
    const distance = StyleSheet.flatten(view.props.style)?.[edge];
    if (typeof distance === 'number') return distance;
    view = view.parent;
  }
  throw new Error(`"${words}" is not held to the ${edge}.`);
};

/** Goes to a screen with a pinned button, 64 high from its top edge to the bottom of what holds it. */
const openPinned = async () => {
  await act(() => navigation.navigate('SelfHosted'));
  const button = await screen.findByRole('button', { name: 'Check address' });
  if (button.parent === null) throw new Error('The pinned button has nothing around it.');
  await fireEvent.layout(button.parent, { width: 300, height: 64 });
};

/** Past the entrance or the exit, whichever is under way. */
const moved = 250;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a toast', () => {
  test('leaves by itself after four seconds', async () => {
    //* Given
    await renderRaiser();
    await show('Signed in');

    //* When
    await wait(4000);
    const before = screen.queryByText('Signed in');
    await wait(2 * moved);

    //* Then
    expect(before).not.toBeNull();
    expect(screen.queryByText('Signed in')).toBeNull();
  });

  test('at the top is held under the status bar on a screen with no title bar', async () => {
    //* Given
    phoneInsets({ top: 52 });
    await renderRaiser();
    await act(() => setOptions({ headerShown: false }));

    //* When
    await show('Diagnostics copied', { place: 'top' });

    //* Then
    expect(heldAt('Diagnostics copied', 'top')).toBe(52 + 8);
  });

  test('leaves at once when tapped', async () => {
    //* Given
    await renderRaiser();
    await show('Signed in');
    await wait(moved);

    //* When
    await userEvent.press(screen.getByRole('button', { name: 'Signed in' }));
    await wait(moved);

    //* Then
    expect(screen.queryByText('Signed in')).toBeNull();
  });

  test('waits while a finger holds it, then has the rest of its time', async () => {
    //* Given
    await renderRaiser();
    await show('Signed in');
    await wait(moved + 2000);
    await fireEvent(screen.getByText('Signed in'), 'touchStart');

    //* When
    await wait(10_000);
    await fireEvent(screen.getByText('Signed in'), 'touchEnd', { nativeEvent: { touches: [] } });
    await wait(1800);
    const before = screen.queryByText('Signed in');
    await wait(2 * moved);

    //* Then
    expect(before).not.toBeNull();
    expect(screen.queryByText('Signed in')).toBeNull();
  });

  test('has its whole time when it replaces another', async () => {
    //* Given
    await renderRaiser();
    await show('Signed in');
    await wait(3000);

    //* When
    await show('Diagnostics copied', { place: 'top' });
    const first = screen.queryByText('Signed in');
    await wait(4000);

    //* Then
    expect(first).toBeNull();
    expect(screen.getByText('Diagnostics copied')).toBeOnTheScreen();
  });

  test('stays until closed when it is an error, beside a timed one', async () => {
    //* Given
    await renderRaiser();
    await show("Couldn't copy", { kind: 'error' });
    await show('Signed in');

    //* When
    await wait(10_000);
    const error = screen.queryByText("Couldn't copy");
    await userEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    await wait(moved);

    //* Then
    expect(error).not.toBeNull();
    expect(screen.queryByText('Signed in')).toBeNull();
    expect(screen.queryByText("Couldn't copy")).toBeNull();
  });

  test('replaces the one that stays when it stays too, and leaves the timed one', async () => {
    //* Given
    await renderRaiser();
    await show("Couldn't copy", { kind: 'error' });
    await show('Signed in');

    //* When
    await show('Code ends soon', { kind: 'warning' });

    //* Then
    expect(screen.queryByText("Couldn't copy")).toBeNull();
    expect(screen.getByText('Code ends soon')).toBeOnTheScreen();
    expect(screen.getByText('Signed in')).toBeOnTheScreen();
  });

  test('is still showing on the next screen', async () => {
    //* Given
    await renderRaiser();
    await show('Signed in');

    //* When
    await act(() => navigation.navigate('About'));

    //* Then
    expect(screen.getByText('Multica on GitHub')).toBeOnTheScreen();
    expect(screen.getByText('Signed in')).toBeOnTheScreen();
  });

  test('is lifted by a pinned button, and comes back down on a screen without one', async () => {
    //* Given
    await renderRaiser();
    await show("Couldn't copy", { kind: 'error' });
    const alone = heldAt("Couldn't copy");

    //* When
    await openPinned();
    const overButton = heldAt("Couldn't copy");
    await act(() => navigation.navigate('About'));

    //* Then
    expect(overButton).toBe(alone + 64);
    expect(heldAt("Couldn't copy")).toBe(alone);
  });

  test('comes back down when the person goes back from a pinned button', async () => {
    //* Given
    await renderRaiser();
    await show("Couldn't copy", { kind: 'error' });
    const alone = heldAt("Couldn't copy");
    await openPinned();
    const overButton = heldAt("Couldn't copy");

    //* When
    await act(() => navigation.goBack());

    //* Then
    expect(overButton).toBe(alone + 64);
    expect(heldAt("Couldn't copy")).toBe(alone);
  });

  test('stays above a pinned button while the keyboard is open, and comes down with it', async () => {
    //* Given
    await renderRaiser();
    await show("Couldn't copy", { kind: 'error' });
    const alone = heldAt("Couldn't copy");
    await openPinned();

    //* When
    await act(() =>
      DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 300 } }),
    );
    const overKeyboard = heldAt("Couldn't copy");
    await act(() => DeviceEventEmitter.emit('keyboardDidHide'));

    //* Then
    expect(overKeyboard).toBe(alone + 300 + 64);
    expect(heldAt("Couldn't copy")).toBe(alone + 64);
  });

  test('is not shown again after the background when it is timed', async () => {
    //* Given
    const listen = vi.spyOn(AppState, 'addEventListener');
    await renderRaiser();
    await show("Couldn't copy", { kind: 'error' });
    await show('Signed in');

    //* When
    await act(() => {
      for (const [event, listener] of listen.mock.calls)
        if (event === 'change') listener('background');
    });

    //* Then
    expect(screen.queryByText('Signed in')).toBeNull();
    expect(screen.getByText("Couldn't copy")).toBeOnTheScreen();
  });

  test('gives way to a problem told at the bottom edge when it is timed, not when it stays', async () => {
    //* Given
    await renderApp({
      initialUrl: '/fixtures/toast',
      routes: { 'fixtures/toast': HostWithProblem },
    });
    await show('Signed in');
    await show('Not saved', { kind: 'error', stays: 'until-closed', closeMark: true });

    //* When
    await act(() => tellProblem());

    //* Then
    expect(screen.queryByText('Signed in')).toBeNull();
    expect(screen.queryByText('Not saved')).not.toBeNull();
  });
});

describe('the options of a toast', () => {
  test('refuse what the design does not allow', () => {
    const refused: ReadonlyArray<ToastOptions> = [
      // @ts-expect-error A warning stays until it is closed.
      { kind: 'warning', stays: 4 },
      // @ts-expect-error An error stays until it is closed.
      { kind: 'error', stays: 8 },
      // @ts-expect-error An error always has its close mark.
      { kind: 'error', closeMark: false },
      // @ts-expect-error A warning always has its symbol.
      { kind: 'warning', symbol: false },
      // @ts-expect-error A toast that stays has no time to draw.
      { stays: 'until-closed', timeLine: true },
      // @ts-expect-error An error stays, so it has no time to draw.
      { kind: 'error', timeLine: true },
      // @ts-expect-error A toast that stays is closed by its mark.
      { stays: 'until-closed', closeMark: false },
      // @ts-expect-error Its colours come from its kind and tone, never from the screen.
      { color: 'failed' },
    ];

    expect(refused).toHaveLength(8);
  });
});
