import {
  Cause,
  Clock,
  Context,
  DateTime,
  Duration,
  Effect,
  Fiber,
  FiberHandle,
  Layer,
  Option,
  Queue,
  Ref,
  Schema,
  Stream,
  SubscriptionRef,
} from 'effect';
import { type Agent, readAgents } from '../client/agents';
import type { Failure } from '../client/failure';
import { LiveConnection } from '../client/live';
import { canTryAgain } from '../client/retry';
import type { ClientServices } from '../client/services';
import { DeviceSignals, returnsAfter } from '../client/signals';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { WorkspaceId } from '../client/workspaces';
import { Environments } from './environment/environments';
import { LiveEvents } from './live-events';
import { loadPolicy, loadsOnArrival, retryWhile } from './load-policy';
import { joinLoad, type LoadStart, makeSharedLoads } from './shared-loads';
import { type Owner, WorkspaceChoice } from './workspace';

/**
 * An agent as the phone keeps it: what the server sent for its state, as it sent it, so the word it shows is decided
 * when it is drawn (`agentWord`). `availability` is absent when the server sent none.
 */
const Kept = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  status: Schema.String,
  availability: Schema.optionalKey(Schema.String),
  bound: Schema.Boolean,
});
export type Kept = typeof Kept.Type;

/**
 * The last successful agent list of one workspace and when it loaded: one copy per workspace, with no age expiry
 * (adr-014 decision 15). `unreadable` counts the entries the app could not read.
 */
