/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Deferred, Effect, Layer, Option, Stream, SubscriptionRef } from 'effect';
import type * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import { AgentId } from '../client/agents';
import { type Chat, ChatId } from '../client/chats';
import { parameters } from '../client/parameters';
import { type Answer, clientLayer, json, transportFailure } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import { ActionNotices, layer as noticesLayer } from './action-notices';
import { ChatDrafts, layer as draftsLayer, sendName } from './chat-drafts';
import { layer as transcriptsLayer } from './chat-transcripts';
import { ChatList } from './chats';
import type { EnvironmentKey } from './environment/record';
import { layer, NewChat, startName } from './new-chat';
import { recordsInMemory } from './test-environments';
import { phoneWith, photo, uploadsOver } from './test-photos';
import { WorkspaceChoice, type WorkspaceView } from './workspace';
import type { PlaceId } from './workspace-list';

const imageId = '00000000-0000-4000-8000-0000000000f1';

const owner = (account: string) => ({
  environment: 'e0' as EnvironmentKey,
  account: AccountId.make(account),
  generation: 0,
  signedIn: true,
});
const place: PlaceId = { owner: owner('me'), workspace: WorkspaceId.make('a'), generation: 0 };
const [scribe, other] = [AgentId.make('scribe'), AgentId.make('other')];
const shown = (account: string): WorkspaceView => ({
  status: 'ready',
  owner: owner(account),
  snapshot: Option.some({
    copy: undefined,
    chosen: Option.some({ id: WorkspaceId.make('a') }),
  } as never),
  lost: Option.none(),
  refreshing: false,
  failure: Option.none(),
  behind: false,
});

const create = 'POST /api/chat/sessions';
const send = 'POST /api/chat/sessions/c1/messages';
const remove = 'DELETE /api/chat/sessions/c1';
const made = () =>
  json(201, {
    id: 'c1',
    agent_id: 'scribe',
    title: '',
    status: 'active',
    updated_at: '2026-12-30T09:00:00Z',
  });
const taken = () =>
  json(201, { message_id: 'm1', task_id: 't1', message_created_at: '2026-12-30T09:00:00Z' });
const deleted = () => new Response(null, { status: 204 });

const bodyOf = ({ body }: HttpClientRequest.HttpClientRequest) =>
  body._tag === 'Uint8Array' && body.contentType === 'application/json'
    ? JSON.parse(new TextDecoder().decode(body.body))
    : undefined;
const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

/** The service over a server that answers by method and path, each request held until a test opens the gate. */
const begin = (answers: Readonly<Record<string, Answer>>, phone = phoneWith()) =>
  Effect.gen(function* () {
    const sent: Array<string> = [];
    const bodies: Array<unknown> = [];
    const added: Array<Chat> = [];
    let refreshes = 0;
    const gate = yield* Deferred.make<void>();
    const view = yield* SubscriptionRef.make<WorkspaceView>(shown('me'));
    const choice = Layer.succeed(WorkspaceChoice, {
      view: SubscriptionRef.changes(view),
    } as unknown as WorkspaceChoice['Service']);
    const list = Layer.succeed(ChatList, {
      view: Stream.empty,
      add: (_: PlaceId, chat: Chat) => Effect.sync(() => void added.push(chat)),
      refresh: Effect.sync(() => {
        refreshes += 1;
        return Option.none();
      }),
    } as unknown as ChatList['Service']);
    const client = clientLayer((request) => {
      const name = `${request.method} ${new URL(request.url).pathname}`;
      sent.push(name);
      bodies.push(bodyOf(request));
      return Effect.flatMap(Deferred.await(gate), () => {
        const answered = answers[name]?.(request) ?? json(500, {});
        return Effect.isEffect(answered) ? answered : Effect.succeed(answered);
      });
    });
    const services = yield* Layer.build(
      layer.pipe(
        Layer.provideMerge(draftsLayer),
        Layer.provide(Layer.merge(uploadsOver(phone), transcriptsLayer)),
        Layer.provideMerge(noticesLayer),
        Layer.provide(Layer.mergeAll(choice, list, client, recordsInMemory)),
      ),
    );
    const chat = yield* Effect.provide(NewChat, services);
    const drafts = yield* Effect.provide(ChatDrafts, services);
    const notices = yield* Effect.provide(ActionNotices, services);
    yield* settled;
    const first = <A>(stream: Stream.Stream<A>) =>
      Effect.map(Stream.runHead(stream), Option.getOrThrow);
    return {
      sent,
      bodies,
      added,
      refreshes: () => refreshes,
      chat,
      told: Effect.suspend(() => first(notices.notices)),
      now: Effect.suspend(() => first(chat.view(place))),
      draft: Effect.suspend(() => first(drafts.draft(place, ChatId.make('c1')))),
      outgoing: Effect.suspend(() => first(drafts.outgoing(place, ChatId.make('c1')))),
      open: Effect.andThen(Deferred.succeed(gate, undefined), settled),
      show: (account: string) => Effect.andThen(SubscriptionRef.set(view, shown(account)), settled),
    };
  });

