import { Effect, Layer, Option, Ref, Stream } from 'effect';
import { LiveConnection } from '../client/live';
import type { WorkspaceId } from '../client/workspaces';
import { type Owner, sameOwner, WorkspaceChoice, type WorkspaceView } from './workspace';

/** What the connection should be open for: a workspace of an account whose sign-in can send requests. */
interface Target {
  readonly owner: Owner;
  readonly workspace: WorkspaceId;
}

const targetOf = (view: WorkspaceView): Option.Option<Target> =>
  view.status === 'ready' && view.owner.signedIn
    ? Option.map(
        Option.flatMap(view.snapshot, ({ chosen }) => chosen),
        ({ id }) => ({ owner: view.owner, workspace: id }),
      )
    : Option.none();

/**
 * Holds the live connection open for the chosen workspace while its account is signed in (adr-004 decision 23):
 * another workspace, account or server redials, and signing out or having none chosen closes it.
 */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const choice = yield* WorkspaceChoice;
    const connection = yield* LiveConnection;
    const open = yield* Ref.make(Option.none<Target>());
    // The owner whose sign-in the connection last knew of; a refusal or a sign-out forgets it.
    const signedIn = yield* Ref.make(Option.none<Owner>());

    yield* Effect.forkScoped(
      Stream.runForEach(choice.view, (view) =>
        Effect.gen(function* () {
          const owner =
            view.status === 'ready' && view.owner.signedIn
              ? Option.some(view.owner)
              : Option.none<Owner>();
          const known = yield* Ref.getAndSet(signedIn, owner);
          const next = targetOf(view);
          const previous = yield* Ref.getAndSet(open, next);
          // Signing in ends the stops that a choice of workspace does not (adr-004 decision 20).
          if (Option.isSome(owner) && !sameOwner(known, owner)) yield* connection.signedIn;
          if (Option.isNone(next)) {
            if (Option.isSome(previous)) yield* connection.close;
            return;
          }
          const same = Option.exists(
            previous,
            (before) =>
              before.workspace === next.value.workspace &&
              sameOwner(Option.some(before.owner), Option.some(next.value.owner)),
          );
          if (!same) yield* connection.open(next.value.workspace);
        }),
      ),
    );
    // Choosing the same workspace again retries one whose live updates were not available (adr-004 decision 20).
    yield* Effect.forkScoped(
      Stream.runForEach(choice.choseSame, () =>
        Effect.flatMap(
          Ref.get(open),
          Option.match({
            onNone: () => Effect.void,
            onSome: ({ workspace }) => connection.open(workspace),
          }),
        ),
      ),
    );
  }),
);
