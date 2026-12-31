import { Context, Effect, Layer, Option, type Scope, Stream, SubscriptionRef } from 'effect';
import type { Failure } from '../client/failure';
import { accountKey } from './chat-transcripts';
import { WorkspaceChoice, type WorkspaceView } from './workspace';
import { type PlaceId, placeKey } from './workspace-list';

/** What an action changes: one thing in one workspace. Compared by value, never shown. */
export interface ActionAt {
  readonly place: PlaceId;
  /** Tells the thing from others the same action can change, such as a conversation's ID. */
  readonly target: string;
}

/** The screen that shows an action, as the app names it. Nothing here reads it: the app gets back what it gave. */
export interface Destination {
  readonly screen: string;
  readonly params: object | undefined;
}

/** The change was not made. */
export interface Refused {
  readonly is: 'refused';
  readonly failure: Failure;
}
/** The change may have been made (adr-004 decision 9). */
export interface Unknown {
  readonly is: 'unknown';
  /** How the last try ended. */
  readonly failure: Failure;
  /** Whether that was a refusal, so that only an earlier try may have been saved. */
  readonly isLastRefused: boolean;
}
/** What becomes of what a person entered once the server has it, or of what they asked for with nothing entered. */
export type Past = 'saved' | 'sent' | 'started' | 'done';

/** How an action ended that was not said to be saved. */
export type ActionFailure = Refused | Unknown;

/** An action that failed after its screen was left. */
export interface ActionNotice {
  readonly key: string;
  /** What the person was doing, in their words, such as "Rename the agent". */
  readonly name: string;
  /** What it was done to, as in `ActionAt`. */
  readonly target: string;
  readonly past: Past;
  readonly ended: ActionFailure;
  /** The screen that last showed the action, with what they entered; undefined when none did since the app started. */
  readonly back: Destination | undefined;
}

/** An action's identity: what it does, where, and to what. */
export const actionKey = (name: string, { place, target }: ActionAt) =>
  `${placeKey(place)}/${name}/${target}`;

interface Posted {
  readonly notice: ActionNotice;
  readonly place: PlaceId;
}

interface Held {
  readonly account: string | undefined;
  readonly workspace: string | undefined;
  /** The screen that last showed each action, and how many in front do now. */
  readonly shown: ReadonlyMap<string, { readonly count: number; readonly back: Destination }>;
  readonly posted: ReadonlyArray<Posted>;
}

/**
 * Tells of the actions that failed after the person left their screen (adr-004 decision 25), in memory alone. A notice
 * waits while another workspace is shown, as its screen would open on the wrong one, and goes with its account.
 */
export class ActionNotices extends Context.Service<
  ActionNotices,
  {
    /** Those to tell now, the oldest first. */
    readonly notices: Stream.Stream<ReadonlyArray<ActionNotice>>;
    /** Posts a notice, in place of an earlier one of the same action, unless a screen in front shows that action. */
    readonly post: (place: PlaceId, notice: Omit<ActionNotice, 'back'>) => Effect.Effect<void>;
    /** Whether a screen in front shows the action, and so tells of its end. */
    readonly isShown: (key: string) => Effect.Effect<boolean>;
    readonly dismiss: (key: string) => Effect.Effect<void>;
    /**
     * Says that `back`, in front, shows the action until the scope closes. It takes the action's notice away, and a later
     * one leads there.
     */
    readonly attend: (key: string, back: Destination) => Effect.Effect<void, never, Scope.Scope>;
  }
>()('actions/ActionNotices') {}

/** The account whose data a view shows, as `accountKey` gives it. */
export const accountOf = (view: WorkspaceView) =>
  view.status === 'ready' ? accountKey(view.owner) : undefined;
const workspaceOf = (view: WorkspaceView) =>
  view.status === 'ready'
    ? Option.getOrUndefined(Option.flatMap(view.snapshot, ({ chosen }) => chosen))?.id
    : undefined;

const without = (posted: ReadonlyArray<Posted>, key: string) =>
  posted.some(({ notice }) => notice.key === key)
    ? posted.filter(({ notice }) => notice.key !== key)
    : posted;

export const layer = Layer.effect(
  ActionNotices,
  Effect.gen(function* () {
    const choice = yield* WorkspaceChoice;
    const state = yield* SubscriptionRef.make<Held>({
      account: undefined,
      workspace: undefined,
      shown: new Map(),
      posted: [],
    });
    yield* Effect.forkScoped(
      Stream.runForEach(choice.view, (view) => {
        const account = accountOf(view);
        const workspace = workspaceOf(view);
        return SubscriptionRef.update(state, (now) =>
          now.account === account
            ? { ...now, workspace }
            : { ...now, account, workspace, posted: [] },
        );
      }),
    );
    const count = (key: string, back: Destination, by: 1 | -1) =>
      SubscriptionRef.update(state, (now) => ({
        ...now,
        shown: new Map(now.shown).set(key, {
          count: (now.shown.get(key)?.count ?? 0) + by,
          back,
        }),
        posted: without(now.posted, key),
      }));

    return ActionNotices.of({
      notices: SubscriptionRef.changes(state).pipe(
        Stream.map(({ posted, workspace }) =>
          posted.filter(({ place }) => place.workspace === workspace).map(({ notice }) => notice),
        ),
        Stream.changesWith((a, b) => a.length === b.length && a.every((its, n) => its === b[n])),
      ),
      post: (place, notice) =>
        SubscriptionRef.update(state, (now) => {
          const screen = now.shown.get(notice.key);
          if (now.account !== accountKey(place.owner) || (screen?.count ?? 0) > 0) return now;
          const posted = { place, notice: { ...notice, back: screen?.back } };
          return { ...now, posted: [...without(now.posted, notice.key), posted] };
        }),
      isShown: (key) =>
        Effect.map(SubscriptionRef.get(state), ({ shown }) => (shown.get(key)?.count ?? 0) > 0),
      dismiss: (key) =>
        SubscriptionRef.update(state, (now) => ({ ...now, posted: without(now.posted, key) })),
      attend: (key, back) => Effect.acquireRelease(count(key, back, 1), () => count(key, back, -1)),
    });
  }),
);
