/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Context, Deferred, Effect, Exit, Layer, Option, Schema, Scope, Stream } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { AccountId } from '../client/account';
import { AgentId } from '../client/agents';
import { ChatId } from '../client/chats';
import { fakeSignals } from '../client/test-signals';
import { AnsweringSocket, fakeSockets } from '../client/test-socket';
import { appClientLayer, json, testServerUrl, transportFailure } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import * as Notices from './action-notices';
import * as Drafts from './chat-drafts';
import { openChat } from './chat-page';
import { type Quote, Writing } from './chat-quotes';
import * as Transcripts from './chat-transcripts';
import * as Chats from './chats';
import { isUploaded } from './draft-image';
import * as Environments from './environment/environments';
import { layerMemory as imagesInMemory } from './environment/image-files';
import { layerMemory as secretsInMemory } from './environment/secrets';
import { layer as imagesLayer } from './images';
import { layer as liveEventsLayer } from './live-events';
import * as NewChats from './new-chat';
import { Session, layer as sessionLayer } from './session';
import { phoneWith, photo, uploadsOver } from './test-photos';
import { signInHere } from './test-sign-in';
import { layer as choiceLayer, WorkspaceChoice } from './workspace';
import type { PlaceId } from './workspace-list';

const imageId = '00000000-0000-4000-8000-0000000000f1';

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const bob = { id: AccountId.make('account-bob'), name: 'Bob', email: 'bob@example.test' };
const [one, two] = [ChatId.make('one'), ChatId.make('two')];
const scribe = AgentId.make('scribe');
const passage: Quote = {
  id: 'r1 0 Both wait.',
  excerpt: 'Both wait.',
  isCode: false,
  note: 'Why?',
  source: { message: 'r1', block: 0, at: 1 },
};

