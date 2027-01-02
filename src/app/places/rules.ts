import type {
  NavigationAction,
  NavigationState,
  ParamListBase,
  PartialState,
  Router,
  StackNavigationState,
  TabNavigationState,
} from '@react-navigation/native';
import { Equal } from 'effect';
import type { OpenAtArchived } from '../chats/parts';

// Which place each screen belongs to, where Back leads from a list, and what the root stack may look like (adr-017
// decisions 1 and 3). Pure, so that links, the menu and every other way to a screen follow one rule.

/** The place the app opens on, and the one Back passes last. */
export const openingPlace = 'Chats' satisfies PlaceName;

const placeNames = ['Chats', 'Team', 'Autopilots'] as const;
export type PlaceName = (typeof placeNames)[number];

/** The lists the full menu opens. Each has the bar as a place does, with More current, and is one step of Back over a place. */
const listNames = ['Agents', 'Squads', 'Skills', 'Runtimes'] as const;
export type ListName = (typeof listNames)[number];

const isIn =
  <Name extends string>(names: ReadonlyArray<Name>) =>
  (name: string): name is Name =>
    names.some((one) => one === name);
export const isPlace = isIn(placeNames);
const isList = isIn(listNames);

/** Every screen with the bar under it. */
const barNames = [...placeNames, ...listNames];
const hasBar = isIn(barNames);

/** The place under a list that a link opens before the person has been on any. */
const placeUnderList = 'Team' satisfies PlaceName;

type Belongs = {
  /** The place a link opens under the screen; undefined for one that comes before an account, which opens over nothing. */
  readonly under: PlaceName | undefined;
};
const team: Belongs = { under: 'Team' };
const autopilots: Belongs = { under: 'Autopilots' };
const chats: Belongs = { under: 'Chats' };
/** About the app and no place's own. */
const app: Belongs = { under: openingPlace };
const beforeAccount: Belongs = { under: undefined };

/** Where every screen over the places belongs. */
const belongs: Readonly<
  Record<Exclude<keyof ReactNavigation.RootParamList, 'Places' | 'Menu'>, Belongs>
> = {
  Setup: beforeAccount,
  SelfHosted: beforeAccount,
  SignIn: beforeAccount,
  SignInCode: beforeAccount,
  SignInToReplacement: beforeAccount,
  SignInToReplacementCode: beforeAccount,
  SignInAgain: app,
  Conversation: chats,
  ChatMenu: chats,
  RenameChat: chats,
  SearchChats: chats,
  FilterChats: chats,
  ChatImage: chats,
  NewChat: chats,
  LeaveApp: chats,
  Quote: chats,
  Agent: team,
  Runtime: team,
  Skill: team,
  SkillFile: team,
  Squad: team,
  Autopilot: autopilots,
  AutopilotRuns: autopilots,
  SwitchWorkspace: app,
  Settings: app,
  Appearance: app,
  Account: app,
  Connection: app,
  Diagnostics: app,
  DiagnosticsEntry: app,
  About: app,
  Catalogue: app,
};
/** By any name, as the screen tests add screens of their own, which open over the opening place. */
const belongsByName: Readonly<Record<string, Belongs | undefined>> = belongs;
const belongingOf = (screen: string) => belongsByName[screen] ?? { under: openingPlace };

type Route = NavigationState['routes'][number];
type PartialRoute = PartialState<NavigationState>['routes'][number];

type State = Pick<NavigationState | PartialState<NavigationState>, 'routes'>;

const currentRoute = ({ routes }: State) => {
  const state = routes.find(({ name }) => name === 'Places')?.state;
  return state?.routes[state.index ?? 0];
};

/** The place or the list that is current in a state of the root stack. */
export const currentScreen = (state: State): PlaceName | ListName => {
  const name = currentRoute(state)?.name;
  return name !== undefined && hasBar(name) ? name : openingPlace;
};

/** The same, with where a link asks it to open. */
export const askedScreen = (state: State) => {
  const params = currentRoute(state)?.params;
  return { screen: currentScreen(state), ...(params !== undefined && { params }) };
};

type PlacesState = TabNavigationState<ParamListBase>;

/** The place the person is on, or was on before the list that is current. */
const lastPlace = ({ history, routes }: PlacesState) =>
  history
    .map(({ key }) => routes.find((route) => route.key === key)?.name)
    .findLast((name) => name !== undefined && isPlace(name));

/** With a list current, Back leads to the place `from`, then to the opening one. The library alone would pass `from` over. */
const overPlace = (state: PlacesState, from: string): PlacesState => {
  const current = state.routes[state.index];
  if (current === undefined || !isList(current.name)) return state;
  const steps = new Set<string>([openingPlace, from, current.name]);
  const history = [...steps].flatMap((step) =>
    state.routes
      .filter(({ name }) => name === step)
      .map(({ key }) => ({ type: 'route' as const, key })),
  );
  return { ...state, history };
};

/** The router of the places, with the place a list was opened on kept under it. */
export const keepPlaceUnderList = <Action extends NavigationAction>(
  original: Router<PlacesState, Action>,
): Partial<Router<PlacesState, Action>> => ({
  getRehydratedState: (state, options) =>
    state.stale === false
      ? original.getRehydratedState(state, options)
      : overPlace(original.getRehydratedState(state, options), placeUnderList),
  getStateForAction: (state, action, options) => {
    const next = original.getStateForAction(state, action, options);
    return next === null || next.stale !== false
      ? next
      : overPlace(next, lastPlace(state) ?? openingPlace);
  },
});

