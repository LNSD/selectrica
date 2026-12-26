import {
  Cause,
  Clock,
  Context,
  type DateTime,
  Effect,
  Fiber,
  Layer,
  Option,
  PubSub,
  Ref,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from 'effect';
import type { Failure } from '../client/failure';
import { LiveConnection } from '../client/live';
import { canTryAgain } from '../client/retry';
import type { ClientServices } from '../client/services';
import { DeviceSignals, networkReturns, returnsAfter } from '../client/signals';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { readWorkspaces, type Workspace, WorkspaceId } from '../client/workspaces';
import { type AccountOwner, Environments } from './environment/environments';
import { loadPolicy, loadsOnArrival, retryWhile } from './load-policy';
import { WorkspaceLogos } from './logos';
import { Session, type SessionView } from './session';
import { joinLoad, type LoadStart, makeSharedLoads } from './shared-loads';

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
 *   The snapshot is `behind` when no load has succeeded since the app opened it or since live updates were interrupted.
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
      readonly behind: boolean;
    };

type Ready = Extract<WorkspaceView, { status: 'ready' }>;

export class WorkspaceChoice extends Context.Service<
  WorkspaceChoice,
  {
    /** The workspaces now, then every change. */
    readonly view: Stream.Stream<WorkspaceView>;
    /**
     * Loads the list again, or joins the load already running. The load goes on when the caller leaves. The result is
     * the time until which nothing is sent, when a refusal for too many requests stated one.
     */
    readonly refresh: Effect.Effect<Option.Option<DateTime.Utc>>;
    /** Chooses a workspace of the shown list and remembers it on this phone, online or offline. */
    readonly choose: (id: WorkspaceId) => Effect.Effect<void>;
    /** One element each time the person chooses the workspace already chosen, which asks for live updates again. */
    readonly choseSame: Stream.Stream<void>;
    /** The person dismissed the notice of a lost workspace; it is named once. */
    readonly dismissLost: Effect.Effect<void>;
  }
>()('workspace/WorkspaceChoice') {}

/**
 * Whose workspaces are shown: an account on a server, and whether its sign-in can send requests. `generation` tells the
 * account from the same one before a sign-out, whose late work must not reach it.
 */
export interface Owner extends AccountOwner {
  readonly generation: number;
  readonly signedIn: boolean;
}

/** The account a session view shows, on the view's own server; none when it shows no account. */
const ownerOf = (session: SessionView): Option.Option<AccountOwner> => {
  if (session.status === 'none' || session.status === 'signing-out') return Option.none();
  const { environment } = session;
  const account = session.status === 'signed-in' ? Option.some(session.account) : session.account;
  return Option.map(account, ({ id }) => ({ environment, account: id }));
};

/** An owner's identity: its server, account and generation, whether or not its sign-in can send requests. */
export const ownerKey = ({ environment, account, generation }: Owner) =>
  `${environment}/${account}/${generation}`;

export const sameOwner = (a: Option.Option<Owner>, b: Option.Option<Owner>) =>
  Option.isSome(a) && Option.isSome(b)
    ? ownerKey(a.value) === ownerKey(b.value)
    : Option.isNone(a) && Option.isNone(b);

/** Whether `shown` holds the workspaces of `of`; late work may belong to an owner no longer shown. */
const showsOwner = (shown: WorkspaceView, of: Owner): shown is Ready =>
  shown.status === 'ready' && sameOwner(Option.some(shown.owner), Option.some(of));

const find = (workspaces: ReadonlyArray<Listed>, wanted: WorkspaceId) =>
  Option.fromNullishOr(workspaces.find(({ id }) => id === wanted));

/** The workspace that opens when none is chosen. */
const firstOf = (workspaces: ReadonlyArray<Listed>) => Option.fromNullishOr(workspaces[0]);

/** What a successful list changes: the workspaces kept, the choice and a workspace lost. */
export interface Decision {
  readonly workspaces: ReadonlyArray<Listed>;
  readonly unreadable: number;
  readonly chosen: Option.Option<Listed>;
  /** The lost workspace as the notice names it. */
  readonly lost: Option.Option<string>;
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
 * chosen workspace is then named as lost. An incomplete list keeps the choice, since it may be the entry that could not
 * be read. With nothing chosen, or the choice lost, the first readable workspace is chosen, in the server's order.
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
      chosen: still.pipe(
        Option.orElse(() => chosen),
        Option.orElse(() => firstOf(readable)),
      ),
      lost: Option.none(),
    };
  }
  const previous = Option.match(snapshot, {
    onNone: () => [],
    onSome: ({ copy }) => copy.workspaces,
  });
  return {
    workspaces: readable,
    unreadable,
    chosen: Option.orElse(still, () => firstOf(readable)),
    lost:
      Option.isSome(chosen) && Option.isNone(still)
        ? Option.some(lostName(chosen.value, previous))
        : Option.none(),
  };
};