/** Lets replies, which the platform reads in real time, and saves end. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));
const now = <A>(stream: Stream.Stream<A>) => Effect.map(Stream.runHead(stream), Option.getOrThrow);

/** A phone whose stores outlast the app, and a server with two workspaces that has both conversations. */
const phone = Effect.gen(function* () {
  const stores = yield* Layer.build(
    Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory),
  );
  const store = Context.get(stores, KeyValueStore.KeyValueStore);
  const storage = { isFull: false };
  const filling: KeyValueStore.KeyValueStore = {
    ...store,
    set: (key, value) =>
      storage.isFull
        ? Effect.fail(new KeyValueStore.KeyValueStoreError({ method: 'set', message: 'full' }))
        : store.set(key, value),
  };
  const server = {
    chats: ['one', 'two'],
    /** Those the server has and its list leaves out. */
    archived: [] as ReadonlyArray<string>,
    isSignedIn: true,
    /** What a request that changes something meets. */
    reply: 'taken' as 'taken' | 'lost',
    gate: Effect.void as Effect.Effect<void>,
    uploads: 0,
    sent: [] as Array<{ readonly path: string; readonly body: Record<string, string> }>,
    /** What was stored as each of them arrived. */
    storedThen: [] as Array<string>,
  };
  /** All the phone stores of what is unsent, as text. */
  const stored = Effect.gen(function* () {
    const keys = (yield* store.keys).filter((key) => key.includes('unsent-'));
    const values = yield* Effect.forEach(keys, (key) => store.get(key));
    return values.join('\n');
  }).pipe(Effect.orDie);

  const picked = phoneWith(photo);
  const start = Effect.gen(function* () {
    const scope = yield* Scope.make();
    const signals = yield* fakeSignals;
    const client = appClientLayer(
      (request) =>
        Effect.gen(function* () {
          const { pathname } = new URL(request.url);
          const { body } = request;
          if (!server.isSignedIn) return json(401, { error: 'invalid token' });
          if (pathname === '/api/workspaces')
            return json(
              200,
              ['a', 'b'].map((id) => ({ id, name: id, slug: id })),
            );
          if (pathname.startsWith('/api/tokens')) return json(401, { error: 'invalid token' });
          if (pathname === '/api/upload-file') {
            server.uploads += 1;
            return json(200, { id: imageId, filename: 'plan.png', content_type: 'image/png' });
          }
          const change = /^\/api\/chat\/sessions(\/[^/]+\/messages)?$/.test(pathname);
          if (request.method === 'POST' && change) {
            server.sent.push({
              path: pathname,
              body: JSON.parse(
                new TextDecoder().decode((body as unknown as { body: Uint8Array }).body),
              ),
            });
            server.storedThen.push(yield* stored);
            yield* server.gate;
            if (server.reply === 'lost') return yield* transportFailure(request);
            return pathname.endsWith('/messages')
              ? json(201, {
                  message_id: `m${server.sent.length}`,
                  message_created_at: '2026-12-30T09:00:00Z',
                })
              : json(201, { id: 'made', agent_id: 'scribe', status: 'active' });
          }
          if (pathname === '/api/chat/sessions')
            return json(
              200,
              server.chats.map((id) => ({ id, status: 'active' })),
            );
          const [, chat, part] = /^\/api\/chat\/sessions\/([^/]+)\/(.+)$/.exec(pathname) ?? [];
          if (chat === undefined) return json(200, []);
          if (![...server.chats, ...server.archived].includes(chat)) return json(404, {});
          return part === 'messages/page'
            ? json(200, { messages: [], limit: 50, has_more: false })
            : json(200, {});
        }),
      { sockets: fakeSockets(AnsweringSocket).layer },
    );
    const services = yield* Layer.build(
      NewChats.layer.pipe(
        Layer.provideMerge(Drafts.layer),
        Layer.provide(uploadsOver(picked)),
        Layer.provideMerge(Layer.merge(Chats.layer, Transcripts.layer)),
        Layer.provideMerge(Notices.layer),
        Layer.provideMerge(choiceLayer),
        Layer.provideMerge(liveEventsLayer),
        Layer.provideMerge(imagesLayer),
        Layer.provideMerge(sessionLayer),
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(
          Layer.mergeAll(
            client,
            signals.layer,
            Layer.succeedContext(Context.add(stores, KeyValueStore.KeyValueStore, filling)),
          ),
        ),
      ),
    ).pipe(Scope.provide(scope));
    yield* settle;
    const environments = Context.get(services, Environments.Environments);
    const session = Context.get(services, Session);
    const choice = Context.get(services, WorkspaceChoice);
    const list = Context.get(services, Chats.ChatList);
    const drafts = Context.get(services, Drafts.ChatDrafts);
    const chat = Context.get(services, NewChats.NewChat);
    /** The place of the workspace shown. */
    const place = Effect.map(now(list.view), (view): PlaceId => {
      if (view.status !== 'ready') throw new Error('no workspace is shown');
      return view;
    });
    const signIn = (account: typeof alice) =>
      Effect.gen(function* () {
        server.isSignedIn = true;
        if (Option.isNone(yield* environments.active)) {
          yield* environments.stage(testServerUrl);
          yield* environments.commit;
        }
        yield* signInHere(services, `mul_${account.name}`, 'token', account);
        yield* settle;
      });
    return {
      place,
      drafts,
      chat,
      signIn,
      signOut: Effect.andThen(session.signOut, settle),
      /** The server refuses the sign-in from now on, which the app hears with its next request. */
      endSession: Effect.gen(function* () {
        server.isSignedIn = false;
        yield* choice.refresh;
        yield* settle;
      }),
      choose: (id: string) => Effect.andThen(choice.choose(WorkspaceId.make(id)), settle),
      reload: Effect.andThen(list.refresh, settle),
      write: (id: ChatId, text: string) =>
        Effect.flatMap(place, (its) => Effect.andThen(drafts.write(its, id, text), settle)),
      quote: (id: ChatId, quote: Quote) =>
        Effect.flatMap(place, (its) => Effect.andThen(drafts.quote(its, id, quote), settle)),
      pickImage: (id: ChatId) =>
        Effect.flatMap(place, (its) => Effect.andThen(drafts.pickImage(its, id), settle)),
      send: (id: ChatId) =>
        Effect.flatMap(place, (its) => Effect.andThen(drafts.send(its, id), settle)),
      draft: (id: ChatId) => Effect.flatMap(place, (its) => now(drafts.draft(its, id))),
      unstarted: Effect.flatMap(place, (its) => now(chat.view(its))),
      /** Opens the page of a conversation, for as long as the app runs. */
      open: (id: ChatId) =>
        Effect.gen(function* () {
          const view = yield* openChat(yield* place, id);
          yield* Effect.forkScoped(Stream.runDrain(view));
          yield* settle;
        }).pipe(Effect.provide(services), Scope.provide(scope)),
      /** Ends the app at once: nothing it still had to do is done. */
      kill: Scope.close(scope, Exit.void),
    };
  });
  return { server, storage, stored, start };
});

