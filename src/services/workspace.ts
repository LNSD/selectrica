import {
  Clock,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Ref,
  Schema,
  Stream,
  SubscriptionRef,
} from 'effect';
import type { AccountId } from '../client/account';
import type { Failure } from '../client/failure';
import type { ClientServices } from '../client/services';
import { DeviceSignals, returnsAfter } from '../client/signals';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { readWorkspaces, type Workspace, WorkspaceId } from '../client/workspaces';
import { type AccountOwner, Environments } from './environment/environments';
import { Session } from './session';

/** A workspace as the phone keeps it: its server-issued ID, and the name and slug that tell it apart. */
const Listed = Schema.Struct({ id: WorkspaceId, name: Schema.String, slug: Schema.String });
export type Listed = typeof Listed.Type;

/**
 * The last successful workspace list of an account and when it loaded (adr-014 decision 10). `unreadable` counts
 * the entries the app could not read: a list with any is not complete, so it never establishes a loss of access,
 * and the chosen workspace is kept in it even when it is not among the readable entries.
 */
const Copy = Schema.Struct({
  workspaces: Schema.Array(Listed),
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
export type Copy = typeof Copy.Type;

/** The workspace chosen on this phone, by ID, since names can change or coincide (adr-014 decision 10). */
const Choice = Schema.Struct({ id: WorkspaceId });

const copyKey = 'workspaces';
const choiceKey = 'workspace/chosen';

/** How long the app is away before a return refreshes the list, as the agents screen will (prd-007). */
export const awayLimit = Duration.minutes(5);

/**
 * An account's dated copy and the workspace chosen from it, published together: a choice exists only beside the copy
 * that names it. That the choice is one of the copy's workspaces is not in the type; `find` and `decide` ensure it.
 */
export interface Snapshot {
  readonly copy: Copy;
  readonly chosen: Option.Option<Listed>;
}

/**
 * What the screens show of the workspaces of the account on the active server:
 * - `none`: no account, so nothing to choose from;
 * - `ready`: its snapshot, if a list was ever loaded, a workspace whose access was lost and not yet dismissed,
 *   whether a refresh runs, and how the last one failed. A refresh running or failed leaves the snapshot readable.
 */
export type WorkspaceView =
  | { readonly status: 'none' }
  | {
      readonly status: 'ready';
      /** Whose workspaces these are. */
      readonly owner: Owner;
      readonly snapshot: Option.Option<Snapshot>;
      readonly lost: Option.Option<string>;
      readonly refreshing: boolean;
      readonly failure: Option.Option<Failure>;
    };

export class WorkspaceChoice extends Context.Service<
  WorkspaceChoice,
  {
    /** The workspaces now, then every change. */
    readonly view: Stream.Stream<WorkspaceView>;
    /** Loads the list again; while one load runs, asking again starts no other. */
    readonly refresh: Effect.Effect<void>;
    /** Chooses a workspace of the shown list and remembers it on this phone, online or offline. */
    readonly choose: (id: WorkspaceId) => Effect.Effect<void>;
    /** The person dismissed the notice of a lost workspace; it is named once. */
    readonly dismissLost: Effect.Effect<void>;
  }
>()('workspace/WorkspaceChoice') {}

/** Whose workspaces are shown: an account on a server, and whether its sign-in can send requests. */
export interface Owner extends AccountOwner {
  readonly signedIn: boolean;
}

const sameOwner = (a: Option.Option<Owner>, b: Option.Option<Owner>) =>
  Option.isSome(a) && Option.isSome(b)
    ? a.value.environment === b.value.environment && a.value.account === b.value.account
    : Option.isNone(a) && Option.isNone(b);

/** Whether `shown` holds the workspaces of `of`; right after a switch it still holds the previous owner's. */
const showsOwner = (
  shown: WorkspaceView,
  of: Owner,
): shown is Extract<WorkspaceView, { status: 'ready' }> =>
  shown.status === 'ready' && sameOwner(Option.some(shown.owner), Option.some(of));

const find = (workspaces: ReadonlyArray<Listed>, wanted: WorkspaceId) =>
  Option.fromNullishOr(workspaces.find(({ id }) => id === wanted));

/** What a successful list changes: the workspaces kept, the choice, a workspace lost, and the copies to remove. */
export interface Decision {
  readonly workspaces: ReadonlyArray<Listed>;
  readonly unreadable: number;
  readonly chosen: Option.Option<Listed>;
  /** The lost workspace as the notice names it. */
  readonly lost: Option.Option<string>;
  readonly cleared: ReadonlyArray<WorkspaceId>;
}

/** The IDs of the workspaces whose name another listed one shares, which their slug then tells apart. */
export const sharedNames = (workspaces: ReadonlyArray<Listed>) => {
  const key = (name: string) => name.trim().toLocaleLowerCase();
  const counts = new Map<string, number>();
  for (const { name } of workspaces) counts.set(key(name), (counts.get(key(name)) ?? 0) + 1);
  return new Set(
    workspaces.filter(({ name }) => (counts.get(key(name)) ?? 0) > 1).map(({ id }) => id),
  );
};

/** A lost workspace's name, with its slug when another workspace of the previous list shared the name. */
const lostName = ({ id, name, slug }: Listed, previous: ReadonlyArray<Listed>) =>
  sharedNames(previous).has(id) ? `${name}, ${slug}` : name;

/**
 * The rules a successful list applies (prd-007, "Refresh and recover"). Only a complete list establishes a loss: the
 * chosen workspace is then named as lost, copies of every workspace no longer listed are removed, and a single
 * workspace left is chosen. An incomplete list keeps the choice, since it may be the entry that could not be read.
 */
export const decide = (
  snapshot: Option.Option<Snapshot>,
  entries: ReadonlyArray<Workspace | UnreadableItem>,
): Decision => {
  const readable = entries.flatMap((entry) =>
    isUnreadable(entry) ? [] : [{ id: entry.id, name: entry.name, slug: entry.slug }],
  );
  const unreadable = entries.length - readable.length;
  const chosen = Option.flatMap(snapshot, ({ chosen }) => chosen);
  const still = Option.flatMap(chosen, ({ id }) => find(readable, id));
  if (unreadable > 0) {
    const kept =
      Option.isNone(still) && Option.isSome(chosen) ? [...readable, chosen.value] : readable;
    return {
      workspaces: kept,
      unreadable,
      chosen: Option.orElse(still, () => chosen),
      lost: Option.none(),
      cleared: [],
    };
  }
  const previous = Option.match(snapshot, {
    onNone: () => [],
    onSome: ({ copy }) => copy.workspaces,
  });
  const [only] = readable;
  return {
    workspaces: readable,
    unreadable,
    chosen: Option.isSome(still)
      ? still
      : readable.length === 1 && only !== undefined
        ? Option.some(only)
        : Option.none(),
    lost:
      Option.isSome(chosen) && Option.isNone(still)
        ? Option.some(lostName(chosen.value, previous))
        : Option.none(),
    cleared: previous.filter(({ id }) => Option.isNone(find(readable, id))).map(({ id }) => id),
  };
};

/**
 * The workspaces of the signed-in account and the one chosen (prd-007, "Choose a workspace and read its agents" and
 * "Refresh and recover"; adr-014 decisions 10, 13 and 14). Each account's copy and choice are stored under its server
 * and account, so another account never sees them, and a reply for an account or server no longer shown is dropped.
 * Only a complete list removes a choice; then one workspace left is chosen at once.
 */
export const layer = Layer.effect(
  WorkspaceChoice,
  Effect.gen(function* () {
    const environments = yield* Environments;
    const session = yield* Session;
    const signals = yield* DeviceSignals;
    const client = yield* Effect.context<ClientServices>();
    const scope = yield* Effect.scope;

    const view = yield* SubscriptionRef.make<WorkspaceView>({ status: 'none' });
    const owner = yield* Ref.make(Option.none<Owner>());
    // The owner whose load is running, so asking again while it runs starts no second one.
    const loading = yield* Ref.make(Option.none<Owner>());

    const stored = ({ environment, account }: Owner) => ({
      copy: environments.records({ environment, account: { id: account } }, Copy),
      choice: environments.records({ environment, account: { id: account } }, Choice),
    });

    /** Changes what is shown, only while `of` is still the owner shown (adr-014 decision 14). */
    const update = (
      of: Owner,
      change: (ready: Extract<WorkspaceView, { status: 'ready' }>) => WorkspaceView,
    ) =>
      Effect.gen(function* () {
        if (!sameOwner(yield* Ref.get(owner), Option.some(of))) return;
        yield* SubscriptionRef.update(view, (shown) =>
          showsOwner(shown, of) ? change(shown) : shown,
        );
      });

    /** Shows an owner's copy and choice from the phone, before anything is sent. */
    const show = (of: Owner) =>
      Effect.gen(function* () {
        const records = stored(of);
        const copy = yield* records.copy
          .get(copyKey)
          .pipe(Effect.orElseSucceed(() => Option.none<Copy>()));
        const choice = yield* records.choice
          .get(choiceKey)
          .pipe(Effect.orElseSucceed(() => Option.none<typeof Choice.Type>()));
        yield* SubscriptionRef.set(view, {
          status: 'ready',
          owner: of,
          snapshot: Option.map(copy, (copy) => ({
            copy,
            chosen: Option.flatMap(choice, ({ id }) => find(copy.workspaces, id)),
          })),
          lost: Option.none(),
          refreshing: false,
          failure: Option.none(),
        });
      });

    /** Applies a successful list for `of`: the rules of `decide`, then storing and showing their result. */
    const apply = (of: Owner, entries: ReadonlyArray<Workspace | UnreadableItem>) =>
      Effect.gen(function* () {
        const shown = yield* SubscriptionRef.get(view);
        if (!showsOwner(shown, of) || !sameOwner(yield* Ref.get(owner), Option.some(of))) return;
        const records = stored(of);
        const next = decide(shown.snapshot, entries);
        for (const workspace of next.cleared)
          yield* environments.clearWorkspace({
            environment: of.environment,
            account: of.account,
            workspace,
          });
        yield* Option.match(next.chosen, {
          onNone: () => records.choice.remove(choiceKey),
          onSome: ({ id }) => records.choice.set(choiceKey, { id }),
        });
        const copy: Copy = {
          workspaces: next.workspaces,
          unreadable: next.unreadable,
          loadedAt: yield* Clock.currentTimeMillis,
        };
        yield* records.copy.set(copyKey, copy);
        yield* update(of, (ready) => ({
          status: 'ready',
          owner: ready.owner,
          snapshot: Option.some({ copy, chosen: next.chosen }),
          lost: Option.orElse(next.lost, () => shown.lost),
          refreshing: false,
          failure: Option.none(),
        }));
      });

    const refresh = Effect.gen(function* () {
      const of = yield* Ref.get(owner);
      if (Option.isNone(of)) return;
      const first = yield* Ref.modify(loading, (running) =>
        sameOwner(running, of) ? [false, running] : [true, of],
      );
      if (!first) return;
      yield* Effect.gen(function* () {
        yield* update(of.value, (shown) => ({ ...shown, refreshing: true }));
        const result = yield* Effect.result(readWorkspaces.pipe(Effect.provide(client)));
        if (result._tag === 'Failure') {
          const failure = result.failure.failure;
          return yield* update(of.value, (shown) => ({
            ...shown,
            refreshing: false,
            failure: Option.some(failure),
          }));
        }
        // The list loaded but could not be stored: the dated copy stays as it was, and the failure is logged with
        // whose list it was, so it leaves evidence.
        yield* apply(of.value, result.success).pipe(
          Effect.catch((cause) =>
            Effect.logError('workspace list not stored', {
              environment: of.value.environment,
              account: of.value.account,
              cause,
            }),
          ),
        );
      }).pipe(
        Effect.ensuring(
          Effect.andThen(
            Ref.update(loading, (running) => (sameOwner(running, of) ? Option.none() : running)),
            update(of.value, (shown) =>
              shown.refreshing ? { ...shown, refreshing: false } : shown,
            ),
          ),
        ),
      );
    });

    const refreshInBackground = Effect.asVoid(Effect.forkIn(refresh, scope));

    // Follows the session: a new account or server shows its own copy at once, never the previous one's
    // (adr-014 decision 13), and a sign-in that can send requests loads the list.
    yield* Effect.forkScoped(
      session.view.pipe(
        Stream.runForEach((session) =>
          Effect.gen(function* () {
            const active = yield* environments.active;
            const account =
              session.status === 'signed-in'
                ? Option.some(session.account.id)
                : session.status === 'signed-out'
                  ? Option.map(session.account, ({ id }) => id)
                  : Option.none<AccountId>();
            const next: Option.Option<Owner> =
              Option.isSome(active) && Option.isSome(account)
                ? Option.some({
                    environment: active.value.key,
                    account: account.value,
                    signedIn: session.status === 'signed-in',
                  })
                : Option.none();
            const previous = yield* Ref.getAndSet(owner, next);
            if (Option.isNone(next)) {
              if (Option.isSome(previous)) yield* SubscriptionRef.set(view, { status: 'none' });
              return;
            }
            const changed = !sameOwner(previous, next);
            if (changed) yield* show(next.value);
            else
              yield* SubscriptionRef.update(view, (shown) =>
                shown.status === 'ready' ? { ...shown, owner: next.value } : shown,
              );
            const signedInNow =
              next.value.signedIn &&
              (changed || !Option.exists(previous, ({ signedIn }) => signedIn));
            if (signedInNow) yield* refreshInBackground;
          }),
        ),
      ),
    );

    // A return after the away limit loads the list again.
    yield* Effect.forkScoped(
      Stream.runForEach(returnsAfter(signals.appPhases, awayLimit), () => refreshInBackground),
    );

    return WorkspaceChoice.of({
      view: SubscriptionRef.changes(view),
      refresh,
      choose: (id) =>
        Effect.gen(function* () {
          const of = yield* Ref.get(owner);
          const shown = yield* SubscriptionRef.get(view);
          if (Option.isNone(of) || !showsOwner(shown, of.value)) return;
          const listed = Option.flatMap(shown.snapshot, ({ copy }) => find(copy.workspaces, id));
          if (Option.isNone(listed)) return;
          // Looked up again in the copy it is published with, which a load may have replaced.
          yield* update(of.value, (ready) => ({
            ...ready,
            snapshot: Option.map(ready.snapshot, ({ copy, chosen }) => ({
              copy,
              chosen: Option.orElse(find(copy.workspaces, id), () => chosen),
            })),
          }));
          // The choice shows at once. If storing it fails, only a restart forgets it and opens on the stored one.
          yield* stored(of.value).choice.set(choiceKey, { id }).pipe(Effect.ignore);
        }),
      dismissLost: Effect.gen(function* () {
        const of = yield* Ref.get(owner);
        if (Option.isSome(of))
          yield* update(of.value, (ready) => ({ ...ready, lost: Option.none() }));
      }),
    });
  }),
);
