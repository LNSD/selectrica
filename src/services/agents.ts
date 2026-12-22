import {
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  Ref,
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
import { awayLimit, type Owner, WorkspaceChoice } from './workspace';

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

/** Whose agents are shown: an account on a server, and the workspace chosen there. */
interface Place {
  readonly owner: Owner;
  readonly workspace: WorkspaceId;
}

/** A place's identity: its server, account and workspace. */
const placeKey = ({ owner, workspace }: Place) =>
  `${owner.environment}/${owner.account}/${workspace}`;

const samePlace = (a: Option.Option<Place>, b: Option.Option<Place>) =>
  Option.isSome(a) && Option.isSome(b)
    ? placeKey(a.value) === placeKey(b.value)
    : Option.isNone(a) && Option.isNone(b);

/**
 * What the screen shows of the chosen workspace's agents:
 * - `none`: no workspace is chosen;
 * - `ready`: the workspace, its dated copy if any, whether a refresh runs, and how the last one failed.
 */
export type AgentsView =
  | { readonly status: 'none' }
  | {
      readonly status: 'ready';
      readonly workspace: WorkspaceId;
      readonly copy: Option.Option<Copy>;
      readonly refreshing: boolean;
      readonly failure: Option.Option<Failure>;
    };

export class AgentList extends Context.Service<
  AgentList,
  {
    /** The agents now, then every change. */
    readonly view: Stream.Stream<AgentsView>;
    /** Loads the list again; while one load runs for the workspace, asking again starts no other. */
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
    const scope = yield* Effect.scope;

    const view = yield* SubscriptionRef.make<AgentsView>({ status: 'none' });
    const place = yield* Ref.make(Option.none<Place>());
    // The places whose load is running, so asking again while it runs starts no second one.
    const loading = yield* Ref.make<ReadonlySet<string>>(new Set());

    const stored = ({ owner, workspace }: Place) =>
      environments.records(
        { environment: owner.environment, account: { id: owner.account, workspace } },
        Copy,
      );

    const isCurrent = (of: Place) =>
      Effect.map(Ref.get(place), (current) => samePlace(current, Option.some(of)));

    /** Changes what is shown, only while `of` is still the place shown. */
    const update = (
      of: Place,
      change: (ready: Extract<AgentsView, { status: 'ready' }>) => AgentsView,
    ) =>
      Effect.gen(function* () {
        if (!(yield* isCurrent(of))) return;
        yield* SubscriptionRef.update(view, (shown) =>
          shown.status === 'ready' ? change(shown) : shown,
        );
      });

    const show = (of: Place) =>
      Effect.gen(function* () {
        const copy = yield* stored(of)
          .get(copyKey)
          .pipe(Effect.orElseSucceed(() => Option.none<Copy>()));
        yield* SubscriptionRef.set(view, {
          status: 'ready',
          workspace: of.workspace,
          copy,
          // A load follows at once when the sign-in can send requests, so the first frame shows it loading.
          refreshing: of.owner.signedIn,
          failure: Option.none(),
        });
      });

    const refresh = Effect.gen(function* () {
      const of = yield* Ref.get(place);
      if (Option.isNone(of) || !of.value.owner.signedIn) return;
      const key = placeKey(of.value);
      const first = yield* Ref.modify(loading, (running): [boolean, ReadonlySet<string>] =>
        running.has(key) ? [false, running] : [true, new Set([...running, key])],
      );
      if (!first) return;
      yield* Effect.gen(function* () {
        yield* update(of.value, (shown) => ({ ...shown, refreshing: true }));
        const result = yield* Effect.result(
          readAgents(of.value.workspace).pipe(Effect.provide(client)),
        );
        if (result._tag === 'Failure') {
          const failure = result.failure.failure;
          return yield* update(of.value, (shown) => ({
            ...shown,
            refreshing: false,
            failure: Option.some(failure),
          }));
        }
        if (!(yield* isCurrent(of.value))) return;
        const copy = toCopy(result.success, yield* Clock.currentTimeMillis);
        yield* update(of.value, (shown) => ({
          ...shown,
          copy: Option.some(copy),
          refreshing: false,
          failure: Option.none(),
        }));
        // The list shows even when it cannot be stored; the failure is logged with whose list it was.
        yield* stored(of.value)
          .set(copyKey, copy)
          .pipe(
            Effect.catch((cause) =>
              Effect.logError('agent list not stored', {
                environment: of.value.owner.environment,
                account: of.value.owner.account,
                workspace: of.value.workspace,
                cause,
              }),
            ),
          );
      }).pipe(
        Effect.ensuring(
          Effect.andThen(
            Ref.update(
              loading,
              (running) => new Set([...running].filter((other) => other !== key)),
            ),
            update(of.value, (shown) =>
              shown.refreshing ? { ...shown, refreshing: false } : shown,
            ),
          ),
        ),
      );
    });

    const refreshInBackground = Effect.asVoid(Effect.forkIn(refresh, scope));

    // Follows the chosen workspace: another one shows its own copy at once, never the previous one's agents.
    yield* Effect.forkScoped(
      choice.view.pipe(
        Stream.runForEach((workspaces) =>
          Effect.gen(function* () {
            const next: Option.Option<Place> =
              workspaces.status === 'ready'
                ? Option.map(
                    Option.flatMap(workspaces.snapshot, ({ chosen }) => chosen),
                    ({ id }) => ({ owner: workspaces.owner, workspace: id }),
                  )
                : Option.none();
            const previous = yield* Ref.getAndSet(place, next);
            if (Option.isNone(next)) {
              if (Option.isSome(previous)) yield* SubscriptionRef.set(view, { status: 'none' });
              return;
            }
            const changed = !samePlace(previous, next);
            if (changed) yield* show(next.value);
            const signedInNow =
              next.value.owner.signedIn &&
              (changed || !Option.exists(previous, ({ owner }) => owner.signedIn));
            if (signedInNow) yield* refreshInBackground;
          }),
        ),
      ),
    );

    // A return after the away limit loads the list again.
    yield* Effect.forkScoped(
      Stream.runForEach(returnsAfter(signals.appPhases, awayLimit), () => refreshInBackground),
    );

    return AgentList.of({ view: SubscriptionRef.changes(view), refresh });
  }),
);
