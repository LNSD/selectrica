import { Cause, Effect, FiberHandle, Layer, Option, Ref, Stream } from 'effect';
import { readAccount } from '../client/account';
import type { ClientServices } from '../client/services';
import { appMoves, DeviceSignals } from '../client/signals';
import { loadsOnArrival } from './load-policy';
import { PersonPicture } from './person-picture';
import { Session } from './session';
import { makeSharedLoads } from './shared-loads';
import { type Owner, ownerKey, sameOwner, WorkspaceChoice } from './workspace';

/**
 * Keeps the signed-in person as the server has them: reads the account when the app starts, after a sign-in and on each
 * return to the foreground, saves it and loads its picture. Nothing announces a change of name, picture or text, so only
 * a read brings it. A failed read changes nothing saved, and one for an account no longer shown is dropped (adr-014
 * decision 14).
 */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const choice = yield* WorkspaceChoice;
    const session = yield* Session;
    const signals = yield* DeviceSignals;
    const picture = yield* PersonPicture;
    const client = yield* Effect.context<ClientServices>();
    const { loadEnded, holdOn, releaseHolds } = yield* makeSharedLoads;
    const shown = yield* Ref.make(Option.none<Owner>());
    // One read at a time. A newer one stops the older, whose reply could be from before a change.
    const reading = yield* FiberHandle.make<void>();

    const read = (of: Owner) =>
      Effect.gen(function* () {
        // The server's stated time after too many requests (adr-004 decision 12).
        if (Option.isSome(yield* holdOn(ownerKey(of)))) return;
        const result = yield* Effect.result(Effect.provide(readAccount, client));
        if (result._tag === 'Failure')
          return yield* loadEnded(ownerKey(of), Option.some(result.failure.failure));
        yield* loadEnded(ownerKey(of), Option.none());
        const account = result.success;
        if (!(yield* session.saveAccount(of, account))) return;
        yield* picture.listed(of, {
          items: [{ id: account.id, address: account.avatar_url ?? '' }],
          complete: true,
          removes: true,
        });
      }).pipe(
        Effect.catch((failure) => Effect.logError('account not stored', Cause.fail(failure))),
        Effect.withSpan('person.read'),
      );

    const readShown = Effect.gen(function* () {
      const owner = yield* Ref.get(shown);
      if (Option.isSome(owner) && owner.value.signedIn)
        yield* FiberHandle.run(reading, read(owner.value));
    });

    yield* Effect.forkScoped(
      Stream.runForEach(choice.view, (view) =>
        Effect.gen(function* () {
          const next = view.status === 'ready' ? Option.some(view.owner) : Option.none<Owner>();
          const previous = yield* Ref.getAndSet(shown, next);
          const changed = !sameOwner(previous, next);
          if (changed) {
            yield* FiberHandle.clear(reading);
            yield* picture.show(next);
          }
          const wasSignedIn = Option.exists(previous, ({ signedIn }) => signedIn);
          const isSignedIn = Option.exists(next, ({ signedIn }) => signedIn);
          if (!loadsOnArrival({ changed, wasSignedIn, isSignedIn })) return;
          // An earlier refusal was of a sign-in since replaced.
          if (!changed) yield* releaseHolds;
          yield* readShown;
        }),
      ),
    );
    yield* Effect.forkScoped(
      appMoves(signals.appPhases).pipe(
        Stream.filter((move) => move === 'return'),
        Stream.runForEach(() => readShown),
      ),
    );
  }),
);
