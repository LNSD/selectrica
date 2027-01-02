import {
  Cause,
  Clock,
  DateTime,
  Effect,
  Fiber,
  FiberHandle,
  Option,
  Queue,
  Ref,
  type Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from 'effect';
import type { ClientFailure, Failure } from '../client/failure';
import { LiveConnection } from '../client/live';
import { canTryAgain } from '../client/retry';
import type { ClientServices } from '../client/services';
import { DeviceSignals, networkReturns, returnsAfter } from '../client/signals';
import type { WorkspaceId } from '../client/workspaces';
import { type AccountOwner, Environments } from './environment/environments';
import { LiveEvents } from './live-events';
import { loadPolicy, loadsOnArrival, reloadForAsks, retryWhile } from './load-policy';
import { joinLoad, type LoadStart, makeSharedLoads } from './shared-loads';
import { type Owner, WorkspaceChoice } from './workspace';

/**
 * Whose list is shown: an account on a server, and the workspace chosen there. `generation` tells the workspace from
 * the same one before its data was cleared, whose late work must not reach it.
 */
export interface Place {
  readonly owner: Owner;
  readonly workspace: WorkspaceId;
  readonly generation: number;
}

/** What tells a place from every other, whether or not its sign-in can send requests. */
export interface PlaceId extends Pick<Place, 'workspace' | 'generation'> {
  readonly owner: AccountOwner;
}

/** A place's identity: its server, account, workspace and generation. Compared, never shown. */
export const placeKey = ({ owner, workspace, generation }: PlaceId) =>
  `${owner.environment}/${owner.account}/${workspace}/${generation}`;

const samePlace = (a: Option.Option<Place>, b: Option.Option<Place>) =>
  Option.isSome(a) && Option.isSome(b)
    ? placeKey(a.value) === placeKey(b.value)
    : Option.isNone(a) && Option.isNone(b);

/**
 * What a screen shows of a list of the chosen workspace:
 * - `none`: no workspace is chosen;
 * - `ready`: the workspace and whose it is, its dated copy if any, whether that is still the one `restored` from the
 *   phone, with no load since, whether a refresh the person can see runs, how the last load failed, and whether the copy
 *   is `behind`: a live event, a new connection or a return to the workspace during an older load asked for a reload that
 *   has not succeeded yet.
 */
export type ListView<C> =
  | { readonly status: 'none' }
  | (Place & {
      readonly status: 'ready';
      readonly copy: Option.Option<C>;
      readonly restored: boolean;
      readonly refreshing: boolean;
      readonly failure: Option.Option<Failure>;
      readonly behind: boolean;
    });

export type ReadyList<C> = Extract<ListView<C>, { status: 'ready' }>;

/** What each list of a workspace offers, whatever it holds. */
export interface WorkspaceList<C> {
  /** The list now, then every change. */
  readonly view: Stream.Stream<ListView<C>>;
  /**
   * Loads the list again, or joins the load already running for the workspace. The load goes on when the caller
   * leaves. The result is the time until which nothing is sent, when a refusal for too many requests stated one.
   */
  readonly refresh: Effect.Effect<Option.Option<DateTime.Utc>>;
  /** The same as a screen that shows the list opens: no reason to expect that what failed works now. */
  readonly opened: Effect.Effect<Option.Option<DateTime.Utc>>;
  /** Which of an account's workspaces have a copy of the list on this phone. */
  readonly kept: (
    owner: Owner,
    workspaces: ReadonlyArray<WorkspaceId>,
  ) => Effect.Effect<ReadonlySet<WorkspaceId>>;
  /**
   * Changes the copy of the place `placeKey` names, on screen and on the phone, for what is read apart from the list and
   * kept with it. It does nothing once another place is shown, or without a copy.
   */
  readonly amend: (place: string, change: (copy: C) => C) => Effect.Effect<void>;
}

/** What goes along with a list and must keep step with it, as the agents' pictures do. */
interface Follows<C, L> {
  /** Another place's copy was put on screen, or none is any more. */
  readonly shown: (place: Option.Option<Place>) => Effect.Effect<void>;
  /** The place shown was hidden, before the next one's copy is read. */
  readonly left: Effect.Effect<void>;
  /** A list arrived and is on screen; `isStored` is false while the phone still holds the earlier one. */
  readonly loaded: (
    place: Place,
    list: L,
    result: { readonly copy: C; readonly isStored: boolean },
  ) => Effect.Effect<void>;
  /** There is a reason to expect that what failed works now. */
  readonly mayWorkAgain: Effect.Effect<void>;
}

const nothingFollows: Follows<unknown, unknown> = {
  shown: () => Effect.void,
  left: Effect.void,
  loaded: () => Effect.void,
  mayWorkAgain: Effect.void,
};

/** A list's record in the workspace's data. */
interface ListRecord<C, I> {
  readonly key: string;
  readonly schema: Schema.Codec<C, I>;
  /** The forms to try to store a copy in, the fullest first. */
  readonly forms?: (copy: C) => readonly [C, ...ReadonlyArray<C>];
}

/** What tells one list from another. */
interface ListSource<C, L, I> {
  /** What a log calls it, as in "agent list not stored". */
  readonly name: string;
  /** How the phone stores it (adr-014 decision 15); absent for a list held only while the app runs. */
  readonly record?: ListRecord<C, I>;
  /**
   * Whether the copies of a list with no record are kept in memory, so a workspace left and returned to shows what was
   * loaded. They go once no account is shown.
   */
  readonly remembers?: boolean;
  /** `of` is the whole place the list is of, for what is read apart from it. */
  readonly read: (
    workspace: WorkspaceId,
    of: PlaceId,
  ) => Effect.Effect<L, ClientFailure, ClientServices>;
  /** `earlier` is the copy the list takes the place of, for what the list could not tell. */
  readonly toCopy: (list: L, loadedAt: number, earlier: Option.Option<C>) => C;
  /** The kinds of live event after which the list may differ. */
  readonly reloadKinds: ReadonlyArray<string>;
  /** The types of those kinds that never change the list. */
  readonly quietTypes?: ReadonlyArray<string>;
  /**
   * Whether a first load that failed is tried again too: for a list some screen rests on without telling it is
   * missing.
   */
  readonly retriesFirstLoad?: boolean;
  readonly follows?: Follows<C, L>;
}

/**
 * A list of the chosen workspace that the phone keeps, when it has a `record`, and that stays current by itself
 * (prd-007, "Refresh and recover"; adr-014 decisions 14 and 15). A workspace's copy shows at once, before anything is
 * sent, and never another's. The list loads when a workspace is chosen with a sign-in that can send requests, once a
 * switch has settled, on a return after the away limit, once the phone has a network again, after a live event of its
 * kinds or a new connection, and again after a failure while live updates run. A live event never edits the list. A
 * reply for a workspace no longer shown changes nothing, not even its stored copy.
 */
export const makeWorkspaceList = <C, L, I = never>({
  name,
  record,
  remembers = false,
  read,
  toCopy,
  reloadKinds,
  quietTypes = [],
  retriesFirstLoad = false,
  follows = nothingFollows,
}: ListSource<C, L, I>) =>
  Effect.gen(function* () {
    const environments = yield* Environments;
    const choice = yield* WorkspaceChoice;
    const signals = yield* DeviceSignals;
    const live = yield* LiveEvents;
    const connection = yield* LiveConnection;
    const client = yield* Effect.context<ClientServices>();

    const view = yield* SubscriptionRef.make<ListView<C>>({ status: 'none' });
    const { runningLoad, shareLoad, loadEnded, holdOn, releaseHolds } = yield* makeSharedLoads;
    // How many reloads were asked for, so a load knows whether one was asked while it ran.
    const asked = yield* Ref.make(0);
    // Holds one waiting ask at most, so a burst during a reload costs one more.
    const asks = yield* Queue.sliding<void>(1);
    // Held from a change of the copy shown until it is stored, so the phone never ends with the older of two.
    const changing = yield* Semaphore.make(1);
    /** The copies of the places seen, by `placeKey`, when the list `remembers`. */
    const remembered = yield* Ref.make<ReadonlyMap<string, C>>(new Map());

    const stored = ({ owner, workspace, generation }: Place, { schema }: ListRecord<C, I>) =>
      environments.records(
        { environment: owner.environment, account: { id: owner.account, workspace, generation } },
        schema,
      );

    /** Changes what is shown, only while `of` is still the place shown, and says whether it was. */
    const update = (of: Place, change: (ready: ReadyList<C>) => ListView<C>) =>
      SubscriptionRef.modify(view, (shown): [boolean, ListView<C>] =>
        shown.status === 'ready' && samePlace(Option.some(shown), Option.some(of))
          ? [true, change(shown)]
          : [false, shown],
      );

    const placeOf = (owner: Owner, workspace: WorkspaceId) =>
      Effect.map(
        environments.generation({
          environment: owner.environment,
          account: owner.account,
          workspace,
        }),
        Option.map((generation): Place => ({ owner, workspace, generation })),
      );

    const readCopy = (of: Place) =>
      record === undefined
        ? Effect.map(Ref.get(remembered), (copies) =>
            Option.fromUndefinedOr(copies.get(placeKey(of))),
          )
        : stored(of, record)
            .get(record.key)
            .pipe(Effect.orElseSucceed(() => Option.none<C>()));

    /** Shows a place's copy from the phone, before anything is sent, unless its data was cleared meanwhile. */
    const show = (of: Place) =>
      Effect.gen(function* () {
        const copy = yield* readCopy(of);
        if (!samePlace(yield* placeOf(of.owner, of.workspace), Option.some(of))) return;
        const hold = of.owner.signedIn ? yield* holdOn(placeKey(of)) : Option.none();
        yield* SubscriptionRef.set(view, {
          status: 'ready',
          ...of,
          copy,
          restored: Option.isSome(copy),
          // A load follows when the sign-in can send requests, at once or after the settle delay, so the first frame
          // already shows it loading; unless an earlier visit's refusal still holds it, which then says why.
          refreshing: of.owner.signedIn && Option.isNone(hold),
          failure: Option.map(hold, ({ failure }) => failure),
          behind: false,
        });
      });

    /**
     * Stores a list in the first of its forms that the phone takes, and says whether it holds one; if not, its earlier
     * copy stays. A list with no record is never on the phone. What an earlier unreadable copy held goes with the save.
     */
    const store = (of: Place, copy: C) => {
      if (record === undefined)
        return remembers
          ? Effect.as(
              Ref.update(remembered, (copies) => new Map(copies).set(placeKey(of), copy)),
              false,
            )
          : Effect.succeed(false);
      const { key, forms = (whole) => [whole] } = record;
      const records = stored(of, record);
      const [first, ...smaller] = forms(copy);
      return smaller
        .reduce(
          (saved, form) => Effect.catch(saved, () => records.set(key, form)),
          records.set(key, first),
        )
        .pipe(
          Effect.as(true),
          Effect.catch((failure) =>
            Effect.logError(`${name} list not stored`, Cause.fail(failure)).pipe(
              Effect.annotateLogs('operation', `${key}.store`),
              Effect.as(false),
            ),
          ),
          Effect.tap((isSaved) =>
            isSaved
              ? records
                  .removeSetAside(key)
                  .pipe(
                    Effect.catch((failure) =>
                      Effect.logWarning('unreadable copy not removed', Cause.fail(failure)),
                    ),
                  )
              : Effect.void,
          ),
        );
    };

    /**
     * Shows what `change` makes of the place shown and stores its copy, as one step: the copy and whether the phone holds
     * it, or none when `change` gave none. The copy shows even when it cannot be stored.
     */
    const changeCopy = (
      change: (ready: ReadyList<C>) => Option.Option<{
        readonly copy: C;
        readonly rest: Partial<
          Pick<ReadyList<C>, 'restored' | 'refreshing' | 'failure' | 'behind'>
        >;
      }>,
    ) =>
      SubscriptionRef.modify(
        view,
        (shown): [Option.Option<{ place: Place; copy: C }>, ListView<C>] => {
          if (shown.status !== 'ready') return [Option.none(), shown];
          return Option.match(change(shown), {
            onNone: () => [Option.none(), shown],
            onSome: ({ copy, rest }) => {
              const { owner, workspace, generation } = shown;
              return [
                Option.some({ place: { owner, workspace, generation }, copy }),
                { ...shown, ...rest, copy: Option.some(copy) },
              ];
            },
          });
        },
      ).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.succeedNone,
            onSome: ({ place, copy }) =>
              Effect.map(store(place, copy), (isStored) => Option.some({ copy, isStored })),
          }),
        ),
        changing.withPermits(1),
      );

    const load = (of: Place) =>
      Effect.gen(function* () {
        const askedBefore = yield* Ref.get(asked);
        const result = yield* Effect.result(read(of.workspace, of).pipe(Effect.provide(client)));
        if (result._tag === 'Failure') {
          const failure = result.failure.failure;
          yield* loadEnded(placeKey(of), Option.some(failure));
          yield* update(of, (shown) => ({
            ...shown,
            refreshing: false,
            failure: Option.some(failure),
          }));
          return;
        }
        yield* loadEnded(placeKey(of), Option.none());
        const loadedAt = yield* Clock.currentTimeMillis;
        const behind = askedBefore < (yield* Ref.get(asked));
        const kept = yield* changeCopy((shown) =>
          samePlace(Option.some(shown), Option.some(of))
            ? Option.some({
                // No other load of this place runs, so the copy it shows is the one this list replaces.
                copy: toCopy(result.success, loadedAt, shown.copy),
                rest: { restored: false, refreshing: false, failure: Option.none(), behind },
              })
            : Option.none(),
        );
        if (Option.isSome(kept)) yield* follows.loaded(of, result.success, kept.value);
      }).pipe(
        Effect.ensuring(
          update(of, (shown) => (shown.refreshing ? { ...shown, refreshing: false } : shown)),
        ),
      );

    /** The place shown, none when no request can be sent for it. */
    const current = Effect.map(SubscriptionRef.get(view), (shown): Option.Option<Place> => {
      if (shown.status !== 'ready' || !shown.owner.signedIn) return Option.none();
      const { owner, workspace, generation } = shown;
      return Option.some({ owner, workspace, generation });
    });

    /** Starts a load for the place shown, or finds the one running for it, unless a stated time holds it. */
    const startLoad: Effect.Effect<LoadStart> = Effect.gen(function* () {
      const of = yield* current;
      if (Option.isNone(of)) return { status: 'none' };
      const hold = yield* holdOn(placeKey(of.value));
      if (Option.isSome(hold)) return { status: 'held', until: hold.value.until };
      // Shown before the load is found: it may be a reload that runs with nothing on screen saying so.
      yield* update(of.value, (shown) => ({ ...shown, refreshing: true }));
      return { status: 'running', load: yield* shareLoad(placeKey(of.value), load(of.value)) };
    });

    /**
     * Loads `of`'s list with nothing on screen saying so, after the load already running, which may be too old, and
     * not before the time a refusal states. One reload answers every ask made while it waited.
     */
    const reload = (of: Place) =>
      Effect.gen(function* () {
        while (true) {
          const older = yield* runningLoad(placeKey(of));
          if (Option.isSome(older)) yield* Fiber.await(older.value);
          // Looked at again after the wait: at the stated time a tap may have sent a load, and been refused again.
          const hold = yield* holdOn(placeKey(of));
          if (Option.isNone(hold)) break;
          yield* Effect.sleep(DateTime.distance(yield* DateTime.now, hold.value.until));
        }
        yield* Queue.clear(asks);
        yield* Fiber.await(yield* shareLoad(placeKey(of), load(of)));
      });

    /** Asks for a reload of `of`'s list, which is out of date until one succeeds. */
    const ask = (of: Place) =>
      Effect.gen(function* () {
        yield* Ref.update(asked, (n) => n + 1);
        const shown = yield* SubscriptionRef.get(view);
        if (shown.status === 'ready' && !shown.behind)
          yield* update(of, (ready) => ({ ...ready, behind: true }));
        yield* Queue.offer(asks, undefined);
      });

    const follower = yield* FiberHandle.make<void, never>();
    /**
     * Loads `of`'s list, after the settle delay when it `settles`, then reloads it for each ask, spaced. Following
     * another place stops this one, so a workspace only passed through never loads, not even for a live event.
     */
    const follow = (of: Place, settles: boolean) =>
      FiberHandle.run(
        follower,
        Effect.gen(function* () {
          if (settles) yield* Effect.sleep(loadPolicy.settleDelay);
          yield* Queue.clear(asks);
          // A load left running by an earlier visit may lack what changed since, and its events went unheard.
          if (Option.isSome(yield* runningLoad(placeKey(of)))) yield* ask(of);
          yield* startLoad;
          yield* reloadForAsks(asks, reload(of));
        }),
      );

    // Follows the chosen workspace: another one shows its own copy at once, never the previous one's.
    yield* Effect.forkScoped(
      choice.view.pipe(
        Stream.runForEach((workspaces) =>
          Effect.gen(function* () {
            const next: Option.Option<Place> =
              workspaces.status === 'ready'
                ? yield* Option.match(
                    Option.flatMap(workspaces.snapshot, ({ chosen }) => chosen),
                    {
                      onNone: () => Effect.succeedNone,
                      onSome: ({ id }) => placeOf(workspaces.owner, id),
                    },
                  )
                : Option.none();
            const shown = yield* SubscriptionRef.get(view);
            const previous: Option.Option<Place> =
              shown.status === 'ready' ? Option.some(shown) : Option.none();
            const changed = !samePlace(previous, next);
            // Hidden, and no longer reloaded, before the next place's copy is read, which may take a while.
            if (changed && Option.isSome(previous)) {
              yield* FiberHandle.clear(follower);
              yield* SubscriptionRef.set(view, { status: 'none' });
              yield* follows.left;
            }
            if (workspaces.status === 'none') yield* Ref.set(remembered, new Map());
            if (Option.isNone(next)) {
              if (changed) yield* follows.shown(Option.none());
              return;
            }
            if (changed) {
              yield* show(next.value);
              // After the copy, which waits for nothing, and before a load can bring another list.
              yield* follows.shown(next);
            } else
              yield* update(next.value, (ready) => ({
                ...ready,
                owner: next.value.owner,
                // Signed out while a switch settled, no load follows to end this.
                refreshing: ready.refreshing && next.value.owner.signedIn,
              }));
            const wasSignedIn = Option.exists(previous, ({ owner }) => owner.signedIn);
            const { signedIn: isSignedIn } = next.value.owner;
            if (!changed && !wasSignedIn && isSignedIn) yield* releaseHolds;
            if (!isSignedIn) yield* FiberHandle.clear(follower);
            // Nothing is asked for a place whose data was cleared while its copy was read: it is not shown.
            if (
              !loadsOnArrival({ changed, wasSignedIn, isSignedIn }) ||
              Option.isNone(yield* current)
            )
              return;
            // A start loads at once; a switch from another workspace waits until the person stops on this one.
            yield* follow(next.value, changed && Option.isSome(previous));
          }),
        ),
      ),
    );

    const loadAgain = Effect.andThen(follows.mayWorkAgain, startLoad);

    // A return after the away limit loads the list again.
    yield* Effect.forkScoped(
      Stream.runForEach(returnsAfter(signals.appPhases, loadPolicy.awayLimit), () => loadAgain),
    );

    const askForShown = Effect.flatMap(
      current,
      Option.match({ onNone: () => Effect.void, onSome: ask }),
    );
    yield* Effect.forkScoped(
      Stream.runForEach(
        Stream.merge(
          Stream.filter(live.events(...reloadKinds), ({ type }) => !quietTypes.includes(type)),
          // The first acceptance too: the list may have loaded before it, and a change in between has no event.
          Stream.tap(live.accepted, ({ afterGap }) =>
            afterGap ? follows.mayWorkAgain : Effect.void,
          ),
        ).pipe(
          // Live updates may be stopped, so a network that is back asks too.
          Stream.merge(networkReturns(signals.networkChanges)),
        ),
        () => askForShown,
      ),
    );

    // Without live updates a new connection asks. With no copy the list's own screen offers to try again instead.
    yield* Effect.forkScoped(
      retryWhile(
        Stream.zipLatestWith(
          SubscriptionRef.changes(view),
          connection.changes,
          (shown, state) =>
            shown.status === 'ready' &&
            shown.owner.signedIn &&
            (retriesFirstLoad || Option.isSome(shown.copy)) &&
            Option.exists(shown.failure, canTryAgain) &&
            Option.exists(state, ({ state }) => state === 'running'),
        ),
        askForShown,
      ),
    );

    const list: WorkspaceList<C> = {
      view: SubscriptionRef.changes(view),
      refresh: joinLoad(loadAgain),
      opened: joinLoad(startLoad),
      kept: (owner, workspaces) =>
        Effect.map(
          Effect.filter(workspaces, (workspace) =>
            Effect.flatMap(
              placeOf(owner, workspace),
              Option.match({
                onNone: () => Effect.succeed(false),
                onSome: (of) => Effect.map(readCopy(of), Option.isSome),
              }),
            ),
          ),
          (ids) => new Set(ids),
        ),
      amend: (place, change) =>
        changeCopy(
          (shown) =>
            placeKey(shown) === place
              ? Option.map(shown.copy, (copy) => ({ copy: change(copy), rest: {} }))
              : Option.none(),
          // A page that closes between the two must not leave the phone behind the screen.
        ).pipe(Effect.uninterruptible, Effect.asVoid),
    };
    return list;
  });
