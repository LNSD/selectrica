import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { navigation } from './render-app';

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

/** The screens open, first to last, the places by the one that is current: `Places:Team`. */
export const routes = () =>
  navigation
    .getRootState()
    ?.routes.map(({ name, state }) =>
      name === 'Places' ? `${name}:${state?.routes[state.index ?? 0]?.name}` : name,
    );

/** Opens the workspace switcher over any screen, as its link does. */
export const openSwitcher = () => act(async () => navigation.navigate('SwitchWorkspace'));

/** A place, or More, in the bar in front. */
export const inPlaces = (name: string | RegExp) =>
  within(screen.getAllByTestId('places-bar').slice(-1)[0]).getByRole('tab', { name });

/** Taps a place in the bar, once the bar shows. */
export const goTo = async (name: string | RegExp) => {
  await screen.findAllByTestId('places-bar');
  await userEvent.press(inPlaces(name));
};

/** Opens the full menu, and returns what is in its card. */
export const openMenu = async () => {
  await goTo('More');
  return within(await screen.findByTestId('full-menu'));
};

/** Opens a view, or the workspace switcher, from the full menu. */
export const openFromMenu = async (name: string | RegExp) => {
  const menu = await openMenu();
  await userEvent.press(await menu.findByRole('button', { name }));
};

/** What the full menu says of a view, by its name and state. The menu is closed again. */
export const menuLine = async (name: RegExp): Promise<string> => {
  const menu = await openMenu();
  const { accessibilityLabel } = (await menu.findByRole('button', { name })).props;
  await act(async () => navigation.goBack());
  return accessibilityLabel;
};

/** What a place says of itself under its title, by its name and state. The person is on it then. */
export const placeLine = async (name: RegExp): Promise<string> => {
  await goTo(name);
  const [, ...words] = heading();
  return words.filter((said) => said.trim() !== '' && !said.startsWith('· saved ')).join(', ');
};

/** The name of the workspace, when a saved copy loaded, the title and the state at the top of the screen in front, as far as each is there. */
export const heading = () => {
  const [part] = screen.queryAllByTestId('workspace-heading').slice(-1);
  return part === undefined ? [] : textsIn(part, { spare: false });
};

/** Opens Account from a place, by way of Settings. */
export const openAccount = async () => {
  await openFromMenu(/^Settings/);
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

/** Whether `text` is not seen, and only keeps the room its words would take. */
const isSpare = (text: Shown) => {
  let view: Shown | null = text;
  while (view !== null && view.props.testID !== 'spare-words') view = view.parent;
  return view !== null;
};

/** Every text on the screen in front, in order. */
export const textsInFront = () =>
  screen
    .getAllByText(/./)
    .map(({ children }) => children.filter((child) => typeof child === 'string').join(''));

/** The connection notice's own `words`. The full menu and Settings say the state in the same ones. */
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
export const textsIn = (part: Shown, { spare = true }: { readonly spare?: boolean } = {}) =>
  part
    .queryAll(({ type }) => type === 'RCTText')
    .filter((text) => spare || !isSpare(text))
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

/** Whether what is `inside` can be scrolled sideways, as code is. */
export const scrollsSideways = (inside: Shown) => {
  let view: Shown | null = inside;
  while (view !== null && view.type !== 'AndroidHorizontalScrollView') view = view.parent;
  return view !== null;
};

/** Pulls down the list or page that scrolls `inside`, the refresh gesture, which has no control to press. */
export const pullToRefresh = (inside: Shown) => userEvent.pullToRefresh(scrollerOf(inside));

/** Whether the indicator of the list or page that scrolls `inside` turns. It has no words or role to find it by. */
export const isRefreshing = (inside: Shown): boolean => {
  let view: Shown | null = scrollerOf(inside);
  while (view !== null && view.props.refreshing === undefined) view = view.parent;
  if (view === null) throw new Error('Nothing here can be pulled down.');
  return view.props.refreshing;
};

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
