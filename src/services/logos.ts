import {
  Cause,
  Context,
  Effect,
  FiberSet,
  Layer,
  Option,
  Ref,
  Semaphore,
  Stream,
  SubscriptionRef,
} from 'effect';
import { type LogoFailure, timed } from '../client/activity';
import { type LogoClient, type LogoFailed, logoLoad } from '../client/logo';
import { parameters } from '../client/parameters';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { Workspace, WorkspaceId } from '../client/workspaces';
import { type AccountOwner, Environments, type Logos } from './environment/environments';
import type { HeldLogo } from './environment/logo-files';

/** Whose logos these are: an account on a server, in one life of its data. */
export interface LogoOwner extends AccountOwner {
  readonly generation: number;
}

/**
 * The logos of the shown account's workspaces (adr-019). `WorkspaceChoice` says whose they are and gives each list it
 * loads; a screen reads only what the phone holds.
 */
export class WorkspaceLogos extends Context.Service<
  WorkspaceLogos,
  {
    /** The image file of each workspace whose logo the phone holds, now and after every change. */
    readonly view: Stream.Stream<ReadonlyMap<WorkspaceId, string>>;
    /** Shows the logos held for another owner, or for none, and stops the loads of the previous one. */
    readonly show: (owner: Option.Option<LogoOwner>) => Effect.Effect<void>;
    /**
     * Takes a loaded list: removes the logos it says are gone and starts loading those that are due, which the caller
     * does not wait for. Only a complete list says that a workspace is gone.
     */
    readonly listed: (
      owner: LogoOwner,
      entries: ReadonlyArray<Workspace | UnreadableItem>,
    ) => Effect.Effect<void>;
  }
>()('workspace/WorkspaceLogos') {}

/** The logos shown, and the address each workspace's logo was last listed at. */
interface Shown {
  readonly owner: Option.Option<LogoOwner>;
  readonly held: ReadonlyMap<WorkspaceId, HeldLogo>;
  readonly listed: ReadonlyMap<WorkspaceId, string>;
}

const nothing: Shown = { owner: Option.none(), held: new Map(), listed: new Map() };

const isOf = (shown: Shown, { environment, account, generation }: LogoOwner) =>
  Option.exists(
    shown.owner,
    (owner) =>
      owner.environment === environment &&
      owner.account === account &&
      owner.generation === generation,
  );

/** How one load ended. One overtaken by a newer list, or by the end of its owner, neither loaded nor failed. */
type LoadEnd = 'loaded' | 'overtaken' | LogoFailure;

/** How many loads ended for each reason but success. */
const failures = (ends: ReadonlyArray<LoadEnd>) => {
  const counts: Partial<Record<LogoFailure, number>> = {};
  for (const end of ends)
    if (end !== 'loaded' && end !== 'overtaken') counts[end] = (counts[end] ?? 0) + 1;
  return counts;
};

/** A logo to load, and the address it is listed at. */
interface Due {
  readonly id: WorkspaceId;
  readonly address: string;
  readonly load: Effect.Effect<Uint8Array, LogoFailed, LogoClient>;
}

/** What a loaded list changes. */
interface Decision {
  readonly shown: Shown;
  /** The listed workspaces that have no logo any more. */
  readonly withNone: ReadonlyArray<WorkspaceId>;
  /** Every workspace there is; none after an incomplete list, which cannot say that one is gone. */
  readonly all: Option.Option<ReadonlySet<WorkspaceId>>;
  readonly due: ReadonlyArray<Due>;
}

/**
 * What a list loaded from the server at `serverUrl` changes (adr-019 decisions 4, 5 and 9). A listed workspace keeps the
 * logo it has while its address can be used, a changed one included until the new image is there. A workspace that an
 * incomplete list leaves out stays as it was. Due is each address that is neither held nor `running`.
 */
const decide = (
  shown: Shown,
  entries: ReadonlyArray<Workspace | UnreadableItem>,
  running: ReadonlyMap<WorkspaceId, string>,
  serverUrl: string,
): Decision => {
  const readable = entries.flatMap((entry) => (isUnreadable(entry) ? [] : [entry]));
  const usable = readable.flatMap(({ id, avatar_url }): ReadonlyArray<Due> => {
    const address = avatar_url ?? '';
    return Option.toArray(
      Option.map(logoLoad(serverUrl, address), (load) => ({ id, address, load })),
    );
  });
  const present = new Set(readable.map(({ id }) => id));
  const complete = readable.length === entries.length;
  const addresses = new Map(usable.map(({ id, address }) => [id, address]));
  const remaining = <V>(map: ReadonlyMap<WorkspaceId, V>) =>
    new Map([...map].filter(([id]) => addresses.has(id) || !(complete || present.has(id))));
  const held = remaining(shown.held);
  return {
    shown: {
      ...shown,
      listed: new Map([...remaining(shown.listed), ...addresses]),
      held: held.size === shown.held.size ? shown.held : held,
    },
    withNone: [...present].filter((id) => !addresses.has(id)),
    all: complete ? Option.some(present) : Option.none(),
    due: usable.filter(
      ({ id, address }) => held.get(id)?.address !== address && running.get(id) !== address,
    ),
  };
};