type App = Effect.Success<Effect.Success<typeof phone>['start']>;
/** The app with Alice signed in on it. */
const begin = Effect.gen(function* () {
  const { server, storage, stored, start } = yield* phone;
  const app = yield* start;
  yield* app.signIn(alice);
  return {
    server,
    storage,
    stored,
    start,
    app,
    restart: (from: App) => Effect.andThen(from.kill, start),
  };
});

describe('unsent text', () => {
  it.live('is back in its own field after a restart, and in no other', () =>
    Effect.gen(function* () {
      const { app, restart } = yield* begin;
      yield* app.write(one, 'For one');
      yield* app.write(two, 'For two');
      const place = yield* app.place;
      yield* app.chat.choose(place, scribe);
      yield* app.chat.write(place, 'For a new one');
      yield* settle;

      const again = yield* restart(app);
      expect(yield* again.draft(one)).toEqual({
        text: 'For one',
        quotes: [],
        upload: { is: 'idle' },
        standing: { is: 'idle' },
        isReturned: false,
        isAvailable: true,
      });
      expect((yield* again.draft(two)).text).toBe('For two');
      expect((yield* again.draft(ChatId.make('three'))).text).toBe('');
      expect(yield* again.unstarted).toMatchObject({ text: 'For a new one', agent: scribe });
    }).pipe(Effect.scoped),
  );

  it.live('is shown only in the workspace it was written in, also when both hold some', () =>
    Effect.gen(function* () {
      const { app, restart } = yield* begin;
      yield* app.write(one, 'In a');
      yield* app.chat.write(yield* app.place, 'New in a');
      yield* app.choose('b');
      expect((yield* app.draft(one)).text).toBe('');
      yield* app.write(two, 'In b');
      yield* app.chat.write(yield* app.place, 'New in b');
      yield* settle;
      yield* app.chat.write(yield* app.place, '');
      yield* settle;

      const again = yield* restart(app);
      expect((yield* again.place).workspace).toBe('b');
      expect((yield* again.draft(one)).text).toBe('');
      expect((yield* again.draft(two)).text).toBe('In b');
      expect((yield* again.unstarted).text).toBe('');
      yield* again.choose('a');
      expect((yield* again.draft(one)).text).toBe('In a');
      expect((yield* again.draft(two)).text).toBe('');
      expect((yield* again.unstarted).text).toBe('New in a');
    }).pipe(Effect.scoped),
  );

  it.live('goes with a sign-out, also for the same account', () =>
    Effect.gen(function* () {
      const { app, stored } = yield* begin;
      yield* app.write(one, 'Mine');
      expect(yield* stored).toContain('Mine');
      yield* app.signOut;
      expect(yield* stored).toBe('');
      yield* app.signIn(bob);
      expect((yield* app.draft(one)).text).toBe('');
      expect(yield* stored).toBe('');
    }).pipe(Effect.scoped),
  );

  it.live.each([
    ['while the app runs', false],
    ['after a restart', true],
  ] as const)(
    'is hidden once the server ends the session, and back for the same account %s',
    ([, restarts]) =>
      Effect.gen(function* () {
        const { app, restart } = yield* begin;
        yield* app.write(one, 'Mine');
        yield* app.endSession;
        const hidden = { text: '', isAvailable: false };
        expect(yield* app.draft(one)).toMatchObject(hidden);
        // The field can tell late that it was emptied.
        yield* app.write(one, '');
        const later = restarts ? yield* restart(app) : app;
        expect(yield* later.draft(one)).toMatchObject(hidden);
        yield* later.signIn(alice);
        expect(yield* later.draft(one)).toMatchObject({ text: 'Mine', isAvailable: true });
      }).pipe(Effect.scoped),
  );

  it.live('is in the conversation made when the session ended while its chat was started', () =>
    Effect.gen(function* () {
      const { app, server, stored } = yield* begin;
      const answer = yield* Deferred.make<void>();
      server.gate = Deferred.await(answer);
      yield* app.chat.write(yield* app.place, 'Plan it');
      yield* app.chat.start(yield* app.place, scribe);
      yield* settle;
      yield* app.endSession;
      yield* Deferred.succeed(answer, undefined);
      yield* settle;
      expect(yield* stored).toContain('Plan it');
      yield* app.signIn(alice);
      expect(yield* app.draft(ChatId.make('made'))).toMatchObject({
        text: 'Plan it',
        standing: { is: 'idle' },
      });
      expect((yield* app.unstarted).text).toBe('');
      expect(server.sent).toHaveLength(1);
    }).pipe(Effect.scoped),
  );

  it.live('goes when another account signs in after the server ended the session', () =>
    Effect.gen(function* () {
      const { app, stored } = yield* begin;
      yield* app.write(one, 'Mine');
      yield* app.endSession;
      expect(yield* stored).toContain('Mine');
      yield* app.signIn(bob);
      expect((yield* app.draft(one)).text).toBe('');
      expect(yield* stored).toBe('');
    }).pipe(Effect.scoped),
  );
});

