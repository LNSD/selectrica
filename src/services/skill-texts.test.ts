/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Context, Deferred, Effect, Exit, Layer, Option, Scope, Stream } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { AccountId } from '../client/account';
import { SkillId } from '../client/skills';
import { fakeSignals } from '../client/test-signals';
import { AnsweringSocket, fakeSockets } from '../client/test-socket';
import { appClientLayer, json, testServerUrl } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import { writeTo } from '../trace/trace';
import { layer as agentsLayer } from './agents';
import * as Environments from './environment/environments';
import { type ImageFiles, layerMemory as imagesInMemory } from './environment/image-files';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { layer as imagesLayer } from './images';
import { layer as liveEventsLayer } from './live-events';
import { Session, layer as sessionLayer } from './session';
import { type OpenedSkill, openSkill } from './skill-page';
import { layer as textsLayer } from './skill-texts';
import { SkillList, layer as skillsLayer } from './skills';
import { signInHere } from './test-sign-in';
import { layer as choiceLayer, WorkspaceChoice } from './workspace';

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const bob = { id: AccountId.make('account-bob'), name: 'Bob', email: 'bob@example.test' };

/** Lets replies, which the platform reads in real time, and saves end. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

interface Served {
  content: string;
  files?: ReadonlyArray<{ readonly path: string; readonly content: string }>;
}

/**
 * The app with what its server has: skills by ID, listed in both workspaces. Alice signs in, unless it starts `again`
 * on a phone where Alice did.
 */
const opened = (skills: Map<string, Served>, again = false) =>
  Effect.gen(function* () {
    const server = {
      skills,
      workspaces: ['a', 'b'],
      /** What a skill's reply waits for. */
      gate: Effect.void as Effect.Effect<void>,
      /** What every skill answers instead, if anything. */
      refusal: undefined as object | undefined,
      versions: [{ version: 3 }, { version: 2 }] as unknown,
    };
    const signals = yield* fakeSignals;
    const client = appClientLayer(
      (request) => {
        const { pathname } = new URL(request.url);
        if (pathname === '/api/workspaces')
          return json(
            200,
            server.workspaces.map((id) => ({ id, name: id, slug: id })),
          );
        if (pathname.startsWith('/api/tokens')) return json(401, { error: 'invalid token' });
        if (pathname === '/api/skills')
          return json(
            200,
            [...skills.keys()].map((id) => ({ id, name: id })),
          );
        if (pathname.endsWith('/versions')) return json(200, server.versions);
        const id = pathname.split('/')[3] ?? '';
        if (!pathname.startsWith('/api/skills/')) return json(200, []);
        if (server.refusal !== undefined) return json(403, server.refusal);
        const skill = skills.get(id);
        const reply = skill === undefined ? json(404, {}) : json(200, { id, files: [], ...skill });
        return Effect.as(server.gate, reply);
      },
      { sockets: fakeSockets(AnsweringSocket).layer },
    );
    const services = yield* Layer.build(
      textsLayer.pipe(
        Layer.provideMerge(Layer.mergeAll(skillsLayer, agentsLayer)),
        Layer.provideMerge(choiceLayer),
        Layer.provideMerge(liveEventsLayer),
        Layer.provideMerge(imagesLayer),
        Layer.provideMerge(sessionLayer),
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(Layer.merge(client, signals.layer)),
      ),
    );
    const environments = Context.get(services, Environments.Environments);
    const list = Context.get(services, SkillList);
    const choice = Context.get(services, WorkspaceChoice);
    const signIn = (account: typeof alice) =>
      signInHere(services, `mul_${account.name}`, 'token', account);
    if (!again) {
      yield* environments.stage(testServerUrl);
      yield* environments.commit;
      yield* signIn(alice);
    }
    yield* settle;

    /** Opens a skill's page in the workspace shown. */
    const open = (id: string) =>
      Effect.gen(function* () {
        const place = yield* Effect.map(
          Stream.runHead(
            // The page of a skill opens only once the list has it.
            Stream.filter(list.view, (view) => view.status === 'ready' && Option.isSome(view.copy)),
          ),
          Option.getOrThrow,
        );
        if (place.status !== 'ready') throw new Error('no workspace is shown');
        const { owner, workspace, generation } = place;
        const { environment, account } = owner;
        const scope = yield* Scope.make();
        const view = yield* openSkill({
          environment,
          account,
          workspace,
          generation,
          skill: SkillId.make(id),
        }).pipe(Effect.provide(services), Scope.provide(scope));
        // A reply that is held back never ends the load.
        yield* Stream.runHead(Stream.filter(view, ({ loading }) => !loading)).pipe(
          Effect.timeoutOption('1 second'),
        );
        yield* settle;
        const now = Effect.map(Stream.runHead(view), Option.getOrThrow);
        const tap = (press: (page: OpenedSkill) => void) =>
          Effect.andThen(Effect.map(now, press), settle);
        return {
          now,
          comeBack: tap(({ cameBack }) => cameBack()),
          tryAgain: tap(({ tryAgain }) => tryAgain()),
          close: Scope.close(scope, Exit.void),
        };
      });
    /** Opens a page as a person does, one at a time, and leaves it. */
    const visit = (id: string) => Effect.flatMap(open(id), ({ close }) => close);
    return {
      server,
      environments,
      choice,
      list,
      session: Context.get(services, Session),
      signIn,
      open,
      visit,
      switchTo: (id: string) =>
        // Past the wait before another workspace's lists load.
        Effect.andThen(choice.choose(WorkspaceId.make(id)), Effect.sleep('600 millis')),
    };
  });
