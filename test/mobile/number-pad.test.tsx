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
import { type ComponentRef, createRef } from 'react';
import { DeviceEventEmitter, Dimensions, StyleSheet, View } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { promptIntro, promptTitle } from '../../src/app/sign-in/messages';
import { appClientLayer, json } from '../../src/client/test-transport';
import { press, scrollerOf } from './helpers';
import { phoneInsets } from './phone-insets';
import { renderApp } from './render-app';
import { remembered, signedIn, testAccount } from './signed-in';

// The test renderer lays nothing out, so each test supplies what the phone would measure: where the error line is on
// the page, how much of the page the number pad leaves, and how far the page is scrolled. The real height of the pad is
// a device check.

type HostView = ComponentRef<typeof View>;

/** Whether the server refuses the sign-in the phone holds. */
const stub = { ended: false };

/** Every server has no workspace, sends a code when asked, and refuses every code. */
const services = appClientLayer((request) => {
  const { pathname } = new URL(request.url);
  if (pathname === '/api/workspaces')
    return stub.ended ? json(401, { error: 'invalid token' }) : json(200, []);
  if (pathname === '/auth/send-code') return json(200, { message: 'sent' });
  return json(400, { error: 'invalid code' });
});

const open = (initialUrl: string) => renderApp({ initialUrl, client: services });

const openSignIn = async () => {
  await remembered();
  await open('/sign-in');
};

const openChangeServer = async () => {
  await openSignIn();
  await press('Choose another server');
  await press('Multica Cloud, multica.ai');
  await screen.findByText('Sign in to\nMultica Cloud');
};

const openSignInAgain = async () => {
  stub.ended = true;
  await signedIn();
  await open('/');
  await screen.findByText(promptIntro);
};

const codeField = 'Code from the email';
const refused = 'This code is wrong or has expired.';
const notACode = "That isn't a 6-digit code.";

/** The scrolling page around the code field. */
const page = () => scrollerOf(screen.getByLabelText(codeField));

/** Leaves `height` of the page showing, as the number pad does when it opens or closes. */
const showHeight = (height: number) =>
  fireEvent(page(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } });

const scrollPageTo = (y: number) =>
  fireEvent(page(), 'scroll', { nativeEvent: { contentOffset: { x: 0, y } } });

/** Puts what a page measures at 320 to 340. Views share their methods, reached here through a view of the test's own. */
const placeLine = async () => {
  const ref = createRef<HostView>();
  await render(<View ref={ref} />);
  let methods: object | null = ref.current;
  while (methods !== null && !Object.hasOwn(methods, 'measureLayout'))
    methods = Object.getPrototypeOf(methods);
  if (methods === null) throw new Error('No measureLayout to replace.');
  await cleanup();
  return vi
    .spyOn(methods as HostView, 'measureLayout')
    .mockImplementation((_page, answer) => answer(0, 320, 300, 20));
};

/** Records where the page is told to scroll to, each time. */
const recordScrolls = async () => {
  const { default: commands } = await vi.importActual<{
    default: { scrollTo: (view: unknown, x: number, y: number, animated: boolean) => void };
  }>('react-native/Libraries/Components/ScrollView/ScrollViewCommands');
  const scrollTo = vi.spyOn(commands, 'scrollTo').mockImplementation(() => {});
  return () => scrollTo.mock.calls.map(([, , y]) => y);
};

let scrolls: () => readonly number[];
let measured: Awaited<ReturnType<typeof placeLine>>;

beforeEach(async () => {
  stub.ended = false;
  measured = await placeLine();
  scrolls = await recordScrolls();
});

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
  await AsyncStorage.clear();
});

/** The title bar's height in the test renderer, which reports none and leaves the navigator's own. */
const titleBarHeight = 56;

/** Opens the number pad so that `room` is left between the title bar and the pad. */
const openPadLeaving = (room: number) => {
  const height = Dimensions.get('window').height - titleBarHeight - room;
  return act(() => DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height } }));
};
const closePad = () => act(() => DeviceEventEmitter.emit('keyboardDidHide'));

