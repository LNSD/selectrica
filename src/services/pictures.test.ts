/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import {
  Context,
  Deferred,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
  type Scope,
  Stream,
} from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import type { Entry } from '../client/activity';
import { AgentId } from '../client/agents';
import { parameters } from '../client/parameters';
import { imageReply } from '../client/test-images';
import { type Answer, appClientLayer, testServerUrl } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import * as Environments from './environment/environments';
import { layerMemory as filesInMemory, type ImageFiles } from './environment/image-files';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { layer } from './images';
import { WorkspaceLogos } from './logos';
import { AgentPictures, type PictureOwner } from './pictures';

const pictureAt = (name: string) => `https://cdn.test/${name}.png`;
const nameOf = (url: string) => /([^/]+)\.png$/.exec(url)?.[1] ?? '';
const failing: Answer = () => new Response(null, { status: 404 });

/** Lets everything a step started run on, a reply's body included, which the platform's own promises read. */
const settle = Effect.gen(function* () {
  for (let i = 0; i < 20; i++)
    yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));
});

/** Starts the pictures over the phone's stores; a second call on the same stores is a restart. */
const start = (first: Answer) =>
  Effect.gen(function* () {
    const sent: Array<string> = [];
    let answer = first;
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
    const account = { environment, account: AccountId.make('alice'), generation: 0 };
    // As the account's list is stored before any image, without which a start takes its images for leftovers.
    yield* environments
      .records({ environment, account: { id: account.account, generation: 0 } }, Schema.String)
      .set('workspaces', 'listed');
    const pictures = Context.get(services, AgentPictures);
    const place = (workspace: string): PictureOwner => ({
      ...account,
      workspace: WorkspaceId.make(workspace),
    });
    const listedOf = (
      workspace: string,
      agents: Record<string, string>,
      { complete = true, removes = true } = {},
    ) =>
      Effect.andThen(
        pictures.listed(place(workspace), {
          items: Object.entries(agents).map(([id, address]) => ({ id: AgentId.make(id), address })),
          complete,
          removes,
        }),
        settle,
      );
    yield* pictures.show(Option.some(place('a')));
    return {
      pictures,
      place,
      account,
      sent,
      logos: Context.get(services, WorkspaceLogos),
      answerWith: (next: Answer) => {
        answer = next;
      },
      listedOf,
      list: (agents: Record<string, string>, says?: { complete?: boolean; removes?: boolean }) =>
        listedOf('a', agents, says),
      /** The IDs of the agents whose picture is shown. */
      shown: Effect.map(Stream.runHead(pictures.view), (view) =>
        Option.match(view, { onNone: () => [], onSome: (held) => [...held.keys()].sort() }),
      ),
      /** The address of each picture the phone holds for a workspace, by agent. */
      held: (workspace = 'a') =>
        Effect.map(environments.pictures(place(workspace)).held, (held) =>
          Object.fromEntries([...held].map(([id, { address }]) => [id, nameOf(address)])),
        ),
      entries: Effect.map(server.activity.entries, (all) =>
        all.filter(
          (entry): entry is Extract<Entry, { _tag: 'PicturesLoaded' }> =>
            entry._tag === 'PicturesLoaded',
        ),
      ),
    };
  });

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | ImageFiles | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, filesInMemory)),
  );

describe('an agent’s picture', () => {
  it.effect('is kept beside the agent, and shown after a restart with no request', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const first = yield* start(() => imageReply());
        yield* first.list({ one: pictureAt('one'), two: 'emoji:🦊', three: '' });

        //* When
        const second = yield* start(() => imageReply());

        //* Then
        expect(first.sent).toEqual(['one']);
        expect(yield* second.shown).toEqual(['one']);
        expect(second.sent).toEqual([]);
      }),
    ),
  );

  it.effect('stays when the image at a new address does not load', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(() => imageReply());
        yield* app.list({ one: pictureAt('old') });

        //* When
        app.answerWith(failing);
        yield* app.list({ one: pictureAt('new') });

        //* Then
        expect(app.sent).toEqual(['old', 'new']);
        expect(yield* app.shown).toEqual(['one']);
        expect(yield* app.held()).toEqual({ one: 'old' });
      }),
    ),
  );

  it.effect.each([
    ['no longer lists its agent', {}, {}, []],
    ['gives it an emoji', { one: 'emoji:🦊' }, {}, []],
    ['gives it no address', { one: '' }, {}, []],
    ['lacks it but has unreadable entries', {}, { complete: false }, ['one']],
    ['lacks it but could not be saved', {}, { removes: false }, ['one']],
  ] as const)('after a list that %s', ([, agents, says, left]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(() => imageReply());
        yield* app.list({ one: pictureAt('one') });

        //* When
        yield* app.list(agents, says);

        //* Then
        expect(Object.keys(yield* app.held())).toEqual(left);
      }),
    ),
  );

  it.effect('that a list could not remove is removed by the next one saved', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(() => imageReply());
        yield* app.list({ one: pictureAt('one'), two: pictureAt('two') });
        yield* app.list({ two: pictureAt('two') }, { removes: false });

        //* When
        yield* app.list({ two: pictureAt('two') });

        //* Then
        expect(yield* app.held()).toEqual({ two: 'two' });
      }),
    ),
  );
});