type App = Effect.Success<ReturnType<typeof opened>>;

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | ImageFiles | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory)),
  );

/** Everything in the phone's app storage, by key. */
const onPhone = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;
  return new Map(
    yield* Effect.forEach(yield* store.keys, (key) =>
      Effect.map(store.get(key), (value) => [key, value ?? ''] as const),
    ),
  );
});
/** The skills whose text is on the phone, each after its workspace. */
const kept = Effect.map(onPhone, (all) =>
  [...all.keys()]
    .flatMap((key) => {
      const [, workspace, skill] = /workspace\/([^/]+)\/skill\/([^/]+)\/text$/.exec(key) ?? [];
      return workspace === undefined ? [] : [`${workspace} ${skill}`];
    })
    .sort(),
);
const bytesKept = Effect.map(onPhone, (all) =>
  [...all]
    .filter(([key]) => key.includes('/skill/'))
    .reduce((sum, [, value]) => sum + new TextEncoder().encode(value).length, 0),
);

const megabyte = 2 ** 20;
/** A skill of about `size` bytes. */
const of = (size: number): Served => ({ content: 'x'.repeat(Math.floor(size)) });
const sameSize = (ids: ReadonlyArray<string>, size: number) =>
  new Map(ids.map((id) => [id, of(size)]));