/** The root stack as it may be: one `Places`, over nothing but a sign-in left unfinished. */
export const settle = <State extends NavigationState>(state: State): State => {
  const { routes } = state;
  const isPlaces = ({ name }: Route) => name === 'Places';
  const firstAt = routes.findIndex(isPlaces);
  const lastAt = routes.findLastIndex(isPlaces);
  const firstPlaces = routes[firstAt];
  const lastPlaces = routes[lastAt];
  if (firstPlaces === undefined || lastPlaces === undefined) return state;

  // A second `Places` returns to the first, which keeps what it shows and takes the place that was asked for.
  const places =
    firstPlaces === lastPlaces ? firstPlaces : { ...firstPlaces, params: lastPlaces.params };
  // The pages of a sign-in stay, for the places to hand over to again with what the person typed.
  const beneath = routes
    .slice(0, firstAt)
    .filter(({ name }) => belongingOf(name).under === undefined);
  // The full menu closes under any screen that opens, so Back never returns to it.
  const front = routes.at(-1);
  const above = routes
    .slice(lastAt + 1)
    .filter((route) => route.name !== 'Menu' || route === front);

  const settled = [...beneath, places, ...above];
  if (places === firstPlaces && settled.length === routes.length) return state;
  return { ...state, routes: settled, index: settled.length - 1 };
};

type RootState = StackNavigationState<ParamListBase>;

type Followed = { readonly name: string; readonly params: object | undefined };

/** The screen a link followed with the app open asks for. Only a link's action carries a path: no tap gives one. */
const followedLink = ({ type, payload }: NavigationAction): Followed | undefined => {
  if (type !== 'NAVIGATE' || payload === undefined) return undefined;
  const { name, path, params } = payload as Partial<Followed> & { readonly path?: string };
  return name === undefined || path === undefined ? undefined : { name, params };
};

const asksForPlaces = ({ type, payload }: NavigationAction) =>
  type === 'NAVIGATE' && (payload as Partial<Followed> | undefined)?.name === 'Places';

/**
 * Whether the pages that sign in to the server in use are in front. Going to the places would close them and lose what was
 * typed, and before a first sign-in there is nothing there to see. They are left by signing in or by Back.
 */
const isSigningIn = ({ routes }: RootState) => {
  const front = routes.at(-1)?.name;
  return front === 'SignIn' || front === 'SignInCode';
};

/** Whether the screen in front already shows what a link asks for. */
const shows = ({ routes }: RootState, { name, params }: Followed) => {
  const front = routes.at(-1);
  return front?.name === name && Equal.equals({ ...front.params, ...params }, { ...front.params });
};

/** The root stack's router with `settle` after every step, so that it holds however a screen opens. */
export const keepPlaces = <Action extends NavigationAction>(
  original: Router<RootState, Action>,
): Partial<Router<RootState, Action>> => {
  const step: typeof original.getStateForAction = (state, action, options) => {
    if (asksForPlaces(action) && isSigningIn(state)) return state;
    const link = followedLink(action);
    if (link === undefined) return original.getStateForAction(state, action, options);
    // `NAVIGATE` would give the page in front the link's parameters, and the page the person was on would be gone.
    return original.getStateForAction(
      state,
      shows(state, link) ? action : { ...action, type: 'PUSH' },
      options,
    );
  };
  return {
    getInitialState: (options) => settle(original.getInitialState(options)),
    getRehydratedState: (state, options) => settle(original.getRehydratedState(state, options)),
    getStateForAction: (state, action, options) => {
      const next = step(state, action, options);
      // A partial one is settled as the navigator reads it, by `getRehydratedState`.
      return next === null || next.stale !== false ? next : settle(next);
    },
  };
};

/** Whether a link asks for the archived chats, the one thing a place takes from a link. */
const asksForArchived = ({ name, params }: PartialRoute) =>
  name === 'Chats' && (params as { readonly at?: unknown } | undefined)?.at === 'archived';

/** What a link opens: the places alone on one of them or on a list, or a screen over the place it belongs to. */
export const linkState = (
  state: PartialState<NavigationState> | undefined,
): PartialState<NavigationState> => {
  const route = state?.routes.at(-1);
  // Every one, by a key of its own: one without a key is built again whenever this state is read, and loses what it shows.
  const on = (current: PlaceName | ListName, params?: object) => ({
    name: 'Places',
    state: {
      index: barNames.indexOf(current),
      routes: barNames.map((name) => ({
        name,
        key: name,
        ...(name === current && params !== undefined && { params }),
      })),
    },
  });
  // Nothing of a link that matches no screen is kept: it can carry a sign-in token meant for another app.
  if (route === undefined) return { routes: [on(openingPlace)] };
  if (route.name === 'Places') {
    const asked = route.state?.routes.at(-1);
    if (asked === undefined || !hasBar(asked.name)) return { routes: [on(openingPlace)] };
    // An object of its own each time, as a page goes where it is asked once for each.
    const params = asksForArchived(asked)
      ? ({ at: 'archived' } satisfies OpenAtArchived)
      : undefined;
    return { routes: [on(asked.name, params)] };
  }
  const { under } = belongingOf(route.name);
  return { routes: under === undefined ? [route] : [on(under), route] };
};