/**
 * The workspaces of the signed-in account and the one chosen (prd-007, "Choose a workspace and read its agents" and
 * "Refresh and recover"; adr-014 decisions 10, 13 and 14). Each account's copy and choice are stored under its server
 * and account, so another account never sees them, and a reply for an account or server no longer shown is dropped.
 * The view is the one place that says whose they are and what is chosen: every change is one step from what it shows
 * then, and the phone's copy follows it.
 * Only a complete list removes a choice; the first workspace left is then chosen at once.
 * The list loads on a start, on a return after the away limit, when live updates resume, once the phone has a network
 * again, and again after a failure while live updates run. It does not follow live events: whether those of another
 * workspace arrive is not known.
 */
export const layer = Layer.effect(
  WorkspaceChoice,
  Effect.gen(function* () {
    const environments = yield* Environments;
    const session = yield* Session;
    const signals = yield* DeviceSignals;
    const logos = yield* WorkspaceLogos;
    const live = yield* LiveConnection;
    const client = yield* Effect.context<ClientServices>();
    const scope = yield* Effect.scope;

    const view = yield* SubscriptionRef.make<WorkspaceView>({ status: 'none' });
    const { runningLoad, shareLoad, loadEnded, holdOn, releaseHolds } = yield* makeSharedLoads;
    const choseSame = yield* PubSub.unbounded<void>();
    // How many times live updates were interrupted, so a load knows whether they were while it ran.
    const gaps = yield* Ref.make(0);
    // One save at a time, each of what is shown when its turn comes, so an older save never lands over a newer choice.
    const saving = yield* Semaphore.make(1);

    const stored = ({ environment, account, generation }: Owner) => {
      const stamp = { environment, account: { id: account, generation } };
      return {
        copy: environments.records(stamp, Copy),
        choice: environments.records(stamp, Choice),
      };
    };

    /** Changes what is shown, only while `of` is still the owner shown (adr-014 decision 14). */
    const update = (of: Owner, change: (ready: Ready) => WorkspaceView) =>
      SubscriptionRef.update(view, (shown) => (showsOwner(shown, of) ? change(shown) : shown));

    /** Shows an owner's copy and choice from the phone, before anything is sent, unless it signed out meanwhile. */
    const show = (of: Owner) =>
      Effect.gen(function* () {
        const records = stored(of);
        const copy = yield* records.copy
          .get(copyKey)
          .pipe(Effect.orElseSucceed(() => Option.none<Copy>()));
        const choice = yield* records.choice
          .get(choiceKey)
          .pipe(Effect.orElseSucceed(() => Option.none<typeof Choice.Type>()));
        if (!Option.contains(yield* environments.generation(of), of.generation)) return;
        const hold = of.signedIn ? yield* holdOn(ownerKey(of)) : Option.none();
        yield* SubscriptionRef.set(view, {
          status: 'ready',
          owner: of,
          // A list kept with no choice in it opens on its first workspace, as a loaded one does.
          snapshot: Option.map(copy, (copy) => ({
            copy,
            chosen: Option.orElse(
              Option.flatMap(choice, ({ id }) => find(copy.workspaces, id)),
              () => firstOf(copy.workspaces),
            ),
          })),
          lost: Option.none(),
          // A load follows at once when the sign-in can send requests, so the first frame shows it loading;
          // unless an earlier refusal still holds it, which then says why.
          refreshing: of.signedIn && Option.isNone(hold),
          failure: Option.map(hold, ({ failure }) => failure),
          behind: true,
        });
      });

    const saveChoice = ({ owner, snapshot }: Ready) =>
      Option.match(
        Option.flatMap(snapshot, ({ chosen }) => chosen),
        {
          onNone: () => stored(owner).choice.remove(choiceKey),
          onSome: ({ id }) => stored(owner).choice.set(choiceKey, { id }),
        },
      );

    /** Saves what is shown of `of` when its turn comes; nothing once another owner is shown. */
    const save = <E>(of: Owner, write: (ready: Ready) => Effect.Effect<void, E>) =>
      saving.withPermits(1)(
        Effect.flatMap(SubscriptionRef.get(view), (shown) =>
          showsOwner(shown, of) ? write(shown) : Effect.void,
        ),
      );

    /**
     * The workspaces of the stored list that a complete `copy` no longer has, whose data is to be removed. The new list
     * is stored only after that, so a removal that fails is found again by the next refresh, after a restart too.
     */
    const noLongerListed = (of: Owner, copy: Copy) =>
      Effect.gen(function* () {
        if (copy.unreadable > 0) return [];
        const before = yield* stored(of).copy.get(copyKey);
        if (Option.isNone(before)) return [];
        return before.value.workspaces
          .map(({ id }) => id)
          .filter((id) => Option.isNone(find(copy.workspaces, id)));
      });

    /**
     * Applies a successful list for `of`: the rules of `decide` on the choice shown now, not the one shown when the
     * list was asked for, then showing the result and saving it.
     */
    const apply = (
      of: Owner,
      entries: ReadonlyArray<Workspace | UnreadableItem>,
      gapsBefore: number,
    ) =>
      Effect.gen(function* () {
        const loadedAt = yield* Clock.currentTimeMillis;
        const behind = gapsBefore < (yield* Ref.get(gaps));
        yield* update(of, (shown) => {
          const { workspaces, unreadable, chosen, lost } = decide(shown.snapshot, entries);
          return {
            ...shown,
            snapshot: Option.some({ copy: { workspaces, unreadable, loadedAt }, chosen }),
            lost: Option.orElse(lost, () => shown.lost),
            refreshing: false,
            failure: Option.none(),
            behind,
          };
        });
        yield* save(of, (ready) =>
          Effect.gen(function* () {
            if (Option.isNone(ready.snapshot)) return;
            const { copy } = ready.snapshot.value;
            for (const workspace of yield* noLongerListed(of, copy))
              yield* environments.clearWorkspace({
                environment: of.environment,
                account: of.account,
                workspace,
              });
            yield* saveChoice(ready);
            yield* stored(of).copy.set(copyKey, copy);
          }),
        );
      });

    const load = (of: Owner) =>
      Effect.gen(function* () {
        const gapsBefore = yield* Ref.get(gaps);
        const result = yield* Effect.result(readWorkspaces.pipe(Effect.provide(client)));
        if (result._tag === 'Failure') {
          const failure = result.failure.failure;
          yield* loadEnded(ownerKey(of), Option.some(failure));
          return yield* update(of, (shown) => ({
            ...shown,
            refreshing: false,
            failure: Option.some(failure),
          }));
        }
        yield* loadEnded(ownerKey(of), Option.none());
        // The list shows even when it cannot be stored: only a restart then opens on the copy before it. The failure
        // is logged, so it leaves evidence.
        yield* apply(of, result.success, gapsBefore).pipe(
          Effect.catch((failure) =>
            Effect.logError('workspace list not stored', Cause.fail(failure)).pipe(
              Effect.annotateLogs('operation', 'workspaces.store'),
            ),
          ),
        );
        yield* logos.listed(of, result.success);
      }).pipe(
        Effect.ensuring(
          update(of, (shown) => (shown.refreshing ? { ...shown, refreshing: false } : shown)),
        ),
      );

    /**
     * Starts a load for the owner shown, or finds the one running for it, unless a stated time holds it. Unlike the
     * agents, it starts one signed out too, held or not: the client sends nothing and fails as signed out, which is how
     * the switcher offers to sign in again.
     */
    const startLoad: Effect.Effect<LoadStart> = Effect.gen(function* () {
      const shown = yield* SubscriptionRef.get(view);
      if (shown.status !== 'ready') return { status: 'none' };
      const { owner } = shown;
      const hold = owner.signedIn ? yield* holdOn(ownerKey(owner)) : Option.none();
      if (Option.isSome(hold)) return { status: 'held', until: hold.value.until };
      // Shown before the load is found: it may be a reload that runs with nothing on screen saying so.
      yield* update(owner, (shown) => ({ ...shown, refreshing: true }));
      return { status: 'running', load: yield* shareLoad(ownerKey(owner), load(owner)) };
    });

    // Follows the session: a new account or server shows its own copy at once, never the previous one's
    // (adr-014 decision 13), and a sign-in that can send requests loads the list.
    yield* Effect.forkScoped(
      session.view.pipe(
        Stream.runForEach((session) =>
          Effect.gen(function* () {
            const owner = ownerOf(session);
            const shown = yield* SubscriptionRef.get(view);
            const previous = shown.status === 'ready' ? Option.some(shown.owner) : Option.none();
            const next: Option.Option<Owner> = Option.isSome(owner)
              ? Option.map(yield* environments.generation(owner.value), (generation) => ({
                  ...owner.value,
                  generation,
                  signedIn: session.status === 'signed-in',
                }))
              : Option.none();
            const changed = !sameOwner(previous, next);
            // Hidden before the next owner's copy is read, which may take a while.
            if (changed && Option.isSome(previous)) {
              yield* SubscriptionRef.set(view, { status: 'none' });
              yield* logos.show(Option.none());
            }
            if (Option.isNone(next)) return;
            if (changed) {
              yield* show(next.value);
              // After the names, which never wait for a logo, and before a load can list new ones.
              yield* logos.show(next);
            } else yield* update(next.value, (ready) => ({ ...ready, owner: next.value }));
            const wasSignedIn = Option.exists(previous, ({ signedIn }) => signedIn);
            if (!changed && !wasSignedIn && next.value.signedIn) yield* releaseHolds;
            if (loadsOnArrival({ changed, wasSignedIn, isSignedIn: next.value.signedIn }))
              yield* startLoad;
          }),
        ),
      ),
    );

    // A return after the away limit loads the list again.
    yield* Effect.forkScoped(
      Stream.runForEach(returnsAfter(signals.appPhases, loadPolicy.awayLimit), () => startLoad),
    );

    /** Counts a gap in live updates: a workspace renamed, added or lost meanwhile is not in the list shown. */
    const missed = Effect.andThen(
      Ref.update(gaps, (n) => n + 1),
      SubscriptionRef.update(view, (shown) =>
        shown.status === 'ready' && !shown.behind ? { ...shown, behind: true } : shown,
      ),
    );
    yield* Effect.forkScoped(
      live.changes.pipe(
        Stream.map(Option.exists(({ state }) => state === 'paused')),
        // Each redial that fails tells "paused" again, which is still the same gap.
        Stream.changes,
        Stream.runForEach((paused) => (paused ? missed : Effect.void)),
      ),
    );
    /** Loads the list with nothing on screen saying so (adr-016 decision 13), unless a stated time holds it. */
    const reload = Effect.gen(function* () {
      const shown = yield* SubscriptionRef.get(view);
      if (shown.status !== 'ready' || !shown.owner.signedIn) return;
      const { owner } = shown;
      // A load already running may be too old to have what a gap hid.
      const older = yield* runningLoad(ownerKey(owner));
      if (Option.isSome(older)) yield* Fiber.await(older.value);
      // Unlike the agents' reload it does not wait the time out: the list is still behind or failed, so the retry below
      // asks again after it.
      if (Option.isSome(yield* holdOn(ownerKey(owner)))) return;
      yield* Fiber.await(yield* shareLoad(ownerKey(owner), load(owner)));
    });
    yield* Effect.forkScoped(
      live.resumed.pipe(
        // Live updates may be stopped, or none run with no workspace open, so a network that is back loads it too. That
        // also tells whether the server can be reached over it.
        Stream.merge(networkReturns(signals.networkChanges)),
        // At most one waits, so a connection that keeps dropping costs one more load, not one for each drop.
        Stream.buffer({ capacity: 1, strategy: 'sliding' }),
        // Counted here too: a drop shorter than the pause delay never shows as paused.
        Stream.runForEach(() => Effect.andThen(missed, reload)),
      ),
    );
    // Without live updates a resume loads it. With no list yet the screen offers to try again instead. Unlike the agents,
    // which load on every switch, a list only behind is asked for too: after a switch to another workspace during an
    // outage the connection is a new one, so no resume follows.
    yield* Effect.forkScoped(
      retryWhile(
        Stream.zipLatestWith(
          SubscriptionRef.changes(view),
          live.changes,
          (shown, state) =>
            shown.status === 'ready' &&
            shown.owner.signedIn &&
            Option.isSome(shown.snapshot) &&
            Option.match(shown.failure, { onNone: () => shown.behind, onSome: canTryAgain }) &&
            Option.exists(state, ({ state }) => state === 'running'),
        ),
        reload,
      ),
    );

    return WorkspaceChoice.of({
      view: SubscriptionRef.changes(view),
      refresh: joinLoad(startLoad),
      choose: (id) =>
        Effect.gen(function* () {
          const chose = yield* SubscriptionRef.modify(
            view,
            (shown): [Option.Option<{ of: Owner; same: boolean }>, WorkspaceView] => {
              if (shown.status !== 'ready' || Option.isNone(shown.snapshot))
                return [Option.none(), shown];
              const { copy, chosen: before } = shown.snapshot.value;
              const chosen = find(copy.workspaces, id);
              if (Option.isNone(chosen)) return [Option.none(), shown];
              const same = Option.exists(before, (chosen) => chosen.id === id);
              return [
                Option.some({ of: shown.owner, same }),
                { ...shown, snapshot: Option.some({ copy, chosen }) },
              ];
            },
          );
          if (Option.isNone(chose)) return;
          const { of, same } = chose.value;
          if (same) yield* PubSub.publish(choseSame, undefined);
          // The choice shows at once and is saved in the service's scope, since the switcher closes on the same tap. If
          // saving fails, only a restart forgets it and opens on the stored one.
          const saved = yield* Effect.forkIn(Effect.ignore(save(of, saveChoice)), scope);
          yield* Effect.interruptible(Fiber.await(saved));
        }).pipe(Effect.uninterruptible),
      choseSame: Stream.fromPubSub(choseSame),
      dismissLost: SubscriptionRef.update(view, (shown) =>
        shown.status === 'ready' ? { ...shown, lost: Option.none() } : shown,
      ),
    });
  }),
);