describe.each([
  { name: 'The first sign-in', title: 'Self-hosted', openPage: openSignIn, pinsButton: true },
  {
    name: 'The sign-in to another server',
    title: 'Multica Cloud',
    openPage: openChangeServer,
    pinsButton: true,
  },
  { name: 'Signing in again', title: promptTitle, openPage: openSignInAgain, pinsButton: false },
])('$name, with the number pad open', ({ title, openPage, pinsButton }) => {
  /** Whether the navigator shows the title bar. The renderer draws the title of a hidden one too, as the phone does not. */
  const titleBarShows = () => {
    let part = screen.getByRole('heading', { name: title }).parent;
    while (part !== null && part.props.hidden === undefined) part = part.parent;
    if (part === null) throw new Error('The title is in no title bar.');
    return !part.props.hidden;
  };

  const openCodeEntry = async () => {
    await openPage();
    await userEvent.type(await screen.findByLabelText('Email'), testAccount.email);
    await press('Email me a code');
    return screen.findByLabelText(codeField);
  };

  // 300 of the page shows and the line ends at 340, with 8 of space under it.
  const lineAbovePad = 48;

  test('scrolls to the line about a refused code', async () => {
    //* Given
    const field = await openCodeEntry();
    await showHeight(300);

    //* When
    await userEvent.type(field, '418302', { submitEditing: true });

    //* Then
    expect(await screen.findByText(refused)).toBeOnTheScreen();
    expect(scrolls()).toEqual([lineAbovePad]);
  });

  test('scrolls back up to the line about a refused code when the page was scrolled past it', async () => {
    //* Given
    const field = await openCodeEntry();
    await showHeight(300);
    await userEvent.type(field, '418302');
    await scrollPageTo(500);

    //* When
    await press('Sign in');

    //* Then
    expect(await screen.findByText(refused)).toBeOnTheScreen();
    expect(screen.getByLabelText(codeField)).toHaveDisplayValue('418302');
    expect(scrolls()).toEqual([lineAbovePad]);
  });

  test('scrolls to the line about a rejected paste', async () => {
    //* Given
    const field = await openCodeEntry();
    await showHeight(300);

    //* When
    await userEvent.paste(field, 'hello');

    //* Then
    expect(await screen.findByText(notACode)).toBeOnTheScreen();
    expect(scrolls()).toEqual([lineAbovePad]);
  });

  test('scrolls to the line alone when the pad leaves no room for the boxes beside it', async () => {
    //* Given
    const field = await openCodeEntry();
    await showHeight(41);
    // The boxes with the line are measured first, at 302 to 358.
    measured.mockImplementationOnce((_page, answer) => answer(0, 302, 300, 56));

    //* When
    await userEvent.paste(field, 'hello');

    //* Then
    expect(await screen.findByText(notACode)).toBeOnTheScreen();
    expect(scrolls()).toEqual([307]);
  });

  test('scrolls to the line when the pad opens again over it', async () => {
    //* Given
    const field = await openCodeEntry();
    await showHeight(600);
    await userEvent.paste(field, 'hello');
    expect(await screen.findByText(notACode)).toBeOnTheScreen();
    expect(scrolls()).toEqual([]);

    //* When
    await showHeight(300);

    //* Then
    expect(scrolls()).toEqual([lineAbovePad]);
  });

  test('scrolls the line clear of the system bar when the pad is closed', async () => {
    //* Given
    phoneInsets({ bottom: 48 });
    const field = await openCodeEntry();
    await showHeight(300);

    //* When
    await userEvent.paste(field, 'hello');

    //* Then
    expect(await screen.findByText(notACode)).toBeOnTheScreen();
    // A button kept in place holds the page above the bar. Without one the page passes beneath it, and 252 of the 300
    // are in view.
    expect(scrolls()).toEqual([pinsButton ? lineAbovePad : lineAbovePad + 48]);
  });

  test('stays where it is when the line is already in view', async () => {
    //* Given
    const field = await openCodeEntry();
    await showHeight(300);
    await scrollPageTo(100);

    //* When
    await userEvent.paste(field, 'hello');

    //* Then
    expect(await screen.findByText(notACode)).toBeOnTheScreen();
    expect(scrolls()).toEqual([]);
  });

  test('takes the title bar away while the pad leaves less than the boxes need', async () => {
    //* Given
    const field = await openCodeEntry();
    await userEvent.type(field, '4183');
    // Typing in a test ends by leaving the field, where a person stays in it.
    await fireEvent(field, 'focus');
    expect(titleBarShows()).toBe(true);

    //* When
    await openPadLeaving(63);

    //* Then
    // Without the title bar there is room for both, which must not bring it back.
    expect(titleBarShows()).toBe(false);
    expect(screen.getByLabelText(codeField)).toHaveDisplayValue('4183');

    //* When
    await closePad();

    //* Then
    expect(titleBarShows()).toBe(true);
    expect(screen.getByLabelText(codeField)).toHaveDisplayValue('4183');
  });

  test('keeps the title bar while the pad leaves the boxes their room', async () => {
    //* Given
    const field = await openCodeEntry();
    await userEvent.type(field, '4183');
    // Typing in a test ends by leaving the field, where a person stays in it.
    await fireEvent(field, 'focus');

    //* When
    await openPadLeaving(64);

    //* Then
    expect(titleBarShows()).toBe(true);
  });

  test('scrolls to the boxes of an empty field once the title bar is away', async () => {
    //* Given
    const field = await openCodeEntry();
    await fireEvent(field, 'focus');
    await openPadLeaving(41);
    // The boxes are at 302 to 358.
    measured.mockImplementation((_page, answer) => answer(0, 302, 300, 56));

    //* When
    await showHeight(91);

    //* Then
    expect(scrolls()).toEqual([275]);
  });

  describe('with the title bar away and the boxes in view', () => {
    const openWithBoxesInView = async () => {
      const field = await openCodeEntry();
      await fireEvent(field, 'focus');
      // The boxes are at 302 to 358, and 275 to 366 of the page shows.
      measured.mockImplementation((_page, answer) => answer(0, 302, 300, 56));
      await scrollPageTo(275);
      await openPadLeaving(41);
      await showHeight(91);
      expect(scrolls()).toEqual([]);
      return field;
    };

    test('scrolls back to the boxes when the phone moves the page to the caret alone', async () => {
      //* Given
      await openWithBoxesInView();

      //* When
      await scrollPageTo(233);

      //* Then
      expect(scrolls()).toEqual([275]);
    });

    test('scrolls back to the boxes when the pad returns with the app and the phone moves the page last', async () => {
      //* Given
      await openWithBoxesInView();
      await closePad();
      await showHeight(280);
      await scrollPageTo(100);
      expect(scrolls()).toEqual([]);

      //* When
      await openPadLeaving(41);
      await showHeight(91);
      await scrollPageTo(233);

      //* Then
      expect(scrolls()).toEqual([275, 275]);
    });

    test('lets the person scroll away from the boxes', async () => {
      //* Given
      await openWithBoxesInView();

      //* When
      await fireEvent(page(), 'scrollBeginDrag', { nativeEvent: {} });
      await scrollPageTo(300);
      await fireEvent(page(), 'scrollEndDrag', { nativeEvent: {} });
      await fireEvent(page(), 'momentumScrollBegin', { nativeEvent: {} });
      await scrollPageTo(400);
      await fireEvent(page(), 'momentumScrollEnd', { nativeEvent: {} });

      //* Then
      expect(scrolls()).toEqual([]);

      //* When
      await scrollPageTo(380);

      //* Then
      expect(scrolls()).toEqual([275]);
    });
  });

  test('scrolls the boxes clear of the status bar once the title bar is away', async () => {
    //* Given
    const field = await openCodeEntry();
    await fireEvent(field, 'focus');
    // The boxes are at 302 to 358, at the very top of what shows.
    measured.mockImplementation((_page, answer) => answer(0, 302, 300, 56));
    await scrollPageTo(302);
    await openPadLeaving(41);

    //* When
    await showHeight(91);

    //* Then
    expect(scrolls()).toEqual([275]);
  });

  test('ends above the pad', async () => {
    //* Given
    await openCodeEntry();
    const bottomSpace = () => StyleSheet.flatten(page().parent?.props.style).paddingBottom;
    const closed = bottomSpace();

    //* When
    await act(() =>
      DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 300 } }),
    );

    //* Then
    expect(bottomSpace()).toBe(closed + 300);
  });

  test.runIf(pinsButton)(
    'scrolls "Sign in" with the page while the pad leaves no room to keep it in place',
    async () => {
      //* Given
      const field = await openCodeEntry();
      await userEvent.type(field, '4183');
      const inPage = () => within(page()).queryByRole('button', { name: 'Sign in' });
      expect(inPage()).not.toBeOnTheScreen();

      //* When
      const height = Dimensions.get('window').height - 150;
      await act(() => DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height } }));

      //* Then
      expect(inPage()).toBeOnTheScreen();
      expect(screen.getByLabelText(codeField)).toHaveDisplayValue('4183');
    },
  );
});
