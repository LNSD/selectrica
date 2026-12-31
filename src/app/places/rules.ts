import type {
  NavigationAction,
  NavigationState,
  ParamListBase,
  PartialState,
  Router,
  StackNavigationState,
} from '@react-navigation/native';

// Which place each screen belongs to, and what the root stack may look like (adr-017 decisions 1 and 3). Pure, so that
// links, the menu and every other way to a screen follow one rule.

/** The place the app opens on, and the one Back passes last. */
export const openingPlace = 'Chats' satisfies PlaceName;

const placeNames = ['Chats', 'Team', 'Autopilots'] as const;
export type PlaceName = (typeof placeNames)[number];

export const isPlace = (name: string): name is PlaceName =>
  placeNames.some((place) => place === name);

type Belongs = {
  /** The place a link opens under the screen; undefined for one that comes before an account, which opens over nothing. */
  readonly under: PlaceName | undefined;
  /** Whether it is a list Team opens: Back leads to Team, whichever place was current, and a link adds no second one. */
  readonly teamList?: true;
};
const team: Belongs = { under: 'Team' };
const listOfTeam: Belongs = { under: 'Team', teamList: true };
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
  ArchivedChats: chats,
  ChatMenu: chats,
  RenameChat: chats,
  NewChat: chats,
  LeaveApp: chats,
  Quote: chats,
  Agents: listOfTeam,
  Agent: team,
  Runtimes: listOfTeam,
  Runtime: team,
  Skills: listOfTeam,
  Skill: team,
  SkillFile: team,
  Squads: listOfTeam,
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

/** Whether a link to a screen returns to the one already open rather than adding a second. */
export const opensOnce = (screen: string) => belongingOf(screen).teamList === true;

type Route = NavigationState['routes'][number];

/** The places with `current` the one that is current, from which Back leads to the opening one and then out of the app. */
const onPlace = (route: Route, current: PlaceName): Route => {
  const { state } = route;
  if (state === undefined) return route;
  const at = state.routes.findIndex(({ name }) => name === current);
  const place = state.routes[at];
  if (place === undefined || at === state.index) return route;
  // A state its navigator has not read yet has no history: that is worked out as it is read.
  if (state.stale !== false) return { ...route, state: { ...state, index: at } };
  const opening = state.routes.filter(({ name }) => name === openingPlace && name !== current);
  const history = [...opening, place].map(({ key }) => ({ type: 'route', key }));
  return { ...route, state: { ...state, index: at, history } as NavigationState };
};

/** The place that is current in a state of the root stack. */
export const currentPlace = ({
  routes,
}: Pick<NavigationState | PartialState<NavigationState>, 'routes'>): PlaceName => {
  const state = routes.find(({ name }) => name === 'Places')?.state;
  const name = state?.routes[state.index ?? 0]?.name;
  return name !== undefined && isPlace(name) ? name : openingPlace;
};

/** The root stack as it may be: one `Places`, over nothing but a sign-in left unfinished, and the right one current. */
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
  // Team is current under a list it opens.
  const [next] = above;
  const current = next !== undefined && opensOnce(next.name) ? onPlace(places, 'Team') : places;

  const settled = [...beneath, current, ...above];
  if (current === firstPlaces && settled.length === routes.length) return state;
  return { ...state, routes: settled, index: settled.length - 1 };
};

type RootState = StackNavigationState<ParamListBase>;

/** The root stack's router with `settle` after every step, so that it holds however a screen opens. */
export const keepPlaces = <Action extends NavigationAction>(
  original: Router<RootState, Action>,
): Partial<Router<RootState, Action>> => ({
  getInitialState: (options) => settle(original.getInitialState(options)),
  getRehydratedState: (state, options) => settle(original.getRehydratedState(state, options)),
  getStateForAction: (state, action, options) => {
    const next = original.getStateForAction(state, action, options);
    // A partial one is settled as the navigator reads it, by `getRehydratedState`.
    return next === null || next.stale !== false ? next : settle(next);
  },
});

/** What a link opens: the places alone on one of them, or a screen over the place it belongs to. */
export const linkState = (
  state: PartialState<NavigationState> | undefined,
): PartialState<NavigationState> => {
  const route = state?.routes.at(-1);
  // Every place, by a key of its own: one without a key is built again whenever this state is read, and loses what it shows.
  const on = (place: PlaceName) => ({
    name: 'Places',
    state: {
      index: placeNames.indexOf(place),
      routes: placeNames.map((name) => ({ name, key: name })),
    },
  });
  // Nothing of a link that matches no screen is kept: it can carry a sign-in token meant for another app.
  if (route === undefined) return { routes: [on(openingPlace)] };
  if (route.name === 'Places') {
    const place = route.state?.routes.at(-1)?.name;
    return { routes: [on(place !== undefined && isPlace(place) ? place : openingPlace)] };
  }
  const { under } = belongingOf(route.name);
  return { routes: under === undefined ? [route] : [on(under), route] };
};