describe('a conversation started', () => {
  it.effect('is made once with its first message, however often Send is tapped', () =>
    Effect.gen(function* () {
      const { sent, bodies, added, chat, now, outgoing, open } = yield* begin({
        [create]: made,
        [send]: taken,
      });
      yield* chat.write(place, 'Run it');
      yield* Effect.all([chat.start(place, scribe), chat.start(place, scribe)], { concurrency: 2 });
      yield* settled;
      yield* chat.start(place, other);
      yield* chat.write(place, 'Changed');
      expect(yield* now).toMatchObject({
        text: 'Run it',
        agent: 'scribe',
        standing: { is: 'running' },
      });

      yield* open;
      yield* TestClock.adjust('5 minutes');
      expect(sent).toEqual([create, send]);
      expect(bodies).toMatchObject([{ agent_id: 'scribe' }, { content: 'Run it' }]);
      expect(added.map(({ id }) => id)).toEqual(['c1']);
      expect(yield* now).toMatchObject({ text: '', standing: { is: 'idle' }, started: 'c1' });
      expect((yield* outgoing).delivered).toMatchObject([{ text: 'Run it' }]);
    }).pipe(Effect.scoped),
  );

  it.effect('asks the server for nothing until it is sent, nor with only space written', () =>
    Effect.gen(function* () {
      const { sent, chat, now, open } = yield* begin({});
      yield* open;
      yield* chat.choose(place, scribe);
      yield* chat.write(place, ' \n');
      yield* chat.start(place, scribe);
      yield* settled;
      expect(sent).toEqual([]);
      expect(yield* now).toMatchObject({ agent: 'scribe', text: ' \n', standing: { is: 'idle' } });
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    ['the reply is lost', transportFailure],
    ['the server failed', () => json(503, {})],
  ] as const)(
    'holds the message with a warning when %s, so sending it again makes no second one',
    ([, answer]) =>
      Effect.gen(function* () {
        const { sent, added, chat, now, draft, told, open } = yield* begin({
          [create]: made,
          [send]: answer,
        });
        yield* chat.write(place, 'Run it');
        yield* chat.start(place, scribe);
        yield* open;
        yield* TestClock.adjust('5 minutes');
        yield* settled;
        expect(sent).toEqual([create, send]);
        expect(added).toHaveLength(1);
        expect(yield* now).toMatchObject({ text: '', started: 'c1' });
        expect(yield* draft).toMatchObject({
          text: 'Run it',
          standing: { is: 'unknown' },
        });
        // No screen shows the sheet, so the conversation tells of its message.
        expect(yield* told).toMatchObject([
          {
            name: sendName,
            target: 'c1',
            ended: { is: 'unknown' },
          },
        ]);
      }).pipe(Effect.scoped),
  );
});

describe('a conversation the server did not make', () => {
  it.effect.each([
    [403, 'not-allowed'],
    [404, 'not-found'],
    [400, 'not-accepted'],
  ] as const)('for a %s keeps the text and says why', ([status, kind]) =>
    Effect.gen(function* () {
      const { sent, refreshes, chat, now, open } = yield* begin({
        [create]: () => json(status, {}),
      });
      yield* chat.write(place, 'Run it');
      yield* chat.start(place, scribe);
      yield* open;
      expect(yield* now).toMatchObject({
        text: 'Run it',
        agent: 'scribe',
        started: undefined,
        standing: { is: 'refused', failure: { kind } },
      });
      expect([sent, refreshes()]).toEqual([[create], 0]);

      yield* chat.choose(place, other);
      expect(yield* now).toMatchObject({
        text: 'Run it',
        agent: 'other',
        standing: { is: 'idle' },
      });
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    ['the connection is lost', true],
    ['no reply comes', false],
  ] as const)(
    'as far as known, because %s, warns, loads the list and tries nothing again',
    ([, breaks]) =>
      Effect.gen(function* () {
        const { sent, refreshes, chat, now, open } = yield* begin({ [create]: transportFailure });
        yield* chat.write(place, 'Run it');
        yield* chat.start(place, scribe);
        yield* settled;
        if (breaks) yield* open;
        yield* TestClock.adjust(parameters.waitLimit);
        yield* TestClock.adjust('5 minutes');
        yield* settled;
        expect(yield* now).toMatchObject({
          text: 'Run it',
          standing: { is: 'unknown' },
        });
        expect([sent, refreshes()]).toEqual([[create], 1]);
        yield* chat.choose(place, other);
        expect(yield* now).toMatchObject({ standing: { is: 'unknown' } });
      }).pipe(Effect.scoped),
  );
});

it.effect('a conversation that may have been made is started again only once checked for', () =>
  Effect.gen(function* () {
    let asked = 0;
    const { sent, chat, now, open } = yield* begin({
      [create]: (request) => {
        asked += 1;
        return asked === 1 ? transportFailure(request) : made();
      },
      [send]: taken,
    });
    yield* open;
    yield* chat.write(place, 'Run it');
    yield* chat.start(place, scribe);
    yield* settled;
    yield* chat.start(place, scribe);
    yield* settled;
    expect(sent).toEqual([create]);
    expect(yield* now).toMatchObject({
      text: 'Run it',
      standing: { is: 'unknown', mustCheck: true },
    });

    yield* chat.startChecked(place, scribe);
    yield* settled;
    expect(sent).toEqual([create, create, send]);
    expect(yield* now).toMatchObject({ text: '', standing: { is: 'idle' }, started: 'c1' });
  }).pipe(Effect.scoped),
);

describe('a conversation whose first message was refused', () => {
  it.effect.each([
    ['', deleted],
    [', also when it was gone already', () => json(404, {})],
  ] as const)('is deleted again and the text kept with the reason%s', ([, answer]) =>
    Effect.gen(function* () {
      const { sent, added, chat, now, draft, told, open } = yield* begin({
        [create]: made,
        [send]: () => json(409, {}),
        [remove]: answer,
      });
      yield* chat.write(place, 'Run it');
      yield* chat.start(place, scribe);
      yield* open;
      expect(sent).toEqual([create, send, remove]);
      expect(added).toEqual([]);
      expect(yield* now).toMatchObject({
        text: 'Run it',
        started: undefined,
        standing: { is: 'refused', failure: { kind: 'not-accepted' } },
      });
      expect((yield* draft).text).toBe('');
      // One notice, of the start: the conversation is gone.
      expect(yield* told).toMatchObject([{ name: startName, ended: { is: 'refused' } }]);
    }).pipe(Effect.scoped),
  );

  it.effect('counts as started when it cannot be deleted, with the text in it', () =>
    Effect.gen(function* () {
      const { sent, added, chat, now, draft, open } = yield* begin({
        [create]: made,
        [send]: () => json(409, {}),
        [remove]: () => json(503, {}),
      });
      yield* chat.write(place, 'Run it');
      yield* chat.start(place, scribe);
      yield* open;
      yield* TestClock.adjust('5 seconds');
      yield* settled;
      expect(sent).toEqual([create, send, remove, remove, remove]);
      expect(added).toHaveLength(1);
      expect(yield* now).toMatchObject({ text: '', started: 'c1' });
      expect((yield* draft).text).toBe('Run it');
    }).pipe(Effect.scoped),
  );
});

it.effect(
  'what is written is hidden from another account, and a start it left may have been made',
  () =>
    Effect.gen(function* () {
      const { sent, chat, now, open, show } = yield* begin({ [create]: () => json(503, {}) });
      yield* chat.write(place, 'Private');
      yield* chat.start(place, scribe);
      yield* settled;
      yield* show('other');
      expect(yield* now).toEqual({
        text: '',
        upload: { is: 'idle' },
        standing: { is: 'idle' },
        started: undefined,
        isAvailable: false,
      });
      yield* show('me');
      yield* open;
      expect(yield* now).toMatchObject({ text: 'Private', standing: { is: 'unknown' } });
      expect(sent).toEqual([create]);
    }).pipe(Effect.scoped),
);

it.effect(
  'asks nothing more of the server once the account left while the first message was sent',
  () =>
    Effect.gen(function* () {
      const answer = yield* Deferred.make<void>();
      const { sent, added, chat, open, show } = yield* begin({
        [create]: made,
        [send]: () => Effect.as(Deferred.await(answer), json(409, {})),
        [remove]: deleted,
      });
      yield* chat.write(place, 'Run it');
      yield* chat.start(place, scribe);
      yield* open;
      expect(sent).toEqual([create, send]);
      yield* show('other');
      yield* Deferred.succeed(answer, undefined);
      yield* settled;
      expect([sent, added]).toEqual([[create, send], []]);
    }).pipe(Effect.scoped),
);

it.effect('what is written for a new chat stays in its workspace', () =>
  Effect.gen(function* () {
    const { sent, chat, now, open } = yield* begin({ [create]: made, [send]: taken });
    yield* open;
    const beta: PlaceId = { ...place, workspace: WorkspaceId.make('b') };
    yield* chat.write(place, 'For Acme only');
    const inBeta = yield* Effect.map(Stream.runHead(chat.view(beta)), Option.getOrThrow);
    expect(inBeta).toMatchObject({ text: '', standing: { is: 'idle' } });
    expect(inBeta.agent).toBeUndefined();
    yield* chat.start(beta, other);
    yield* settled;
    expect(sent).toEqual([]);
    expect((yield* now).text).toBe('For Acme only');
  }).pipe(Effect.scoped),
);

describe('a conversation started with an image', () => {
  const upload = 'POST /api/upload-file';
  const file = () => json(200, { id: imageId, filename: 'plan.png', content_type: 'image/png' });
  const withImage = (answers: Readonly<Record<string, Answer>>) =>
    Effect.gen(function* () {
      const app = yield* begin(answers, phoneWith(photo));
      yield* app.chat.write(place, 'Look');
      yield* app.chat.pickImage(place);
      yield* settled;
      return app;
    });

  it.effect('is made once the server has the image, which its first message holds', () =>
    Effect.gen(function* () {
      const { chat, sent, bodies, open } = yield* withImage({
        [upload]: file,
        [create]: made,
        [send]: () => json(201, { message_id: 'm1', attachment_ids: [imageId] }),
      });
      yield* Effect.all([chat.start(place, scribe), chat.start(place, scribe)], { concurrency: 2 });
      yield* settled;
      expect(sent).toEqual([upload]);
      yield* open;
      yield* settled;
      expect(sent).toEqual([upload, create, send]);
      expect(bodies[2]).toMatchObject({ content: 'Look', attachment_ids: [imageId] });
    }).pipe(Effect.scoped),
  );

  it.effect('is not made when the upload fails or is cancelled, and keeps text and image', () =>
    Effect.gen(function* () {
      const { chat, sent, open, now, told } = yield* withImage({
        [upload]: () => json(413, {}),
      });
      yield* chat.start(place, scribe);
      yield* settled;
      yield* chat.cancelUpload(place);
      yield* settled;
      expect(yield* now).toMatchObject({ text: 'Look', upload: { is: 'cancelled' } });
      yield* open;
      yield* chat.start(place, scribe);
      yield* settled;
      expect(sent).toEqual([upload, upload]);
      expect(yield* now).toMatchObject({
        text: 'Look',
        image: { uri: photo.uri },
        upload: { is: 'failed' },
        standing: { is: 'idle' },
      });
      // Its sheet was left, so a notice tells.
      expect(yield* told).toMatchObject([{ name: startName, ended: { is: 'refused' } }]);
    }).pipe(Effect.scoped),
  );

  it.effect('whose first message is refused keeps the image for the next try', () =>
    Effect.gen(function* () {
      const { chat, sent, open, now } = yield* withImage({
        [upload]: file,
        [create]: made,
        [send]: () => json(409, {}),
        [remove]: deleted,
      });
      yield* open;
      yield* chat.start(place, scribe);
      yield* settled;
      expect(yield* now).toMatchObject({
        text: 'Look',
        image: { id: imageId },
        standing: { is: 'refused' },
      });
      yield* chat.start(place, scribe);
      yield* settled;
      expect(sent.filter((name) => name === upload)).toHaveLength(1);
    }).pipe(Effect.scoped),
  );
});
