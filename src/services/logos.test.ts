/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { faker } from '@faker-js/faker/locale/en';
import { Context, Deferred, Effect, Layer, Option, Schema, type Scope, Stream } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import type { Entry } from '../client/activity';
import { parameters } from '../client/parameters';
import { imageReply } from '../client/test-images';
import { type Answer, appClientLayer, testServerUrl } from '../client/test-transport';
import type { UnreadableItem } from '../client/tolerant';
import { type Workspace, WorkspaceId } from '../client/workspaces';
import * as Environments from './environment/environments';
import { ImageFiles, layerMemory as imagesInMemory } from './environment/image-files';
import { StorageFailure } from './environment/record';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { layer } from './images';
import { type LogoOwner, WorkspaceLogos } from './logos';

const aWorkspace = (id: string, avatar_url: string | null): Workspace => ({
  id: WorkspaceId.make(id),
  name: faker.company.name(),
  slug: faker.lorem.slug(),
  avatar_url,
});
const logoAt = (name: string) => `https://cdn.test/${name}.png`;
const nameOf = (url: string) => /([^/]+)\.png$/.exec(url)?.[1] ?? '';
const unreadable: UnreadableItem = { _tag: 'UnreadableItem' };

/** Starts the logos over the phone's stores; a second call on the same stores is a restart. */
const start = (answer: Answer) =>
  Effect.gen(function* () {
    const sent: Array<string> = [];
    const services = yield* Layer.build(
      layer.pipe(
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(
          appClientLayer((request) => {
            sent.push(nameOf(request.url));
            return answer(request);
          }),
        ),
      ),
    );
    const environments = Context.get(services, Environments.Environments);
    if (Option.isNone(yield* environments.active)) {
      yield* environments.stage(testServerUrl);
      yield* environments.commit;
    }
    const { environment, server } = Option.getOrThrow(yield* environments.activeSession);
    const owner: LogoOwner = { environment, account: AccountId.make('alice'), generation: 0 };
    // As the account's list is stored before any logo, without which a start takes its logos for leftovers.
    yield* environments
      .records({ environment, account: { id: owner.account, generation: 0 } }, Schema.String)
      .set('workspaces', 'listed');
    const logos = Context.get(services, WorkspaceLogos);
    yield* logos.show(Option.some(owner));
    const list = (...entries: ReadonlyArray<Workspace | UnreadableItem>) =>
      logos.listed(owner, entries);
    /** The IDs of the workspaces shown with a logo, once they are these. */
    const showing = (...ids: ReadonlyArray<string>) =>
      logos.view.pipe(
        Stream.filter((view) => [...view.keys()].sort().join() === [...ids].sort().join()),
        Stream.runHead,
        Effect.map(Option.getOrThrow),
      );
    /** The record's entries about logos, once there are `count`: one for each list whose loads have all ended. */
    const ended = (count: number) =>
      Effect.gen(function* () {
        let entries: ReadonlyArray<Extract<Entry, { _tag: 'LogosLoaded' }>> = [];
        while (entries.length < count) {
          yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));
          entries = (yield* server.activity.entries).filter(
            (entry) => entry._tag === 'LogosLoaded',
          );
        }
        return entries;
      });
    return { environments, owner, logos, list, showing, ended, sent };
  });

type Started = Effect.Success<ReturnType<typeof start>>;

/** An answer held until released, which says when it was asked and when its load was stopped. */
const holding = Effect.gen(function* () {
  const asked = yield* Deferred.make<void>();
  const stopped = yield* Deferred.make<void>();
  const release = yield* Deferred.make<void>();
  const answer: Answer = () =>
    Deferred.succeed(asked, undefined).pipe(
      Effect.andThen(Deferred.await(release)),
      Effect.as(imageReply()),
      Effect.onInterrupt(() => Deferred.succeed(stopped, undefined)),
    );
  return {
    answer,
    asked: Deferred.await(asked),
    stopped: Deferred.await(stopped),
    release: Deferred.succeed(release, undefined),
  };
});

/** Every folder level that holds a logo, by its address: `environment/account/workspace` to address. */
const onPhone = Effect.gen(function* () {
  const files = yield* ImageFiles;
  const held: Record<string, string> = {};
  for (const environment of yield* files.folders(''))
    for (const account of yield* files.folders(environment))
      for (const workspace of yield* files.folders(`${environment}/${account}`)) {
        const logo = yield* files.get(`${environment}/${account}/${workspace}`);
        if (Option.isSome(logo)) held[workspace] = nameOf(logo.value.address);
      }
  return held;
});

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | ImageFiles | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory)),
  );