describe('an agent’s picture that failed to load', () => {
  it.effect('is asked for once while lists reload, and again after five minutes', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(failing);
        for (let reload = 0; reload < 10; reload++) yield* app.list({ one: pictureAt('one') });
        yield* TestClock.adjust(Duration.subtract(parameters.pictureWait, Duration.seconds(1)));
        yield* app.list({ one: pictureAt('one') });
        const before = [...app.sent];

        //* When
        yield* TestClock.adjust(Duration.seconds(2));
        yield* app.list({ one: pictureAt('one') });

        //* Then
        expect(before).toEqual(['one']);
        expect(app.sent).toEqual(['one', 'one']);
        expect(yield* app.entries).toHaveLength(2);
      }),
    ),
  );

  it.effect('holds back neither a new address nor another agent with the same one', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(failing);
        yield* app.list({ one: pictureAt('x') });

        //* When
        yield* app.list({ one: pictureAt('y'), two: pictureAt('x') });

        //* Then
        expect(app.sent).toEqual(['x', 'y', 'x']);
      }),
    ),
  );

  it.effect('waits on when its workspace is left and opened again, and not after a sign-out', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(failing);
        yield* app.list({ one: pictureAt('one') });

        //* When
        yield* app.pictures.leave;
        yield* app.pictures.show(Option.some(app.place('a')));
        yield* app.list({ one: pictureAt('one') });
        const afterSwitch = app.sent.length;
        yield* app.pictures.show(Option.none());
        yield* app.pictures.show(Option.some(app.place('a')));
        yield* app.list({ one: pictureAt('one') });

        //* Then
        expect(afterSwitch).toBe(1);
        expect(app.sent).toHaveLength(2);
      }),
    ),
  );

  it.effect('loads with the next list once the waits are ended', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(failing);
        yield* app.list({ one: pictureAt('one') });

        //* When
        app.answerWith(() => imageReply());
        yield* app.pictures.endWaits;
        yield* app.list({ one: pictureAt('one') });

        //* Then
        expect(yield* app.shown).toEqual(['one']);
      }),
    ),
  );

  it.effect(
    'after the waits were ended while it ran is tried once more, with no further list',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const release = yield* Deferred.make<void>();
          const app = yield* start((request) =>
            Effect.as(Deferred.await(release), failing(request) as Response),
          );
          yield* app.list({ one: pictureAt('one') });
          yield* app.pictures.endWaits;
          yield* app.list({ one: pictureAt('one') });

          //* When
          app.answerWith(() => imageReply());
          yield* Deferred.succeed(release, undefined);
          yield* settle;

          //* Then
          expect(app.sent).toEqual(['one', 'one']);
          expect(yield* app.shown).toEqual(['one']);
        }),
      ),
  );
});

describe('the loads of agent pictures', () => {
  const many = (count: number) =>
    Object.fromEntries(Array.from({ length: count }, (_, i) => [`agent-${i}`, pictureAt(`${i}`)]));

  it.effect('run three at a time, and a logo that becomes due goes next', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(() => Effect.never);
        yield* app.logos.show(Option.some(app.account));
        yield* app.list(many(20));
        const before = [...app.sent];

        //* When
        yield* app.logos.listed(app.account, [
          {
            id: WorkspaceId.make('a'),
            name: 'A',
            slug: 'a',
            avatar_url: pictureAt('logo'),
          },
        ]);
        yield* settle;
        const held = [...app.sent];
        yield* TestClock.adjust(parameters.attemptLimit);
        yield* TestClock.adjust(parameters.waitLimit);
        yield* settle;

        //* Then
        expect(before).toEqual(['0', '1', '2']);
        expect(held).toEqual(before);
        const next = app.sent.filter((name) => !before.includes(name));
        expect(next.slice(0, 3)).toEqual(['logo', '3', '4']);
      }),
    ),
  );

  it.effect('stop when their workspace is left, and run without a wait when it is back', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(() => Effect.never);
        yield* app.list(many(5));

        //* When
        yield* app.pictures.leave;
        yield* app.pictures.show(Option.some(app.place('b')));
        app.answerWith(() => imageReply());
        yield* settle;
        const whileAway = [...app.sent];
        yield* app.pictures.show(Option.some(app.place('a')));
        yield* app.list(many(5));

        //* Then
        expect(whileAway).toEqual(['0', '1', '2']);
        expect(yield* app.shown).toHaveLength(5);
        expect(yield* app.held('b')).toEqual({});
      }),
    ),
  );

  it.effect('leave one entry in the record for a list, with counts and no address', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(({ url }) =>
          nameOf(url) === '0' ? imageReply() : new Response(null, { status: 404 }),
        );

        //* When
        yield* app.list(many(4));

        //* Then
        const [entry, ...others] = yield* app.entries;
        expect(others).toEqual([]);
        expect(entry).toMatchObject({ loaded: 1, failed: { 'error status': 3 } });
        expect(JSON.stringify(entry)).not.toContain('cdn.test');
      }),
    ),
  );
});