describe('the text of a skill on the phone', () => {
  it.live('opens whole on the next start with no reply, version included', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const skill = { content: '# A', files: [{ path: 'a.md', content: 'x'.repeat(megabyte) }] };
        yield* Effect.scoped(
          Effect.flatMap(opened(new Map([['one', skill]])), ({ visit }) => visit('one')),
        );

        //* When
        const app = yield* opened(new Map([['one', skill]]), true);
        app.server.gate = Effect.never;
        const page = yield* app.open('one');

        //* Then
        const { text, version } = yield* page.now;
        expect(Option.getOrThrow(text)).toMatchObject(skill);
        expect(version).toEqual(Option.some(3));
      }),
    ),
  );

  it.live('is not read at a start, only once its page opens', () =>
    Effect.gen(function* () {
      //* Given
      const memory = yield* KeyValueStore.KeyValueStore;
      const read: Array<string> = [];
      const recording = KeyValueStore.make({
        ...memory,
        get: (key) =>
          Effect.andThen(
            Effect.sync(() => read.push(key)),
            memory.get(key),
          ),
      });
      yield* Effect.gen(function* () {
        const skills = sameSize(['one', 'two'], 10);
        yield* Effect.scoped(
          Effect.flatMap(opened(skills), ({ visit }) => Effect.andThen(visit('one'), visit('two'))),
        );
        expect(yield* kept).toEqual(['a one', 'a two']);
        read.length = 0;

        //* When
        const app = yield* opened(skills, true);
        yield* Stream.runHead(
          Stream.filter(
            app.list.view,
            (view) => view.status === 'ready' && Option.isSome(view.copy),
          ),
        );
        yield* settle;

        //* Then
        // The start did read what is kept of the skills, and only that.
        expect(read.some((key) => key.endsWith('/skill-texts'))).toBe(true);
        expect(read.filter((key) => key.includes('/skill/'))).toEqual([]);
        yield* app.open('one');
        expect(read.filter((key) => key.endsWith('/text'))).toEqual([
          expect.stringContaining('/skill/one/'),
        ]);
      }).pipe(Effect.provideService(KeyValueStore.KeyValueStore, recording));
    }).pipe(run),
  );

  it.live('makes room by dropping the skill opened longest ago, in any workspace', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened(sameSize(['one', 'two', 'three'], 0.6 * megabyte));
        yield* app.visit('one');
        yield* app.visit('two');
        yield* app.visit('three');
        const three = yield* kept;

        //* When
        yield* app.visit('one');
        yield* app.switchTo('b');
        yield* app.visit('one');
        const four = yield* kept;
        yield* app.visit('two');

        //* Then
        expect(three).toEqual(['a one', 'a three', 'a two']);
        expect(four).toEqual(['a one', 'a three', 'b one']);
        // The oldest goes, not the first of the workspace shown.
        expect(yield* kept).toEqual(['a one', 'b one', 'b two']);
        expect(yield* bytesKept).toBeLessThan(2 * megabyte);
      }),
    ),
  );

  it.live('never drops the one on screen for a page under it that loads again', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened(sameSize(['under', 'shown'], 0.9 * megabyte));
        const under = yield* app.open('under');
        const shown = yield* app.open('shown');
        app.server.skills.set('under', of(1.3 * megabyte));

        //* When
        yield* under.tryAgain;
        yield* Effect.sleep('1 second');
        const whileUnder = yield* kept;
        const text = (yield* under.now).text;
        yield* shown.close;
        yield* under.comeBack;
        yield* under.tryAgain;
        yield* Effect.sleep('1 second');

        //* Then
        expect(whileUnder).toEqual(['a shown']);
        expect(Option.getOrThrow(text).content).toHaveLength(Math.floor(1.3 * megabyte));
        expect(yield* kept).toEqual(['a under']);
      }),
    ),
  );

  it.live('leaves out the files of one too long, and all of one whose content is', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const files = ['a', 'b'].map((path) => ({ path, content: 'y'.repeat(megabyte) }));
        const app = yield* opened(new Map([['one', { content: '# A', files }]]));

        //* When
        const page = yield* app.open('one');
        const shown = (yield* page.now).text;
        yield* page.close;
        app.server.gate = Effect.never;
        const again = yield* app.open('one');
        const saved = (yield* again.now).text;
        yield* again.close;
        app.server.gate = Effect.void;
        // Each quote takes two bytes as stored.
        app.server.skills.set('one', { content: '"'.repeat(megabyte) });
        yield* app.visit('one');

        //* Then
        expect(Option.getOrThrow(shown).files).toEqual(files);
        expect(Option.getOrThrow(saved)).toMatchObject({
          content: '# A',
          files: [
            { path: 'a', content: { _tag: 'LeftOut' } },
            { path: 'b', content: { _tag: 'LeftOut' } },
          ],
        });
        expect(yield* kept).toEqual([]);
      }),
    ),
  );

  it.live('goes when the skill leaves the list, and a late reply does not bring it back', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened(sameSize(['one', 'two'], 10));
        const page = yield* app.open('one');
        yield* app.visit('two');
        const before = yield* kept;
        const late = yield* Deferred.make<void>();
        app.server.gate = Deferred.await(late);
        app.server.skills.set('one', { content: 'late' });
        yield* page.tryAgain;
        yield* Effect.sleep('1 second');

        //* When
        app.server.skills.delete('one');
        yield* app.list.refresh;
        yield* settle;
        const after = yield* kept;
        yield* Deferred.succeed(late, undefined);
        yield* settle;

        //* Then
        expect(before).toEqual(['a one', 'a two']);
        expect(after).toEqual(['a two']);
        expect((yield* page.now).text).toMatchObject(Option.some({ content: 'late' }));
        expect(yield* kept).toEqual(['a two']);
        expect([...(yield* onPhone).values()].join()).not.toMatch(/late|"one"/);
      }),
    ),
  );

  it.live('goes when the server says that the skill is gone, before the list does', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened(sameSize(['one'], 10));
        yield* app.visit('one');

        //* When
        app.server.skills.delete('one');
        const page = yield* app.open('one');

        //* Then
        expect(yield* page.now).toMatchObject({ isGone: true, text: Option.none() });
        expect(yield* kept).toEqual([]);
      }),
    ),
  );

  it.live('stays when the server refuses it, as it does everything to a disabled account', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened(sameSize(['one'], 10));
        yield* app.visit('one');

        //* When
        app.server.refusal = { error: 'account disabled', code: 'account_disabled' };
        const page = yield* app.open('one');

        //* Then
        expect((yield* page.now).isGone).toBe(true);
        expect(yield* kept).toEqual(['a one']);
      }),
    ),
  );

  it.live('keeps its version when only that cannot be read again', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened(sameSize(['one'], 10));
        yield* app.visit('one');

        //* When
        app.server.versions = {};
        const page = yield* app.open('one');

        //* Then
        expect((yield* page.now).version).toEqual(Option.some(3));
      }),
    ),
  );

  it.live('keeps no version of an earlier text when the new one’s cannot be read', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened(sameSize(['one'], 10));
        yield* app.visit('one');

        //* When
        app.server.versions = [{ version: 'four' }];
        app.server.skills.set('one', of(20));
        const page = yield* app.open('one');

        //* Then
        expect((yield* page.now).version).toEqual(Option.none());
      }),
    ),
  );

  it.live('that cannot be stored shows all the same, and is told in no log', () =>
    Effect.gen(function* () {
      //* Given
      const memory = yield* KeyValueStore.KeyValueStore;
      const full = KeyValueStore.make({
        ...memory,
        set: (key, value) =>
          key.endsWith('/text')
            ? Effect.fail(
                new KeyValueStore.KeyValueStoreError({ method: 'set', key, message: 'full' }),
              )
            : memory.set(key, value),
      });
      const lines: Array<string> = [];
      const previous = writeTo((line) => lines.push(line));

      //* When
      const text = yield* Effect.gen(function* () {
        const app = yield* opened(
          new Map([
            ['one', { content: 'text-marker', files: [{ path: 'path-marker', content: '' }] }],
          ]),
        );
        return (yield* (yield* app.open('one')).now).text;
      }).pipe(
        Effect.provideService(KeyValueStore.KeyValueStore, full),
        Effect.ensuring(Effect.sync(() => writeTo(previous))),
      );

      //* Then
      expect(Option.getOrThrow(text).content).toBe('text-marker');
      expect(lines.join()).toContain('skill-text.store');
      expect(lines.join()).not.toContain('marker');
    }).pipe(run),
  );

  it.live.each([
    ['the person signs out', (app: App) => app.session.signOut],
    [
      'another account signs in',
      (app: App) => Effect.andThen(app.session.signOut, app.signIn(bob)),
    ],
    [
      'the workspace is no longer listed',
      (app: App) =>
        Effect.suspend(() => {
          app.server.workspaces = ['b'];
          return app.choice.refresh;
        }),
    ],
    [
      'the server is forgotten',
      (app: App) =>
        Effect.flatMap(app.environments.active, (active) =>
          app.environments.forget(Option.getOrThrow(active).key),
        ),
    ],
  ] as const)('leaves nothing once %s, not even from a late reply', ([, end]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened(new Map([['skill-marker', { content: 'text-marker' }]]));
        const page = yield* app.open('skill-marker');
        const store = yield* KeyValueStore.KeyValueStore;
        const key = (yield* store.keys).find((stored) => stored.endsWith('/text')) ?? '';
        yield* store.set(key.replace(/text$/, 'unreadable/text'), 'an older text-marker');
        const before = [...(yield* onPhone)].join();
        const late = yield* Deferred.make<void>();
        app.server.gate = Deferred.await(late);
        yield* page.tryAgain;
        yield* Effect.sleep('1 second');

        //* When
        yield* end(app);
        yield* settle;
        const after = [...(yield* onPhone)].filter(([stored]) => stored.includes('/a/')).join();
        yield* Deferred.succeed(late, undefined);
        yield* settle;

        //* Then
        expect(before).toContain('text-marker');
        expect(after).toBe('');
        const lateOwner = [...(yield* onPhone)].filter(([stored]) => stored.includes('/a/'));
        expect(lateOwner.join()).not.toMatch(/marker/);
      }),
    ),
  );
});