const Copy = Schema.Struct({
  agents: Schema.Array(Kept),
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
export type Copy = typeof Copy.Type;

const copyKey = 'agents';

/**
 * Whose agents are shown: an account on a server, and the workspace chosen there. `generation` tells the workspace from
 * the same one before its data was cleared, whose late work must not reach it.
 */
interface Place {
  readonly owner: Owner;
  readonly workspace: WorkspaceId;
  readonly generation: number;
}

/** A place's identity: its server, account, workspace and generation. */
const placeKey = ({ owner, workspace, generation }: Place) =>
  `${owner.environment}/${owner.account}/${workspace}/${generation}`;

const samePlace = (a: Option.Option<Place>, b: Option.Option<Place>) =>
  Option.isSome(a) && Option.isSome(b)
    ? placeKey(a.value) === placeKey(b.value)
    : Option.isNone(a) && Option.isNone(b);

/**
 * What the screen shows of the chosen workspace's agents:
 * - `none`: no workspace is chosen;
 * - `ready`: the workspace and whose it is, its dated copy if any, whether a refresh the person can see runs, how the
 *   last load failed, and whether the copy is `behind`: a live event, a new connection or a return to the workspace
 *   during an older load asked for a reload that has not succeeded yet.
 */
export type AgentsView =
  | { readonly status: 'none' }
  | (Place & {
      readonly status: 'ready';
      readonly copy: Option.Option<Copy>;
      readonly refreshing: boolean;
      readonly failure: Option.Option<Failure>;
      readonly behind: boolean;
    });

type Ready = Extract<AgentsView, { status: 'ready' }>;

export class AgentList extends Context.Service<
  AgentList,
  {
    /** The agents now, then every change. */
    readonly view: Stream.Stream<AgentsView>;
    /**
     * Loads the list again, or joins the load already running for the workspace. The load goes on when the caller
     * leaves. The result is the time until which nothing is sent, when a refusal for too many requests stated one.
     */
    readonly refresh: Effect.Effect<Option.Option<DateTime.Utc>>;
    /** Which of an account's workspaces have a copy of their agents on this phone. */
    readonly kept: (
      owner: Owner,
      workspaces: ReadonlyArray<WorkspaceId>,
    ) => Effect.Effect<ReadonlySet<WorkspaceId>>;
  }
>()('agents/AgentList') {}

/**
 * The kinds of live event after which an agent's state, or the list itself, may differ.
 *
 * @server since Multica v0.1.8
 */
const reloadKinds = ['agent', 'daemon'];

/** Keeps an entry as the phone stores it: an unknown value as the string the server sent. */
const keep = (agent: Agent): Kept => {
  const text = (value: Agent['status'] | NonNullable<Agent['runtime_availability']>) =>
    typeof value === 'string' ? value : value.value;
  return {
    id: agent.id,
    name: agent.name,
    status: text(agent.status),
    ...(agent.runtime_availability === undefined
      ? {}
      : { availability: text(agent.runtime_availability) }),
    bound: agent.runtime_bound,
  };
};

/** The rows of a successful list, each agent once, and how many entries could not be read. */
export const toCopy = (entries: ReadonlyArray<Agent | UnreadableItem>, loadedAt: number): Copy => {
  const seen = new Set<string>();
  const agents: Array<Kept> = [];
  for (const entry of entries) {
    if (isUnreadable(entry) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    agents.push(keep(entry));
  }
  return { agents, unreadable: entries.filter(isUnreadable).length, loadedAt };
};

/**
 * The agents of the chosen workspace (prd-007, "Choose a workspace and read its agents" and "Refresh and recover";
 * adr-014 decisions 14 and 15). A workspace's copy shows at once, before anything is sent, and never another's. The
 * list loads when a workspace is chosen with a sign-in that can send requests, once a switch has settled, on a return
 * after the away limit, after a live event about agents or their machines or a new connection, and again after a failure
 * while live updates run. A live event never edits the list, since it carries the agent as the server stores it and not
 * as this person may see it. A reply for a workspace no longer shown changes nothing, not even its stored copy.
 */
export const layer = Layer.effect(
  AgentList,
  Effect.gen(function* () {
    const environments = yield* Environments;
    const choice = yield* WorkspaceChoice;
    const signals = yield* DeviceSignals;
    const live = yield* LiveEvents;
    const connection = yield* LiveConnection;
    const client = yield* Effect.context<ClientServices>();

    const view = yield* SubscriptionRef.make<AgentsView>({ status: 'none' });
    const { runningLoad, shareLoad, loadEnded, holdOn, releaseHolds } = yield* makeSharedLoads;
    // How many reloads were asked for, so a load knows whether one was asked while it ran.
    const asked = yield* Ref.make(0);
    // Holds one waiting ask at most, so a burst during a reload costs one more.
    const asks = yield* Queue.sliding<void>(1);

    const stored = ({ owner, workspace, generation }: Place) =>
      environments.records(
        { environment: owner.environment, account: { id: owner.account, workspace, generation } },
        Copy,
      );

    /** Changes what is shown, only while `of` is still the place shown, and says whether it was. */
    const update = (of: Place, change: (ready: Ready) => AgentsView) =>
      SubscriptionRef.modify(view, (shown): [boolean, AgentsView] =>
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
      stored(of)
        .get(copyKey)
        .pipe(Effect.orElseSucceed(() => Option.none<Copy>()));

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
          // A load follows when the sign-in can send requests, at once or after the settle delay, so the first frame
          // already shows it loading; unless an earlier visit's refusal still holds it, which then says why.
          refreshing: of.owner.signedIn && Option.isNone(hold),
          failure: Option.map(hold, ({ failure }) => failure),
          behind: false,
        });
      });

    const load = (of: Place) =>
      Effect.gen(function* () {
        const askedBefore = yield* Ref.get(asked);
        const result = yield* Effect.result(readAgents(of.workspace).pipe(Effect.provide(client)));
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
        const copy = toCopy(result.success, yield* Clock.currentTimeMillis);
        const behind = askedBefore < (yield* Ref.get(asked));
        const isShown = yield* update(of, (shown) => ({
          ...shown,
          copy: Option.some(copy),
          refreshing: false,
          failure: Option.none(),
          behind,
        }));
        if (!isShown) return;
        // The list shows even when it cannot be stored; the failure is logged.
        yield* stored(of)
          .set(copyKey, copy)
          .pipe(
            Effect.catch((failure) =>
              Effect.logError('agent list not stored', Cause.fail(failure)).pipe(
                Effect.annotateLogs('operation', 'agents.store'),
              ),
            ),
          );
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
          while (true) {
            yield* Queue.take(asks);
            const started = yield* Clock.currentTimeMillis;
            yield* reload(of);
            const spent = (yield* Clock.currentTimeMillis) - started;
            yield* Effect.sleep(
              Duration.millis(Duration.toMillis(loadPolicy.reloadSpacing) - spent),
            );
          }
        }),
      );

    // Follows the chosen workspace: another one shows its own copy at once, never the previous one's agents.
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
            }
            if (Option.isNone(next)) return;
            if (changed) yield* show(next.value);
            else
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

    // A return after the away limit loads the list again.
    yield* Effect.forkScoped(
      Stream.runForEach(returnsAfter(signals.appPhases, loadPolicy.awayLimit), () => startLoad),
    );

    const askForShown = Effect.flatMap(
      current,
      Option.match({ onNone: () => Effect.void, onSome: ask }),
    );
    yield* Effect.forkScoped(
      Stream.runForEach(Stream.merge(live.events(...reloadKinds), live.resumed), () => askForShown),
    );

    // Without live updates a new connection asks. With no copy the screen offers to try again instead.
    yield* Effect.forkScoped(
      retryWhile(
        Stream.zipLatestWith(
          SubscriptionRef.changes(view),
          connection.changes,
          (shown, state) =>
            shown.status === 'ready' &&
            shown.owner.signedIn &&
            Option.isSome(shown.copy) &&
            Option.exists(shown.failure, canTryAgain) &&
            Option.exists(state, ({ state }) => state === 'running'),
        ),
        askForShown,
      ),
    );

    return AgentList.of({
      view: SubscriptionRef.changes(view),
      refresh: joinLoad(startLoad),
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
    });
  }),
);