describe('the workspace logos', () => {
  it.effect(
    'are loaded for a listed workspace, kept, and shown after a restart with no request',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const first = yield* start(() => imageReply());
          yield* first.list(aWorkspace('a', logoAt('one')), aWorkspace('b', null));
          const shown = yield* first.showing('a');

          //* When
          const second = yield* start(() => imageReply());

          //* Then
          expect(yield* second.showing('a')).toEqual(shown);
          expect(second.sent).toEqual([]);
        }),
      ),
  );

  it.effect('are not loaded again while their address stays, held or still loading', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const held = yield* holding;
        const app = yield* start(held.answer);
        yield* app.list(aWorkspace('a', logoAt('one')));
        yield* held.asked;

        //* When
        yield* app.list(aWorkspace('a', logoAt('one')));
        yield* held.release;
        yield* app.showing('a');
        yield* app.list(aWorkspace('a', logoAt('one')));
        // A new workspace's logo, whose load ends after any other that list started.
        yield* app.list(aWorkspace('a', logoAt('one')), aWorkspace('b', logoAt('two')));
        yield* app.ended(2);

        //* Then
        expect(app.sent).toEqual(['one', 'two']);
      }),
    ),
  );

  it.effect('are replaced by the image at a changed address, under another file', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(() => imageReply());
        yield* app.list(aWorkspace('a', logoAt('old')));
        const before = yield* app.showing('a');

        //* When
        yield* app.list(aWorkspace('a', logoAt('new')));
        yield* app.ended(2);

        //* Then
        const after = yield* app.showing('a');
        expect(after).not.toEqual(before);
        expect(yield* onPhone).toEqual({ a: 'new' });
      }),
    ),
  );

  it.effect('stay as they were when the image at a changed address does not load', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(({ url }) =>
          url === logoAt('old') ? imageReply() : new Response(null, { status: 404 }),
        );
        yield* app.list(aWorkspace('a', logoAt('old')));
        const before = yield* app.showing('a');

        //* When
        yield* app.list(aWorkspace('a', logoAt('new')));
        yield* app.ended(2);

        //* Then
        expect(yield* app.showing('a')).toEqual(before);
        expect(yield* onPhone).toEqual({ a: 'old' });
      }),
    ),
  );

  it.effect('are asked for again by the next list after a failure', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let status = 404;
        const app = yield* start(() =>
          status === 200 ? imageReply() : new Response(null, { status }),
        );
        yield* app.list(aWorkspace('a', logoAt('one')));
        yield* app.ended(1);

        //* When
        status = 200;
        yield* app.list(aWorkspace('a', logoAt('one')));

        //* Then
        expect((yield* app.showing('a')).size).toBe(1);
      }),
    ),
  );

  it.effect('keep the image of the newer address when the older one arrives last', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const held = yield* holding;
        const app = yield* start((request) =>
          request.url === logoAt('old') ? held.answer(request) : imageReply(),
        );
        yield* app.list(aWorkspace('a', logoAt('old')));
        yield* held.asked;
        yield* app.list(aWorkspace('a', logoAt('new')));
        const newer = yield* app.showing('a');

        //* When
        yield* held.release;
        yield* app.ended(2);

        //* Then
        expect(yield* app.showing('a')).toEqual(newer);
        expect(yield* onPhone).toEqual({ a: 'new' });
      }),
    ),
  );

  it.effect.each([
    ['its workspace has none', () => [aWorkspace('a', null)]],
    ['its address became unusable', () => [aWorkspace('a', 'http://elsewhere.test/a.png')]],
    ['its workspace is no longer listed', () => []],
  ] as const)('are not written back by a late load once %s', ([, next]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const held = yield* holding;
        const app = yield* start(held.answer);
        yield* app.list(aWorkspace('a', logoAt('one')));
        yield* held.asked;

        //* When
        yield* app.list(...next());
        yield* held.release;
        const [entry] = yield* app.ended(1);

        //* Then
        expect(entry).toMatchObject({ loaded: 0, failed: {} });
        expect((yield* app.showing()).size).toBe(0);
        expect(yield* onPhone).toEqual({});
      }),
    ),
  );

  it.effect('are removed with their workspace by a complete list, and by no other', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(() => imageReply());
        const kept = aWorkspace('kept', logoAt('kept'));
        yield* app.list(
          kept,
          aWorkspace('gone', logoAt('gone')),
          aWorkspace('bare', logoAt('bare')),
        );
        yield* app.showing('kept', 'gone', 'bare');

        //* When
        yield* app.list(kept, unreadable, aWorkspace('bare', null));
        const afterIncomplete = yield* onPhone;
        yield* app.showing('kept', 'gone');
        yield* app.list(kept, aWorkspace('bare', null));

        //* Then
        expect(afterIncomplete).toEqual({ kept: 'kept', gone: 'gone' });
        yield* app.showing('kept');
        expect(yield* onPhone).toEqual({ kept: 'kept' });
      }),
    ),
  );

  it.effect(
    'left on the phone by a workspace lost earlier are removed by the next complete list',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const app = yield* start(() => imageReply());
          const { set } = app.environments.logos(app.owner);
          yield* set(WorkspaceId.make('../odd id'), logoAt('left'), new Uint8Array());
          const before = yield* onPhone;

          //* When
          yield* app.list();

          //* Then
          expect(Object.values(before)).toEqual(['left']);
          expect(yield* onPhone).toEqual({});
        }),
      ),
  );

  it.effect('stop loading and are hidden once their owner is no longer shown', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const held = yield* holding;
        const app = yield* start((request) =>
          nameOf(request.url) === 'slow' ? held.answer(request) : imageReply(),
        );
        yield* app.list(aWorkspace('a', logoAt('one')), aWorkspace('b', logoAt('slow')));
        yield* app.showing('a');
        yield* held.asked;

        //* When
        yield* app.logos.show(Option.none());

        //* Then
        yield* held.stopped;
        expect((yield* app.showing()).size).toBe(0);
      }),
    ),
  );

  it.effect.each([
    [
      'the account is cleared',
      ({ environments, owner }: Started) => environments.clearAccount(owner),
    ],
    [
      'the server is forgotten',
      ({ environments, owner }: Started) => environments.forget(owner.environment),
    ],
  ] as const)('are not saved by a load that ends after %s', ([, end]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const held = yield* holding;
        const app = yield* start((request) =>
          nameOf(request.url) === 'slow' ? held.answer(request) : imageReply(),
        );
        yield* app.list(aWorkspace('a', logoAt('one')), aWorkspace('b', logoAt('slow')));
        yield* app.showing('a');
        yield* held.asked;
        const before = yield* onPhone;

        //* When
        yield* end(app);
        yield* held.release;
        yield* app.ended(1);

        //* Then
        expect(before).toEqual({ a: 'one' });
        expect(yield* onPhone).toEqual({});
      }),
    ),
  );

  it.effect('ignore a list of another account', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(() => imageReply());
        yield* app.list(aWorkspace('a', logoAt('one')));
        yield* app.showing('a');

        //* When
        yield* app.logos.listed({ ...app.owner, account: AccountId.make('bob') }, []);

        //* Then
        yield* app.showing('a');
        expect(yield* onPhone).toEqual({ a: 'one' });
      }),
    ),
  );

  it.effect('load a few at once and leave one entry in the record for all that failed', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let open = 0;
        let most = 0;
        const app = yield* start((request) => {
          if (nameOf(request.url) === 'page') return new Response('<html>');
          open += 1;
          most = Math.max(most, open);
          return Effect.sync(() => {
            open -= 1;
            return new Response(null, { status: 404 });
          }).pipe(Effect.delay('1 second'));
        });

        //* When
        yield* app.list(
          aWorkspace('page', logoAt('page')),
          ...Array.from({ length: 30 }, (_, index) => aWorkspace(`w${index}`, logoAt(`w${index}`))),
        );
        yield* TestClock.adjust('1 minute');
        const entries = yield* app.ended(1);

        //* Then
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
          loaded: 0,
          failed: { 'error status': 30, 'not an image': 1 },
        });
        expect(most).toBe(parameters.imagesAtOnce);
      }),
    ),
  );

  it.effect('that cannot be saved are not shown, and the failure is counted', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const files = yield* ImageFiles;
        const full = ImageFiles.of({
          ...files,
          set: () => Effect.fail(new StorageFailure({ cause: new Error('disk full') })),
        });
        const app = yield* Effect.provideService(
          start(() => imageReply()),
          ImageFiles,
          full,
        );

        //* When
        yield* app.list(aWorkspace('a', logoAt('one')));
        const [entry] = yield* app.ended(1);

        //* Then
        expect(entry).toMatchObject({ loaded: 0, failed: { 'not saved': 1 } });
        expect((yield* app.showing()).size).toBe(0);
      }),
    ),
  );
});
