import { screen, userEvent, within } from '@testing-library/react-native';

/** A stored record, in the format the app writes (adr-014 decision 17). */
export const record = (value: unknown) => JSON.stringify({ version: 1, value });

/** Presses the button named `name`, once it shows. */
export const press = async (name: string | RegExp) =>
  userEvent.press(await screen.findByRole('button', { name }));

/** The connection bar's own `words`. Home and Settings say the state on their buttons in the same ones. */
export const inBar = (words: string) =>
  within(screen.getByTestId('connection-bar')).getByText(words);

type Shown = ReturnType<typeof screen.getByText>;

/** The list or page that scrolls `inside`. */
export const scrollerOf = (inside: Shown) => {
  let view: Shown | null = inside;
  while (view !== null && view.type !== 'RCTScrollView') view = view.parent;
  if (view === null) throw new Error('Nothing here scrolls.');
  return view;
};

/** Pulls down the list or page that scrolls `inside`, the refresh gesture, which has no control to press. */
export const pullToRefresh = (inside: Shown) => userEvent.pullToRefresh(scrollerOf(inside));

/** Where a finger is, and when. */
export interface Touch {
  readonly x: number;
  readonly y: number;
  readonly time: number;
}

/**
 * What React Native's responder system sends a view of one finger now at `now`, which came down at `start` and was at
 * `before` in the event before. The renderer has no touches, so a test of a drag sends these itself.
 */
export const touchEvent = (now: Touch, start: Touch, before: Touch) => ({
  persist: () => {},
  // A button drops a lift that names no view, and one outside a view it has measured.
  currentTarget: { measure: () => {} },
  nativeEvent: { identifier: 0, touches: [{}], changedTouches: [{}], pageX: now.x, pageY: now.y },
  touchHistory: {
    numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0,
    mostRecentTimeStamp: now.time,
    touchBank: [
      {
        touchActive: true,
        startPageX: start.x,
        startPageY: start.y,
        startTimeStamp: start.time,
        currentPageX: now.x,
        currentPageY: now.y,
        currentTimeStamp: now.time,
        previousPageX: before.x,
        previousPageY: before.y,
        previousTimeStamp: before.time,
      },
    ],
  },
});