describe('a passage quoted', () => {
  it.live(
    'is back with its note over its own draft after a restart, and goes with a sign-out',
    () =>
      Effect.gen(function* () {
        const { app, server, restart, stored } = yield* begin;
        yield* app.write(one, 'Half a thought');
        yield* app.write(two, 'For two');
        yield* app.quote(one, passage);

        const again = yield* restart(app);
        expect(yield* again.draft(one)).toMatchObject({
          text: 'Half a thought',
          quotes: [passage],
        });
        expect(yield* again.draft(two)).toMatchObject({ text: 'For two', quotes: [] });
        yield* again.choose('b');
        expect(yield* again.draft(one)).toMatchObject({ text: '', quotes: [] });
        yield* again.choose('a');
        yield* again.signOut;
        expect(yield* stored).toBe('');
        yield* again.signIn(bob);
        expect(yield* again.draft(one)).toMatchObject({ text: '', quotes: [] });
        expect(server.sent).toEqual([]);
      }).pipe(Effect.scoped),
  );

  it.live('is hidden with its excerpt once the session ends, and back for the same account', () =>
    Effect.gen(function* () {
      const { app } = yield* begin;
      yield* app.quote(one, passage);
      yield* app.endSession;
      expect(yield* app.draft(one)).toMatchObject({ quotes: [], isAvailable: false });
      yield* app.signIn(alice);
      expect(yield* app.draft(one)).toMatchObject({ quotes: [passage], isAvailable: true });
    }).pipe(Effect.scoped),
  );

  it.live('that may have been sent is back after a restart and goes out as the same message', () =>
    Effect.gen(function* () {
      const { app, server, restart } = yield* begin;
      server.gate = Effect.never;
      yield* app.write(one, 'Fix it');
      yield* app.quote(one, passage);
      yield* app.send(one);
      const again = yield* restart(app);
      expect(yield* again.draft(one)).toMatchObject({
        text: 'Fix it',
        quotes: [passage],
        standing: { is: 'unknown', mustCheck: false },
      });
      server.gate = Effect.void;
      yield* again.send(one);
      expect(server.sent[1]).toEqual(server.sent[0]);
      expect(yield* (yield* restart(again)).draft(one)).toMatchObject({ text: '', quotes: [] });
    }).pipe(Effect.scoped),
  );
});