export const layer = Layer.effect(
  WorkspaceLogos,
  Effect.gen(function* () {
    const environments = yield* Environments;
    const client = yield* Effect.context<LogoClient>();
    const shown = yield* SubscriptionRef.make(nothing);
    // One change at a time, so a load is saved only while its address is still the listed one (adr-019 decision 8).
    const changing = yield* Semaphore.make(1);
    const slots = yield* Semaphore.make(parameters.logo.atOnce);
    const loads = yield* FiberSet.make<void>();
    // The address each running load was started for, so a refresh meanwhile does not load it twice.
    const running = yield* Ref.make<ReadonlyMap<WorkspaceId, string>>(new Map());

    /**
     * Removes the logos of the listed workspaces that have none any more and, after a complete list, of every workspace
     * it leaves out. The phone's files say which those are, so a removal that failed, was cut short or was missed by an
     * incomplete list is made good by the next one.
     */
    const removeGone = (
      logos: Logos,
      withNone: ReadonlyArray<WorkspaceId>,
      all: Option.Option<ReadonlySet<WorkspaceId>>,
    ) =>
      Effect.gen(function* () {
        const left = Option.isSome(all)
          ? (yield* logos.workspaces).filter((id) => !all.value.has(id))
          : [];
        for (const id of [...withNone, ...left]) yield* logos.remove(id);
      }).pipe(
        Effect.catch((failure) => Effect.logWarning('logos not removed', Cause.fail(failure))),
      );

    /** Saves and shows a loaded image, unless the list or the owner has moved on. */
    const keep = (of: LogoOwner, id: WorkspaceId, address: string, image: Uint8Array) =>
      changing.withPermits(1)(
        Effect.gen(function* () {
          const now = yield* SubscriptionRef.get(shown);
          if (!isOf(now, of) || now.listed.get(id) !== address) return 'overtaken' as const;
          const saved = yield* Effect.result(environments.logos(of).set(id, address, image));
          if (saved._tag === 'Failure') return 'not saved' as const;
          if (Option.isNone(saved.success)) return 'overtaken' as const;
          const held = new Map(now.held).set(id, saved.success.value);
          yield* SubscriptionRef.set(shown, { ...now, held });
          return 'loaded' as const;
        }).pipe(Effect.uninterruptible),
      );

    const loadOne = (of: LogoOwner, { id, address, load }: Due) =>
      slots
        .withPermits(1)(
          Effect.gen(function* () {
            const image = yield* Effect.result(Effect.provide(load, client));
            return image._tag === 'Failure'
              ? image.failure.problem
              : yield* keep(of, id, address, image.success);
          }),
        )
        .pipe(
          Effect.ensuring(
            Ref.update(running, (all) =>
              all.get(id) === address ? new Map([...all].filter(([other]) => other !== id)) : all,
            ),
          ),
        );

    return WorkspaceLogos.of({
      view: SubscriptionRef.changes(shown).pipe(
        Stream.map(({ held }) => held),
        Stream.changesWith((a, b) => a === b),
        Stream.map((held) => new Map([...held].map(([id, { uri }]) => [id, uri]))),
      ),
      show: (owner) =>
        Effect.gen(function* () {
          yield* FiberSet.clear(loads);
          yield* Ref.set(running, new Map());
          yield* changing.withPermits(1)(
            Effect.gen(function* () {
              yield* SubscriptionRef.set(shown, nothing);
              if (Option.isNone(owner)) return;
              const held = yield* environments
                .logos(owner.value)
                .held.pipe(Effect.orElseSucceed(() => nothing.held));
              yield* SubscriptionRef.set(shown, { owner, held, listed: new Map() });
            }),
          );
        }),
      listed: (of, entries) =>
        changing.withPermits(1)(
          Effect.gen(function* () {
            const now = yield* SubscriptionRef.get(shown);
            const session = yield* environments.activeSession;
            if (!isOf(now, of) || Option.isNone(session)) return;
            if (session.value.environment !== of.environment) return;
            const { url, activity } = session.value.server;

            const { due, ...next } = decide(now, entries, yield* Ref.get(running), url);
            yield* SubscriptionRef.set(shown, next.shown);
            yield* removeGone(environments.logos(of), next.withNone, next.all);
            if (due.length === 0) return;
            // Over the map as it is now: a load may have ended during the removals.
            yield* Ref.update(
              running,
              (all) => new Map([...all, ...due.map(({ id, address }) => [id, address] as const)]),
            );
            yield* FiberSet.run(
              loads,
              Effect.forEach(due, (logo) => loadOne(of, logo), { concurrency: 'unbounded' }).pipe(
                timed((exit, times) =>
                  exit._tag === 'Failure'
                    ? Effect.void
                    : activity.add({
                        _tag: 'LogosLoaded',
                        ...times,
                        loaded: exit.value.filter((end) => end === 'loaded').length,
                        failed: failures(exit.value),
                      }),
                ),
                Effect.tap((ends) =>
                  Effect.annotateCurrentSpan({
                    'logos.loaded': ends.filter((end) => end === 'loaded').length,
                    'logos.failed': JSON.stringify(failures(ends)),
                  }),
                ),
                Effect.withSpan('logos.load'),
                Effect.asVoid,
              ),
            );
          }).pipe(Effect.uninterruptible),
        ),
    });
  }),
);
