import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, waitFor, within } from '@testing-library/react-native';

/** A stored record, in the format the app writes (adr-014 decision 17). */
export const record = (value: unknown) => JSON.stringify({ version: 1, value });

/** Presses the button named `name`, once it shows. */
export const press = async (name: string | RegExp) =>
  userEvent.press(await screen.findByRole('button', { name }));

const realTimeout = globalThis.setTimeout;
/** Waits in real time, as the phone's storage answers, and leaves the app's clock where it is. */
const moment = () => act(() => new Promise<void>((done) => realTimeout(done, 10)));
/**
 * Waits until the first load of the workspace list has ended. The list shows before it is saved, and a picker opened
 * meanwhile joins that load instead of asking the server.
 */
export const listLoaded = async () => {
  for (let n = 0; n < 400; n++) {
    const saved = (await AsyncStorage.getAllKeys()).some((key) => key.endsWith('/workspaces'));
    // What the load does after its save needs no more than this.
    await moment();
    if (saved) return;
  }
  throw new Error('The workspace list was not saved.');
};

/** Opens one of the team's views from Home, by way of Team home. */
export const openTeamView = async (tile: RegExp) => {
  await press(/^Team/);
  await press(tile);
};

/** Opens Account from Home, by way of Settings. */
export const openAccount = async () => {
  await press(/^Settings/);
  await press(/^Account, /);
};

/** Every text of About, in order, the same wherever it was opened from. The renderer puts the app bar's title last. */
export const aboutTexts = (version: string, build: 'test' | 'store' = 'test') => [
  'Version',
  version,
  'This app is an independent client for Multica. It is not affiliated with or endorsed by Index Labs.',
  'Releases of this app',
  'Multica on GitHub',
  ...(build === 'test' ? ['Design system catalogue (test builds)'] : []),
  'About this app',
];

/** Every text on the screen in front, in order. */
export const textsInFront = () =>
  screen
    .getAllByText(/./)
    .map(({ children }) => children.filter((child) => typeof child === 'string').join(''));

/** The connection bar's own `words`. Home and Settings say the state on their buttons in the same ones. */
export const inBar = (words: string) =>
  within(screen.getByTestId('connection-bar')).getByText(words);

/** Presses Account's own "Sign in again", which stands above the connection bar's button of that name. */
export const signInAgainOnAccount = async () => {
  const offers = await waitFor(() => {
    const shown = screen.getAllByRole('button', { name: 'Sign in again' });
    if (shown.length !== 2) throw new Error(`"Sign in again" is offered ${shown.length} times.`);
    return shown;
  });
  await userEvent.press(offers[0]);
};

/** Presses "Sign out" on the open confirmation prompt, which is over a screen with a button of that name too. */
export const confirmSignOut = async () => {
  await screen.findByRole('heading', { name: 'Sign out?' });
  const [last] = screen.getAllByRole('button', { name: 'Sign out' }).slice(-1);
  await userEvent.press(last);
};

/** Presses Back with the confirmation prompt open: the phone tells the prompt's own window, not the app's. */
export const closePromptWithBack = async () => {
  await fireEvent(screen.getByTestId('scrim'), 'requestClose');
};

/** Signs out from the open screen as the person who goes ahead. */
export const signOut = async () => {
  await press('Sign out');
  await confirmSignOut();
};

type Shown = ReturnType<typeof screen.getByText>;

/** Every text drawn in a part, hidden ones too, in order. */
export const textsIn = (part: Shown) =>
  part
    .queryAll(({ type }) => type === 'RCTText')
    .map(({ children }) => children.filter((child) => typeof child === 'string').join(''));

/** Whether the bar titled `title` shows. The renderer draws the title of a hidden one too, as the phone does not. */
export const titleBarShows = (title: string) => {
  let part: Shown | null = screen.getByRole('heading', { name: title }).parent;
  while (part !== null && part.props.hidden === undefined) part = part.parent;
  if (part === null) throw new Error('The title is in no title bar.');
  return !part.props.hidden;
};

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