it.effect('text stored by a version without quotes is read as it was', () =>
  Effect.gen(function* () {
    const one = [{ target: 'one', input: { text: 'Mine', quotes: [] }, open: [] }];
    const stored = yield* Schema.encodeEffect(Drafts.StoredMessages)(one);
    expect(JSON.stringify(stored)).not.toContain('quotes');
    expect(yield* Schema.decodeUnknownEffect(Drafts.StoredMessages)(stored)).toEqual(one);
  }),
);

describe('a message that may have been sent', () => {
  it.live('goes out again after a restart with the image it had, which is not uploaded twice', () =>
    Effect.gen(function* () {
      const { app, server, restart, stored } = yield* begin;
      server.reply = 'lost';
      yield* app.write(one, 'Look');
      yield* app.pickImage(one);
      // The copy on the phone goes with the app, so nothing of it is stored.
      expect(yield* stored).not.toContain('file:');
      yield* app.send(one);
      expect(server.sent[0]?.body).toMatchObject({ content: 'Look', attachment_ids: [imageId] });

      const again = yield* restart(app);
      expect(yield* again.draft(one)).toMatchObject({
        text: 'Look',
        image: { id: imageId, name: 'plan.png' },
        standing: { is: 'unknown' },
      });
      server.reply = 'taken';
      yield* again.send(one);
      expect(server.sent).toHaveLength(2);
      expect(server.sent[1]).toEqual(server.sent[0]);
      expect(server.uploads).toBe(1);
    }).pipe(Effect.scoped),
  );

  it.live.each([
    ['its answer was lost', false],
    ['the app ended before its answer', true],
  ] as const)('is back with its warning when %s, and goes out under its first ID', ([, isOpen]) =>
    Effect.gen(function* () {
      const { app, server, restart } = yield* begin;
      server.reply = 'lost';
      if (isOpen) server.gate = Effect.never;
      yield* app.write(one, 'Run it');
      yield* app.send(one);
      // The word that it may have been sent was stored before it went out.
      expect(server.storedThen[0]).toContain(server.sent[0]?.body.submission_id);

      const again = yield* restart(app);
      expect(yield* again.draft(one)).toMatchObject({
        text: 'Run it',
        standing: { is: 'unknown', mustCheck: false, isLastRefused: false },
      });
      server.gate = Effect.void;
      server.reply = 'taken';
      yield* again.send(one);
      expect(server.sent).toHaveLength(2);
      expect(server.sent[1]).toEqual(server.sent[0]);
      expect((yield* again.draft(one)).text).toBe('');
      const last = yield* restart(again);
      expect(yield* last.draft(one)).toMatchObject({ text: '', standing: { is: 'idle' } });
    }).pipe(Effect.scoped),
  );

  it.live('is back before what was typed since when the app ended before its answer', () =>
    Effect.gen(function* () {
      const { app, server, restart } = yield* begin;
      server.gate = Effect.never;
      yield* app.write(one, 'Sent');
      yield* app.send(one);
      yield* app.write(one, 'Newer');
      const again = yield* restart(app);
      expect(yield* again.draft(one)).toMatchObject({
        text: 'Sent\nNewer',
        standing: { is: 'unknown' },
      });
    }).pipe(Effect.scoped),
  );

  it.live('is not left on a phone that could not store that it was sent', () =>
    Effect.gen(function* () {
      const { app, server, storage, stored } = yield* begin;
      yield* app.write(one, 'Run it');
      expect(yield* stored).toContain('Run it');
      storage.isFull = true;
      server.gate = Effect.never;
      yield* app.send(one);
      expect(server.storedThen).toEqual(['']);
    }).pipe(Effect.scoped),
  );

  it.live('goes out changed after a restart only once the person was told to check', () =>
    Effect.gen(function* () {
      const { app, server, restart } = yield* begin;
      server.reply = 'lost';
      yield* app.write(one, 'Run it');
      yield* app.send(one);
      const again = yield* restart(app);
      yield* again.write(one, 'Run it now');
      yield* again.send(one);
      expect(server.sent).toHaveLength(1);
      expect((yield* again.draft(one)).standing).toMatchObject({ is: 'unknown', mustCheck: true });
    }).pipe(Effect.scoped),
  );

  it.live('leaves only what was typed since once its answer comes, in another conversation', () =>
    Effect.gen(function* () {
      const { app, server, restart, stored } = yield* begin;
      let release = () => {};
      server.gate = Effect.promise(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      yield* app.write(one, 'Sent');
      yield* app.send(one);
      yield* app.write(one, 'Newer');
      yield* app.write(two, 'Elsewhere');
      release();
      yield* settle;
      expect(yield* stored).not.toContain('Sent');
      const again = yield* restart(app);
      expect(yield* again.draft(one)).toMatchObject({ text: 'Newer', standing: { is: 'idle' } });
      expect((yield* again.draft(two)).text).toBe('Elsewhere');
    }).pipe(Effect.scoped),
  );
});

it.live('a chat that may have been started still has to be looked for after a restart', () =>
  Effect.gen(function* () {
    const { app, server, restart } = yield* begin;
    server.reply = 'lost';
    const place = yield* app.place;
    yield* app.chat.write(place, 'Plan it');
    yield* app.chat.start(place, scribe);
    yield* settle;
    expect(server.sent).toHaveLength(1);

    const again = yield* restart(app);
    expect(yield* again.unstarted).toMatchObject({
      text: 'Plan it',
      agent: scribe,
      standing: { is: 'unknown' },
    });
    yield* again.chat.start(yield* again.place, scribe);
    yield* settle;
    expect((yield* again.unstarted).standing).toMatchObject({ is: 'unknown', mustCheck: true });
    expect(server.sent).toHaveLength(1);
  }).pipe(Effect.scoped),
);

describe('the text of a conversation that is gone', () => {
  it.live('can be read until the app ends, and is not back after that', () =>
    Effect.gen(function* () {
      const { app, server, restart, stored } = yield* begin;
      yield* app.write(one, 'Half a thought');
      server.chats = ['two'];
      yield* app.open(one);
      expect((yield* app.draft(one)).text).toBe('Half a thought');
      expect(yield* stored).toBe('');
      expect((yield* (yield* restart(app)).draft(one)).text).toBe('');
    }).pipe(Effect.scoped),
  );

  it.live('is not stored again by a failed send, and is once it is changed', () =>
    Effect.gen(function* () {
      const { app, server, stored } = yield* begin;
      yield* app.write(one, 'Half a thought');
      server.chats = ['two'];
      yield* app.open(one);
      server.reply = 'lost';
      yield* app.send(one);
      expect(yield* app.draft(one)).toMatchObject({
        text: 'Half a thought',
        standing: { is: 'unknown' },
      });
      expect(yield* stored).toBe('');
      yield* app.write(one, 'A whole thought');
      expect(yield* stored).toContain('A whole thought');
    }).pipe(Effect.scoped),
  );

  it.live('goes with the next list when no page showed it, and stays for one archived', () =>
    Effect.gen(function* () {
      const { app, server, restart, stored } = yield* begin;
      yield* app.write(one, 'Of one deleted');
      yield* app.write(two, 'Of one archived');
      yield* app.kill;
      server.chats = [];
      server.archived = ['two'];
      const again = yield* restart(app);
      yield* settle;
      expect(yield* stored).not.toContain('Of one deleted');
      expect((yield* again.draft(two)).text).toBe('Of one archived');
      expect(yield* stored).toContain('Of one archived');
    }).pipe(Effect.scoped),
  );
});

it.effect.prop(
  'a message is read back as it was stored, but for an image not uploaded',
  [Writing],
  ([input]) =>
    Effect.gen(function* () {
      const allOf = (input: Writing) => [
        { target: 'one', input, open: [{ key: 'k', input, at: 1 }] },
      ];
      const { image, ...words } = input;
      const kept = image !== undefined && isUploaded(image) ? input : words;
      const stored = yield* Schema.encodeEffect(Drafts.StoredMessages)(allOf(input));
      expect(yield* Schema.decodeUnknownEffect(Drafts.StoredMessages)(stored)).toEqual(allOf(kept));
    }),
);
