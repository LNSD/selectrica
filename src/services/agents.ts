import {
  Cause,
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  Schema,
  Stream,
  SubscriptionRef,
} from 'effect';
import { type Agent, readAgents } from '../client/agents';
import type { Failure } from '../client/failure';
import type { ClientServices } from '../client/services';
import { DeviceSignals, returnsAfter } from '../client/signals';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { WorkspaceId } from '../client/workspaces';
import { Environments } from './environment/environments';
import { loadPolicy, loadsOnArrival } from './load-policy';
import { joinLoad, makeSharedLoads } from './shared-loads';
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
 * - `ready`: the workspace and whose it is, its dated copy if any, whether a refresh runs, and how the last one failed.
 */
export type AgentsView =
  | { readonly status: 'none' }
  | (Place & {
      readonly status: 'ready';
      readonly copy: Option.Option<Copy>;
      readonly refreshing: boolean;
      readonly failure: Option.Option<Failure>;
    });

type Ready = Extract<AgentsView, { status: 'ready' }>;

export class AgentList extends Context.Service<
  AgentList,
  {
    /** The agents now, then every change. */
    readonly view: Stream.Stream<AgentsView>;
    /**
     * Loads the list again, or joins the load already running for the workspace. The load goes on when the caller
     * leaves.
     */
    readonly refresh: Effect.Effect<void>;
  }
>()('agents/AgentList') {}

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
 * list loads when a workspace is chosen with a sign-in that can send requests, by hand, and on a return after the away
 * limit. A reply for a workspace no longer shown changes nothing, not even its stored copy.
 */
export const layer = Layer.effect(
  AgentList,
  Effect.gen(function* () {
    const environments = yield* Environments;
    const choice = yield* WorkspaceChoice;
    const signals = yield* DeviceSignals;
    const client = yield* Effect.context<ClientServices>();

    const view = yield* SubscriptionRef.make<AgentsView>({ status: 'none' });
    const shareLoad = yield* makeSharedLoads;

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

    /** Shows a place's copy from the phone, before anything is sent, unless its data was cleared meanwhile. */
    const show = (of: Place) =>
      Effect.gen(function* () {
        const copy = yield* stored(of)
          .get(copyKey)
          .pipe(Effect.orElseSucceed(() => Option.none<Copy>()));
        if (!samePlace(yield* placeOf(of.owner, of.workspace), Option.some(of))) return;
        yield* SubscriptionRef.set(view, {
          status: 'ready',
          ...of,
          copy,
          // A load follows at once when the sign-in can send requests, so the first frame shows it loading.
          refreshing: of.owner.signedIn,
          failure: Option.none(),
        });
      });

    const load = (of: Place) =>
      Effect.gen(function* () {
        yield* update(of, (shown) => ({ ...shown, refreshing: true }));
        const result = yield* Effect.result(readAgents(of.workspace).pipe(Effect.provide(client)));
        if (result._tag === 'Failure') {
          const failure = result.failure.failure;
          yield* update(of, (shown) => ({
            ...shown,
            refreshing: false,
            failure: Option.some(failure),
          }));
          return;
        }
        const copy = toCopy(result.success, yield* Clock.currentTimeMillis);
        const isShown = yield* update(of, (shown) => ({
          ...shown,
          copy: Option.some(copy),
          refreshing: false,
          failure: Option.none(),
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

    /** Starts a load for the place shown, or finds the one running for it; none when no request can be sent. */
    const startLoad = Effect.gen(function* () {
      const shown = yield* SubscriptionRef.get(view);
      if (shown.status !== 'ready' || !shown.owner.signedIn) return Option.none();
      const { owner, workspace, generation } = shown;
      const of = { owner, workspace, generation };
      return Option.some(yield* shareLoad(placeKey(of), load(of)));
    });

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
            // Hidden before the next place's copy is read, which may take a while.
            if (changed && Option.isSome(previous))
              yield* SubscriptionRef.set(view, { status: 'none' });
            if (Option.isNone(next)) return;
            if (changed) yield* show(next.value);
            else yield* update(next.value, (ready) => ({ ...ready, owner: next.value.owner }));
            const wasSignedIn = Option.exists(previous, ({ owner }) => owner.signedIn);
            if (loadsOnArrival({ changed, wasSignedIn, isSignedIn: next.value.owner.signedIn }))
              yield* startLoad;
          }),
        ),
      ),
    );

    // A return after the away limit loads the list again.
    yield* Effect.forkScoped(
      Stream.runForEach(returnsAfter(signals.appPhases, loadPolicy.awayLimit), () => startLoad),
    );

    return AgentList.of({
      view: SubscriptionRef.changes(view),
      refresh: joinLoad(startLoad),
    });
  }),
);
