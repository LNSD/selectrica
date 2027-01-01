/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Deferred, Duration, Effect, Layer, Option, Stream, SubscriptionRef } from 'effect';
import type * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import { ChatId } from '../client/chats';
import { parameters } from '../client/parameters';
import { TaskId } from '../client/tasks';
import { type Answer, clientLayer, json, transportFailure } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import { layer as noticesLayer } from './action-notices';
import { ChatDrafts, layer, type Standing } from './chat-drafts';
import { contentOf, type Quote } from './chat-quotes';
import { type KeptMessage, layer as transcriptsLayer } from './chat-transcripts';
import { ChatList } from './chats';
import type { EnvironmentKey } from './environment/record';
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
const one = ChatId.make('one');
const two = ChatId.make('two');
const shown = (account: string): WorkspaceView => ({
  status: 'ready',
  owner: owner(account),
  snapshot: Option.none(),
  lost: Option.none(),
  refreshing: false,
  failure: Option.none(),
  behind: false,
});

const taken = () =>
  json(201, { message_id: 'm1', task_id: 't1', message_created_at: '2026-12-30T09:00:00Z' });
const bodyOf = ({ body }: HttpClientRequest.HttpClientRequest) =>
  body._tag === 'Uint8Array' && body.contentType === 'application/json'
    ? JSON.parse(new TextDecoder().decode(body.body))
    : undefined;
const answered = (id: string, text: string): KeptMessage => ({
  id,
  from: 'person',
  form: 'message',
  failure: undefined,
  stopped: undefined,
  text,
  at: 0,
  files: [],
});
/** The server stopped the work before the agent had written anything. */
const handsBack = (id: string, content: string) => () =>
  json(200, {
    status: 'cancelled',
    cancelled_chat_message: { message_id: id, content, restore_to_input: true },
  });
/** What the history says after the work ended, of every message alike. */
const endedWith = (standing: Standing = 'gone') => ({ task: undefined, standing: () => standing });
const settled = Effect.repeat(Effect.yieldNow, { times: 50 });

const noList = Layer.succeed(ChatList, { view: Stream.empty } as unknown as ChatList['Service']);

/** The service over a server that answers each send with `answer`, which a test holds until it opens `gate`. */
const start = (answer: Answer, phone = phoneWith()) =>
  Effect.gen(function* () {
    const sent: Array<{ readonly path: string; readonly body: Record<string, unknown> }> = [];
    const gate = yield* Deferred.make<void>();
    const view = yield* SubscriptionRef.make<WorkspaceView>(shown('me'));
    const choice = Layer.succeed(WorkspaceChoice, {
      view: SubscriptionRef.changes(view),
    } as unknown as WorkspaceChoice['Service']);
    const client = clientLayer((request) => {
      sent.push({ path: new URL(request.url).pathname, body: bodyOf(request) });
      return Effect.flatMap(Deferred.await(gate), () => {
        const answered = answer(request);
        return Effect.isEffect(answered) ? answered : Effect.succeed(answered);
      });
    });
    const services = yield* Layer.build(
      layer.pipe(
        Layer.provide(Layer.merge(uploadsOver(phone), transcriptsLayer)),
        Layer.provideMerge(noticesLayer),
        Layer.provide(Layer.mergeAll(choice, client, recordsInMemory, noList)),
      ),
    );
    const service = yield* Effect.provide(ChatDrafts, services);

    const drafts = {
      ...service,
      send: (...of: Parameters<typeof service.send>) =>
        Effect.andThen(service.send(...of), settled),
    };
    yield* settled;
    const first = <A>(stream: Stream.Stream<A>) =>
      Effect.map(Stream.runHead(stream), Option.getOrThrow);
    return {
      sent,
      drafts,
      end: (id: ChatId, text: string) => service.sendFirst(place, id, { text }),
      draft: (id: ChatId) => first(drafts.draft(place, id)),
      outgoing: (id: ChatId) => first(drafts.outgoing(place, id)),
      open: Effect.andThen(Deferred.succeed(gate, undefined), settled),
      show: (account: string) => Effect.andThen(SubscriptionRef.set(view, shown(account)), settled),
    };
  });

describe('a message sent', () => {
  it.effect(
    'goes out once as it was typed, however often Send is tapped, and is then delivered',
    () =>
      Effect.gen(function* () {
        const { sent, drafts, draft, outgoing, open } = yield* start(taken);
        yield* drafts.write(place, one, ' Run it\n');
        yield* Effect.all([drafts.send(place, one), drafts.send(place, one)], { concurrency: 2 });
        yield* drafts.write(place, one, 'Next');
        yield* drafts.send(place, one);
        yield* settled;

        expect((yield* outgoing(one)).sending).toMatchObject({ value: { text: ' Run it\n' } });
        expect(yield* draft(one)).toMatchObject({
          text: 'Next',
          standing: { is: 'running' },
          isReturned: false,
        });

        yield* open;
        expect(sent).toEqual([
          {
            path: '/api/chat/sessions/one/messages',
            body: {
              content: ' Run it\n',
              submission_id: expect.stringMatching(
                /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-8[\da-f]{3}-[\da-f]{12}$/,
              ),
            },
          },
        ]);
        expect(yield* outgoing(one)).toMatchObject({
          sending: Option.none(),
          delivered: [{ id: 'm1', from: 'person', text: ' Run it\n' }],
        });

        yield* drafts.settle(place, one, { known: new Set(['m1']), turns: [] });
        expect((yield* outgoing(one)).delivered).toEqual([]);
      }).pipe(Effect.scoped),
  );

  it.effect('is delivered also when the server takes it just before the wait limit', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, outgoing, open } = yield* start(taken);
      yield* drafts.write(place, one, 'Run it');
      yield* drafts.send(place, one);
      yield* settled;
      yield* TestClock.adjust(Duration.subtract(parameters.waitLimit, Duration.seconds(1)));
      yield* open;
      expect(yield* draft(one)).toEqual({
        text: '',
        quotes: [],
        upload: { is: 'idle' },
        standing: { is: 'idle' },
        isReturned: false,
        isAvailable: true,
      });
      expect((yield* outgoing(one)).delivered).toMatchObject([{ id: 'm1', text: 'Run it' }]);
      expect(sent).toHaveLength(1);
    }).pipe(Effect.scoped),
  );

  it.effect('has an ID of its own each time, so the same words can be sent again', () =>
    Effect.gen(function* () {
      const { sent, drafts, open } = yield* start(taken);
      yield* open;
      for (let n = 0; n < 2; n += 1) {
        yield* drafts.write(place, one, 'Continue');
        yield* drafts.send(place, one);
        yield* settled;
      }
      expect(new Set(sent.map(({ body }) => body.submission_id)).size).toBe(2);
    }).pipe(Effect.scoped),
  );

  it.effect('is none when nothing but space is written', () =>
    Effect.gen(function* () {
      const { sent, drafts, open } = yield* start(taken);
      yield* open;
      yield* drafts.write(place, one, ' \n ');
      yield* drafts.send(place, one);
      yield* settled;
      expect(sent).toEqual([]);
    }).pipe(Effect.scoped),
  );
});

describe('a message that was not confirmed', () => {
  it.effect.each([
    ['a refusal by role', 403, 'not-allowed', 'refused'],
    ['a conversation that is gone', 404, 'not-found', 'refused'],
    ['an agent that cannot run', 409, 'not-accepted', 'refused'],
    ['too many requests', 429, 'too-many-requests', 'refused'],
    ['a request that timed out on the way', 408, 'took-too-long', 'unknown'],
    ['a failure of the server', 503, 'server-problem', 'unknown'],
    ['a reply that says nothing of it', 200, 'unreadable', 'unknown'],
  ] as const)('after %s is back in the field and is not sent again', ([, status, kind, is]) =>
    Effect.gen(function* () {
      const { sent, drafts, draft, outgoing, open } = yield* start(() => json(status, {}));
      yield* drafts.write(place, one, 'Run it');
      yield* drafts.send(place, one);
      yield* open;
      yield* TestClock.adjust('5 minutes');
      yield* settled;
      expect(yield* draft(one)).toMatchObject({
        text: 'Run it',
        standing: { is, failure: { kind } },
      });
      expect(yield* outgoing(one)).toMatchObject({ sending: Option.none(), delivered: [] });
      expect(sent).toHaveLength(1);
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    ['the connection is lost', true],
    ['no reply comes', false],
  ] as const)('because %s may have been sent, and is not sent again', ([, breaks]) =>
    Effect.gen(function* () {
      const { sent, drafts, draft, open } = yield* start(transportFailure);
      yield* drafts.write(place, one, 'Run it');
      yield* drafts.send(place, one);
      yield* settled;
      if (breaks) yield* open;
      yield* TestClock.adjust(parameters.waitLimit);
      yield* TestClock.adjust('5 minutes');
      yield* settled;
      expect(yield* draft(one)).toMatchObject({
        text: 'Run it',
        standing: { is: 'unknown' },
      });
      expect(sent).toHaveLength(1);
    }).pipe(Effect.scoped),
  );

  it.effect(
    'goes before what was typed meanwhile, and stays uncertain also when the field tells late that it was emptied',
    () =>
      Effect.gen(function* () {
        const { drafts, draft, open } = yield* start(() => json(503, {}));
        yield* drafts.write(place, one, 'First');
        yield* drafts.send(place, one);
        yield* drafts.write(place, one, 'Second');
        yield* open;
        expect((yield* draft(one)).text).toBe('First\nSecond');
        yield* drafts.write(place, one, '');
        yield* drafts.write(place, one, 'First\nSecond');
        expect(yield* draft(one)).toMatchObject({
          text: 'First\nSecond',
          standing: { is: 'unknown', mustCheck: false },
        });
      }).pipe(Effect.scoped),
  );
});

describe('a message that may have been sent', () => {
  /** Its answer is lost, then each next one is taken. */
  const lostOnce = () => {
    let sends = 0;
    return start((request) => {
      sends += 1;
      return sends === 1 ? transportFailure(request) : taken();
    });
  };

  it.effect('goes out again unchanged under its first ID, by which the server knows it', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, outgoing, open } = yield* lostOnce();
      yield* open;
      yield* drafts.write(place, one, 'Run it');
      yield* drafts.send(place, one);
      yield* drafts.send(place, one);
      expect(sent).toHaveLength(2);
      expect(sent[1]).toEqual(sent[0]);
      expect(yield* draft(one)).toMatchObject({ text: '', standing: { is: 'idle' } });
      expect((yield* outgoing(one)).delivered).toHaveLength(1);
    }).pipe(Effect.scoped),
  );

  // The server refuses a known ID with the other choice. Here the message itself waits, its answer lost.
  it.effect('goes out again to the reply it was for, also once it waits', () =>
    Effect.gen(function* () {
      const { sent, drafts, open } = yield* lostOnce();
      yield* open;
      yield* drafts.write(place, one, 'Run it');
      yield* drafts.send(place, one, { steer: true });
      const turn = { task_id: TaskId.make('t7'), message_id: 'w1', content: 'Run it' };
      yield* drafts.settle(place, one, { known: new Set(), turns: [turn] });
      yield* drafts.send(place, one, { steer: false });
      expect(sent[0]?.body.steer).toBe(true);
      expect(sent[1]).toEqual(sent[0]);
    }).pipe(Effect.scoped),
  );

  it.effect('goes out changed only once the person was told to check, as another message', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, open } = yield* lostOnce();
      yield* open;
      yield* drafts.write(place, one, 'Run it');
      yield* drafts.send(place, one);
      yield* drafts.write(place, one, 'Run it now');
      yield* drafts.send(place, one);
      expect(sent).toHaveLength(1);
      expect(yield* draft(one)).toMatchObject({
        text: 'Run it now',
        standing: { is: 'unknown', mustCheck: true },
      });

      yield* drafts.sendChecked(place, one);
      yield* settled;
      expect(sent.map(({ body }) => body.content)).toEqual(['Run it', 'Run it now']);
      expect(sent[1]?.body.submission_id).not.toBe(sent[0]?.body.submission_id);
    }).pipe(Effect.scoped),
  );

  it.effect('leaves the field alone, without what was typed since, once the person found it', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, open } = yield* start(transportFailure);
      yield* drafts.write(place, one, 'First');
      yield* drafts.send(place, one);
      yield* drafts.write(place, one, 'Second');
      yield* open;
      yield* drafts.confirm(place, one);
      expect(yield* draft(one)).toMatchObject({ text: 'Second', standing: { is: 'settled' } });
      expect(sent).toHaveLength(1);
    }).pipe(Effect.scoped),
  );

  it.effect('goes out under its first ID when the person takes back that they found it', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, open } = yield* start(transportFailure);
      yield* open;
      yield* drafts.write(place, one, 'Run it');
      yield* drafts.send(place, one);
      yield* drafts.confirm(place, one);
      expect(yield* draft(one)).toMatchObject({ text: '', standing: { is: 'settled' } });
      yield* drafts.undoConfirm(place, one);
      expect(yield* draft(one)).toMatchObject({ text: 'Run it', standing: { is: 'unknown' } });
      yield* drafts.send(place, one);
      expect(sent).toHaveLength(2);
      expect(sent[1]?.body).toEqual(sent[0]?.body);
    }).pipe(Effect.scoped),
  );
});

it.effect('a late acknowledgement leaves what was typed since, also the same words again', () =>
  Effect.gen(function* () {
    const { drafts, draft, outgoing, open } = yield* start(taken);
    yield* drafts.write(place, one, 'Continue');
    yield* drafts.send(place, one);
    yield* drafts.write(place, one, 'Continue');
    yield* drafts.write(place, two, 'For two');
    yield* open;
    expect((yield* draft(one)).text).toBe('Continue');
    expect((yield* draft(two)).text).toBe('For two');
    expect((yield* outgoing(one)).delivered).toHaveLength(1);
    expect((yield* outgoing(two)).delivered).toEqual([]);
  }).pipe(Effect.scoped),
);

describe('the end of a first message', () => {
  it.effect.each([
    ['taken', taken, { is: 'saved' }],
    ['refused', () => json(409, {}), { is: 'refused' }],
    ['lost', transportFailure, { is: 'unknown' }],
  ] as const)('that was %s is given to who asked for it', ([, answer, expected]) =>
    Effect.gen(function* () {
      const { end, open } = yield* start(answer);
      yield* open;
      expect(yield* end(one, 'Run it')).toMatchObject(expected);
    }).pipe(Effect.scoped),
  );

  it.effect('is that nothing was sent when the account left before it', () =>
    Effect.gen(function* () {
      const { sent, end, open, show } = yield* start(taken);
      yield* open;
      yield* show('other');
      expect(yield* end(one, 'Run it')).toEqual({ is: 'nothing' });
      expect(sent).toEqual([]);
    }).pipe(Effect.scoped),
  );
});

describe('what is written', () => {
  it.effect('stays with its conversation, also when a send of another ends', () =>
    Effect.gen(function* () {
      const { drafts, draft, outgoing, open } = yield* start(() => json(409, {}));
      yield* drafts.write(place, one, 'For one');
      yield* drafts.write(place, two, 'For two');
      yield* drafts.send(place, one);
      yield* open;
      expect(yield* draft(one)).toMatchObject({ text: 'For one' });
      expect(yield* draft(two)).toEqual({
        text: 'For two',
        quotes: [],
        upload: { is: 'idle' },
        standing: { is: 'idle' },
        isReturned: false,
        isAvailable: true,
      });
      expect((yield* outgoing(two)).sends).toBe(0);
    }).pipe(Effect.scoped),
  );

  it.effect('is hidden from another account, and a send its account left may have been sent', () =>
    Effect.gen(function* () {
      const { drafts, draft, outgoing, open, show } = yield* start(() => json(503, {}));
      yield* drafts.write(place, two, 'Unsent');
      yield* drafts.write(place, one, 'On its way');
      yield* drafts.send(place, one);
      yield* settled;
      yield* show('other');
      const hidden = { text: '', standing: { is: 'idle' }, isAvailable: false };
      expect(yield* draft(one)).toMatchObject(hidden);
      expect(yield* draft(two)).toMatchObject(hidden);
      yield* show('me');
      yield* open;
      expect(yield* draft(one)).toMatchObject({ text: 'On its way', standing: { is: 'unknown' } });
      expect(yield* draft(two)).toMatchObject({ text: 'Unsent', standing: { is: 'idle' } });
      expect((yield* outgoing(one)).sending).toEqual(Option.none());
    }).pipe(Effect.scoped),
  );
});

describe('a message that waits', () => {
  const turn = { task_id: TaskId.make('t7'), message_id: 'w1', content: 'Run it' };
  const waits = { known: new Set<string>(), turns: [turn] };

  it.effect('is not overtaken by one that was to go into the reply', () =>
    Effect.gen(function* () {
      const { sent, drafts, open } = yield* start(taken);
      yield* open;
      yield* drafts.write(place, one, 'First');
      yield* drafts.send(place, one, { steer: true });
      yield* drafts.settle(place, one, waits);
      yield* drafts.write(place, one, 'Second');
      yield* drafts.send(place, one, { steer: true });
      expect(sent.map(({ body }) => body.steer)).toEqual([true, undefined]);
    }).pipe(Effect.scoped),
  );

  it.effect('stays when it was sent while the conversation was read', () =>
    Effect.gen(function* () {
      const { drafts, outgoing, open } = yield* start(() =>
        json(201, { message_id: 'w2', task_id: 't8', queued: true }),
      );
      yield* open;
      yield* drafts.write(place, one, 'Second');
      yield* drafts.send(place, one);
      yield* drafts.settle(place, one, waits);
      expect((yield* outgoing(one)).waiting.map(({ id }) => id)).toEqual(['w1', 'w2']);
      yield* drafts.settle(place, one, { ...waits, known: new Set(['w1', 'w2']) });
      expect((yield* outgoing(one)).waiting.map(({ id }) => id)).toEqual(['w1']);
    }).pipe(Effect.scoped),
  );

  // Its text may be in the field too, as a send whose answer was lost. Under its first ID the server would answer as if
  // it still had the message.
  it.effect('leaves such a text in the field as a new message once it is removed', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, open } = yield* start((request) =>
        request.url.includes('/cancel') ? json(200, {}) : transportFailure(request),
      );
      yield* open;
      yield* drafts.write(place, one, 'Run it');
      yield* drafts.send(place, one);
      yield* drafts.settle(place, one, waits);
      yield* drafts.takeOut(place, one, 'w1', 'remove');
      yield* settled;
      expect(yield* draft(one)).toMatchObject({ text: 'Run it', standing: { is: 'idle' } });
      yield* drafts.send(place, one);
      const [first, , again] = sent;
      expect(again?.body.submission_id).not.toBe(first?.body.submission_id);
    }).pipe(Effect.scoped),
  );

  it.effect('is a new message also when the person takes back that they found it', () =>
    Effect.gen(function* () {
      const { drafts, draft, open } = yield* start((request) =>
        request.url.includes('/cancel') ? json(200, {}) : transportFailure(request),
      );
      yield* open;
      yield* drafts.write(place, one, 'Run it');
      yield* drafts.send(place, one);
      yield* drafts.settle(place, one, waits);
      yield* drafts.confirm(place, one);
      yield* drafts.takeOut(place, one, 'w1', 'remove');
      yield* settled;
      yield* drafts.undoConfirm(place, one);
      expect(yield* draft(one)).toMatchObject({ text: 'Run it', standing: { is: 'idle' } });
    }).pipe(Effect.scoped),
  );
});

describe('a passage quoted', () => {
  const passage: Quote = {
    id: 'r1 0 Both wait.',
    excerpt: 'Both wait.',
    isCode: false,
    note: '',
    source: { message: 'r1', block: 0, at: 1 },
  };
  const noted = { ...passage, note: 'Why?' };
  const words = '> Both wait.\n\nWhy?\n\n---\n\nFix it';

  it.effect('joins the draft of its own conversation once, and sends nothing by itself', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, open } = yield* start(taken);
      yield* open;
      yield* drafts.write(place, one, 'Half a tho');
      yield* drafts.write(place, two, 'For two');
      yield* drafts.quote(place, one, passage);
      yield* drafts.quote(place, one, passage);
      yield* drafts.write(place, one, 'Half a thought');
      yield* settled;
      expect(yield* draft(one)).toMatchObject({ text: 'Half a thought', quotes: [passage] });
      expect(yield* draft(two)).toMatchObject({ text: 'For two', quotes: [] });
      yield* drafts.removeQuote(place, one, passage.id);
      expect(yield* draft(one)).toMatchObject({ text: 'Half a thought', quotes: [] });
      expect(sent).toEqual([]);
    }).pipe(Effect.scoped),
  );

  it.effect('waits for its note, then goes out apart from the new words and leaves the field', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, outgoing, open } = yield* start(taken);
      yield* open;
      yield* drafts.write(place, one, 'Fix it');
      yield* drafts.quote(place, one, passage);
      yield* drafts.quote(place, two, passage);
      yield* drafts.send(place, one);
      expect(sent).toEqual([]);
      yield* drafts.noteQuote(place, one, passage.id, 'Why?');
      yield* drafts.send(place, one);
      expect(sent.map(({ path, body }) => [path, body.content])).toEqual([
        ['/api/chat/sessions/one/messages', words],
      ]);
      expect((yield* outgoing(one)).delivered).toMatchObject([{ text: words }]);
      expect(yield* draft(one)).toMatchObject({ text: '', quotes: [] });
      expect(yield* draft(two)).toMatchObject({ quotes: [passage] });
    }).pipe(Effect.scoped),
  );

  it.effect(
    'is back with its note after a lost answer, and goes out unchanged under its first ID',
    () =>
      Effect.gen(function* () {
        let sends = 0;
        const { sent, drafts, draft, open } = yield* start((request) => {
          sends += 1;
          return sends === 1 ? transportFailure(request) : taken();
        });
        yield* open;
        yield* drafts.write(place, one, 'Fix it');
        yield* drafts.quote(place, one, noted);
        yield* drafts.send(place, one);
        expect(yield* draft(one)).toMatchObject({
          text: 'Fix it',
          quotes: [noted],
          standing: { is: 'unknown', mustCheck: false },
        });
        expect(yield* draft(two)).toMatchObject({ text: '', quotes: [] });
        // Another note is another message, which the person must check for first.
        yield* drafts.noteQuote(place, one, passage.id, 'How?');
        yield* drafts.send(place, one);
        expect(sent).toHaveLength(1);
        yield* drafts.noteQuote(place, one, passage.id, 'Why?');
        yield* drafts.send(place, one);
        expect(sent[1]).toEqual(sent[0]);
        expect(yield* draft(one)).toMatchObject({ text: '', quotes: [] });
      }).pipe(Effect.scoped),
  );

  it.effect('leaves with the message the person found, but for one added since', () =>
    Effect.gen(function* () {
      const { drafts, draft, open } = yield* start(transportFailure);
      const later = { ...noted, id: 'r2 0 Later.', excerpt: 'Later.' };
      yield* open;
      yield* drafts.write(place, one, 'Fix it');
      yield* drafts.quote(place, one, noted);
      yield* drafts.send(place, one);
      yield* drafts.quote(place, one, later);
      yield* drafts.write(place, one, 'Fix it\nNext');
      yield* drafts.confirm(place, one);
      expect(yield* draft(one)).toMatchObject({ text: 'Next', quotes: [later] });
    }).pipe(Effect.scoped),
  );

  it.effect('comes back as a quote when Stop hands its message back', () =>
    Effect.gen(function* () {
      const { drafts, draft, open } = yield* start(handsBack('m1', words));
      yield* open;
      yield* drafts.write(place, one, 'Next');
      yield* drafts.stop(place, one, {
        task: TaskId.make('t1'),
        answers: [answered('m1', words)],
      });
      yield* settled;
      const back = yield* draft(one);
      expect(back).toMatchObject({
        text: 'Fix it\nNext',
        quotes: [{ excerpt: 'Both wait.', isCode: false, note: 'Why?' }],
        isReturned: true,
      });
      expect(contentOf(back)).toBe(`${words}\nNext`);
    }).pipe(Effect.scoped),
  );

  it.effect('is put back once from a message sent before, however often that is asked', () =>
    Effect.gen(function* () {
      const { drafts, draft } = yield* start(taken);
      yield* drafts.write(place, one, 'Next');
      yield* drafts.writeAgain(place, one, words);
      yield* drafts.writeAgain(place, one, words);
      expect(yield* draft(one)).toMatchObject({
        text: 'Fix it\nNext',
        quotes: [{ excerpt: 'Both wait.', note: 'Why?' }],
      });
    }).pipe(Effect.scoped),
  );
});

describe('a reply stopped', () => {
  const run = { task: TaskId.make('t1'), answers: [answered('m1', 'Run it')] };

  it.effect.each([
    ['an empty field', '', 'Run it'],
    ['a field before what was typed since', 'And then?', 'Run it\nAnd then?'],
  ] as const)('before it began puts the message back once in %s', ([, typed, expected]) =>
    Effect.gen(function* () {
      //* Given
      const { sent, drafts, draft, outgoing, open } = yield* start(handsBack('m1', 'Run it'));
      yield* drafts.stop(place, one, run);
      yield* drafts.write(place, one, typed);

      //* When
      yield* open;
      yield* drafts.endStop(place, one, endedWith());

      //* Then
      expect(yield* draft(one)).toMatchObject({ text: expected, isReturned: true });
      expect((yield* outgoing(one)).stop).toEqual(Option.none());
      expect(sent.map(({ path }) => path)).toEqual(['/api/tasks/t1/cancel']);
    }).pipe(Effect.scoped),
  );

  it.effect('is asked for once, however often Stop is tapped until the history was read', () =>
    Effect.gen(function* () {
      const { sent, drafts, outgoing, open } = yield* start(() => json(200, {}));
      yield* Effect.all([drafts.stop(place, one, run), drafts.stop(place, one, run)], {
        concurrency: 2,
      });
      yield* settled;
      expect((yield* outgoing(one)).stop).toMatchObject({ value: { state: { status: 'asked' } } });
      yield* open;
      yield* drafts.stop(place, one, run);
      yield* settled;
      expect((yield* outgoing(one)).stop).toMatchObject({ value: { state: { status: 'taken' } } });
      expect(sent).toHaveLength(1);
    }).pipe(Effect.scoped),
  );

  it.effect('during its text leaves the field and the message as they are', () =>
    Effect.gen(function* () {
      const { drafts, draft, open } = yield* start(() => json(200, { status: 'cancelled' }));
      yield* drafts.stop(place, one, run);
      yield* open;
      yield* drafts.endStop(place, one, endedWith('answered'));
      expect(yield* draft(one)).toMatchObject({ text: '', isReturned: false, isAvailable: true });
    }).pipe(Effect.scoped),
  );

  it.effect(
    'puts back a message the server deleted when the reply that hands it back is lost',
    () =>
      Effect.gen(function* () {
        //* Given
        const { drafts, draft, outgoing, open } = yield* start(transportFailure);
        yield* drafts.stop(place, one, run);
        yield* open;
        expect((yield* outgoing(one)).stop).toMatchObject({
          value: { state: { status: 'failed', failure: { kind: 'unreachable' } } },
        });

        //* When the work still runs, then has ended
        yield* drafts.endStop(place, one, { ...endedWith(), task: TaskId.make('t1') });
        expect((yield* draft(one)).text).toBe('');
        yield* drafts.endStop(place, one, endedWith());

        //* Then
        expect(yield* draft(one)).toMatchObject({ text: 'Run it', isReturned: true });
        expect((yield* outgoing(one)).stop).toEqual(Option.none());
      }).pipe(Effect.scoped),
  );

  it.effect(
    'puts a message back once when the history tells of the end before the reply does',
    () =>
      Effect.gen(function* () {
        const { drafts, draft, outgoing, open } = yield* start(handsBack('m1', 'Run it'));
        yield* drafts.stop(place, one, run);
        yield* drafts.endStop(place, one, endedWith());
        expect((yield* draft(one)).text).toBe('Run it');
        yield* open;
        expect((yield* draft(one)).text).toBe('Run it');
        expect((yield* outgoing(one)).stop).toEqual(Option.none());
      }).pipe(Effect.scoped),
  );

  it.effect('puts a message back that the server still had without a reply as the work ended', () =>
    Effect.gen(function* () {
      const { drafts, draft, open } = yield* start(transportFailure);
      yield* drafts.stop(place, one, run);
      yield* drafts.endStop(place, one, endedWith('open'));
      expect((yield* draft(one)).text).toBe('');
      yield* open;
      yield* drafts.write(place, one, 'And then?');
      yield* drafts.endStop(place, one, endedWith());
      yield* drafts.endStop(place, one, endedWith());
      expect(yield* draft(one)).toMatchObject({ text: 'Run it\nAnd then?', isReturned: true });
    }).pipe(Effect.scoped),
  );

  it.effect('leaves a message alone for good once it has a reply', () =>
    Effect.gen(function* () {
      const { drafts, draft } = yield* start(transportFailure);
      yield* drafts.stop(place, one, run);
      yield* drafts.endStop(place, one, endedWith('open'));
      yield* drafts.endStop(place, one, endedWith('answered'));
      yield* drafts.endStop(place, one, endedWith());
      expect((yield* draft(one)).text).toBe('');
    }).pipe(Effect.scoped),
  );

  it.effect('that the server refused can be stopped again', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, outgoing, open } = yield* start(() => json(403, {}));
      yield* open;
      yield* drafts.stop(place, one, run);
      yield* settled;
      expect((yield* outgoing(one)).stop).toMatchObject({
        value: { state: { status: 'failed', failure: { kind: 'not-allowed' } } },
      });
      expect((yield* draft(one)).text).toBe('');
      yield* drafts.stop(place, one, run);
      yield* settled;
      expect(sent).toHaveLength(2);
    }).pipe(Effect.scoped),
  );

  // The server knows an ID for good, also that of a message it deleted, which it then never makes again.
  it.effect.each([
    ['was cleared from the field', '', 'Run it'],
    ['is still in the field', 'Run it', 'Run it'],
    ['is in the field with more', 'Run it\nNext', 'Run it\nNext'],
  ] as const)(
    'gives a message whose answer was lost back once, to go out as a new one, when it %s',
    ([, field, back]) =>
      Effect.gen(function* () {
        let sends = 0;
        const { sent, drafts, draft, open } = yield* start((request) => {
          if (request.url.endsWith('/cancel')) return handsBack('m1', 'Run it')();
          sends += 1;
          return sends === 1 ? transportFailure(request) : taken();
        });
        yield* open;
        yield* drafts.write(place, one, 'Run it');
        yield* drafts.send(place, one);
        yield* drafts.write(place, one, field);
        yield* drafts.stop(place, one, {
          task: TaskId.make('t1'),
          answers: [answered('m1', 'Run it')],
        });
        yield* settled;
        expect(yield* draft(one)).toMatchObject({ text: back, standing: { is: 'idle' } });

        yield* drafts.write(place, one, 'Run it');
        yield* drafts.send(place, one);
        const [first, , again] = sent.map(({ body }) => body);
        expect(again?.content).toBe('Run it');
        expect(again?.submission_id).not.toBe(first?.submission_id);
      }).pipe(Effect.scoped),
  );

  it.effect('leaves nothing to take back once Stop gave back a message the person had found', () =>
    Effect.gen(function* () {
      const { drafts, draft, open } = yield* start((request) =>
        request.url.endsWith('/cancel') ? handsBack('m1', 'Run it')() : transportFailure(request),
      );
      yield* open;
      yield* drafts.write(place, one, 'Run it');
      yield* drafts.send(place, one);
      yield* drafts.confirm(place, one);
      yield* drafts.stop(place, one, {
        task: TaskId.make('t1'),
        answers: [answered('m1', 'Run it')],
      });
      yield* settled;
      yield* drafts.undoConfirm(place, one);
      expect(yield* draft(one)).toMatchObject({ text: 'Run it', standing: { is: 'idle' } });
    }).pipe(Effect.scoped),
  );

  it.effect('gives such a message back once also when only the history tells that it is gone', () =>
    Effect.gen(function* () {
      const { drafts, draft, open } = yield* start(transportFailure);
      yield* open;
      yield* drafts.write(place, one, 'Run it\n');
      yield* drafts.send(place, one);
      yield* drafts.stop(place, one, {
        task: TaskId.make('t1'),
        answers: [answered('m1', 'Run it')],
      });
      yield* settled;
      yield* drafts.endStop(place, one, endedWith());
      expect(yield* draft(one)).toMatchObject({ text: 'Run it', standing: { is: 'idle' } });
    }).pipe(Effect.scoped),
  );

  it.effect('leaves another message that may have been sent as uncertain as it was', () =>
    Effect.gen(function* () {
      let sends = 0;
      const { sent, drafts, draft, open } = yield* start((request) => {
        if (request.url.endsWith('/cancel')) return handsBack('m1', 'First')();
        sends += 1;
        return sends <= 2 ? transportFailure(request) : taken();
      });
      yield* open;
      yield* drafts.write(place, one, 'First');
      yield* drafts.send(place, one);
      yield* drafts.write(place, one, 'Second');
      yield* drafts.send(place, one);
      yield* drafts.sendChecked(place, one);
      yield* settled;
      yield* drafts.write(place, one, '');
      yield* drafts.stop(place, one, {
        task: TaskId.make('t1'),
        answers: [answered('m1', 'First')],
      });
      yield* settled;
      expect(yield* draft(one)).toMatchObject({ text: 'First', standing: { is: 'unknown' } });

      yield* drafts.write(place, one, 'Second');
      yield* drafts.send(place, one);
      const bodies = sent.map(({ body }) => body).filter((body) => body?.content === 'Second');
      expect(bodies).toHaveLength(2);
      expect(bodies[1]).toEqual(bodies[0]);
    }).pipe(Effect.scoped),
  );

  it.effect('no longer says that a message came back once it is sent again', () =>
    Effect.gen(function* () {
      const { drafts, draft, open } = yield* start((request) =>
        request.url.endsWith('/cancel') ? handsBack('m1', 'Run it')() : taken(),
      );
      yield* open;
      yield* drafts.stop(place, one, run);
      yield* settled;
      expect((yield* draft(one)).isReturned).toBe(true);
      yield* drafts.send(place, one);
      expect(yield* draft(one)).toMatchObject({ text: '', isReturned: false, isAvailable: true });
    }).pipe(Effect.scoped),
  );
});

describe('a message with an image', () => {
  const uploadPath = '/api/upload-file';
  const sendPath = '/api/chat/sessions/one/messages';
  const isUpload = ({ url }: HttpClientRequest.HttpClientRequest) => url.endsWith(uploadPath);
  const file = {
    id: imageId,
    filename: 'plan.png',
    content_type: 'image/png',
    width: 4,
    height: 3,
    thumbnail_url: '/t',
  };
  const uploaded = {
    id: imageId,
    name: 'plan.png',
    size: { width: 4, height: 3 },
    hasSmaller: true,
  };
  const takenWith =
    (...attachment_ids: ReadonlyArray<string>) =>
    () =>
      json(201, { message_id: 'm1', attachment_ids });
  /** A server that answers uploads by `upload` and everything else by `rest`. */
  const serving =
    (rest: Answer, upload: Answer = () => json(200, file)): Answer =>
    (request) =>
      isUpload(request) ? upload(request) : rest(request);
  /** The service with text and a picked image in the field. */
  const written = (answer: Answer, phone = phoneWith(photo)) =>
    Effect.gen(function* () {
      const app = yield* start(answer, phone);
      yield* app.drafts.write(place, one, 'Look');
      yield* app.drafts.pickImage(place, one);
      yield* settled;
      return { ...app, phone, paths: () => app.sent.map(({ path }) => path) };
    });

  it.effect('goes out once, after its image and with it, however often Send is tapped', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, outgoing, open, paths, phone } = yield* written(
        serving(takenWith(imageId)),
      );
      yield* Effect.all([drafts.send(place, one), drafts.send(place, one)], { concurrency: 2 });
      expect(paths()).toEqual([uploadPath]);
      expect(yield* draft(one)).toMatchObject({
        text: 'Look',
        image: { uri: photo.uri },
        upload: { is: 'uploading' },
      });

      yield* open;
      expect(paths()).toEqual([uploadPath, sendPath]);
      expect(sent[1]?.body).toMatchObject({ content: 'Look', attachment_ids: [imageId] });
      const after = yield* draft(one);
      expect(after).toMatchObject({ text: '', upload: { is: 'idle' }, standing: { is: 'idle' } });
      expect(after.image).toBeUndefined();
      const { delivered, imageNotConfirmed } = yield* outgoing(one);
      expect(delivered).toMatchObject([{ id: 'm1', files: [{ id: imageId, name: 'plan.png' }] }]);
      expect(imageNotConfirmed.size).toBe(0);
      expect(phone.copies.size).toBe(0);
    }).pipe(Effect.scoped),
  );

  it.effect('whose upload is cancelled stays in the field, and nothing goes out until Send', () =>
    Effect.gen(function* () {
      const { drafts, draft, open, paths } = yield* written(serving(takenWith(imageId)));
      yield* drafts.send(place, one);
      yield* drafts.cancelUpload(place, one);
      yield* settled;
      yield* open;
      expect(paths()).toEqual([uploadPath]);
      expect(yield* draft(one)).toMatchObject({
        text: 'Look',
        image: { uri: photo.uri },
        upload: { is: 'cancelled' },
      });

      yield* drafts.send(place, one);
      expect(paths()).toEqual([uploadPath, uploadPath, sendPath]);
    }).pipe(Effect.scoped),
  );

  it.effect('whose image has arrived goes out, and a late Cancel changes nothing', () =>
    Effect.gen(function* () {
      const held = yield* Deferred.make<void>();
      const { drafts, draft, open, paths } = yield* written(
        serving(() => Effect.as(Deferred.await(held), takenWith(imageId)())),
      );
      yield* open;
      yield* drafts.send(place, one);
      yield* drafts.cancelUpload(place, one);
      expect(yield* draft(one)).toMatchObject({
        upload: { is: 'idle' },
        standing: { is: 'running' },
      });
      yield* Deferred.succeed(held, undefined);
      yield* settled;
      expect(paths()).toEqual([uploadPath, sendPath]);
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    ['is too large for the server', () => json(413, {}), 'not-accepted'],
    ['is lost on the way', transportFailure, 'unreachable'],
  ] as const)('whose image %s was not sent, and can be sent again', ([, upload, kind]) =>
    Effect.gen(function* () {
      let isBroken = true;
      const { drafts, draft, open, paths } = yield* written(
        serving(takenWith(imageId), (request) => (isBroken ? upload(request) : json(200, file))),
      );
      yield* open;
      yield* drafts.send(place, one);
      expect(paths()).toEqual([uploadPath]);
      expect(yield* draft(one)).toMatchObject({
        text: 'Look',
        image: { uri: photo.uri },
        upload: { is: 'failed', failure: { kind } },
        standing: { is: 'idle' },
      });

      isBroken = false;
      yield* drafts.send(place, one);
      expect(paths()).toEqual([uploadPath, uploadPath, sendPath]);
      expect((yield* draft(one)).text).toBe('');
    }).pipe(Effect.scoped),
  );

  it.effect('sent anyway after the check takes an image added since with it', () =>
    Effect.gen(function* () {
      //* Given
      let isLost = true;
      const { sent, drafts, draft, outgoing, open } = yield* start(
        serving((request) => (isLost ? transportFailure(request) : takenWith(imageId)())),
        phoneWith(photo),
      );
      yield* open;
      yield* drafts.write(place, one, 'Look');
      yield* drafts.send(place, one);
      yield* drafts.write(place, one, 'Look here');
      yield* drafts.send(place, one);
      yield* drafts.pickImage(place, one);
      yield* settled;
      expect(yield* draft(one)).toMatchObject({
        image: { uri: photo.uri },
        standing: { is: 'unknown', mustCheck: true },
      });
      expect(sent.map(({ path }) => path)).toEqual([sendPath]);

      //* When
      isLost = false;
      yield* drafts.sendChecked(place, one);
      yield* settled;

      //* Then
      expect(sent.map(({ path }) => path)).toEqual([sendPath, uploadPath, sendPath]);
      expect(sent[2]?.body).toMatchObject({ content: 'Look here', attachment_ids: [imageId] });
      expect((yield* outgoing(one)).delivered).toMatchObject([{ files: [{ id: imageId }] }]);
    }).pipe(Effect.scoped),
  );

  it.effect('goes out after an upload that took minutes, longer than other requests may', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, open, paths } = yield* written(serving(takenWith(imageId)));
      yield* drafts.send(place, one);
      yield* TestClock.adjust('4 minutes');
      yield* settled;
      expect((yield* draft(one)).upload).toEqual({ is: 'uploading' });
      yield* open;
      expect(paths()).toEqual([uploadPath, sendPath]);
      expect(sent[1]?.body).toMatchObject({ attachment_ids: [imageId] });
    }).pipe(Effect.scoped),
  );

  it.effect('cannot be changed while its image is uploaded', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, open } = yield* written(serving(takenWith(imageId)));
      yield* drafts.send(place, one);
      yield* drafts.write(place, one, 'Something else');
      yield* drafts.removeImage(place, one);
      expect(yield* draft(one)).toMatchObject({ text: 'Look', image: { uri: photo.uri } });
      yield* open;
      expect(sent[1]?.body).toMatchObject({ content: 'Look', attachment_ids: [imageId] });
    }).pipe(Effect.scoped),
  );

  it.effect('that the server took without the image is told from one that has it', () =>
    Effect.gen(function* () {
      const { drafts, outgoing, open } = yield* written(serving(takenWith()));
      yield* open;
      yield* drafts.send(place, one);
      const { delivered, imageNotConfirmed } = yield* outgoing(one);
      expect(delivered).toMatchObject([{ id: 'm1', files: [] }]);
      expect([...imageNotConfirmed]).toEqual(['m1']);
    }).pipe(Effect.scoped),
  );

  it.effect('that may have been sent goes out again with the same image under the same ID', () =>
    Effect.gen(function* () {
      const { sent, drafts, draft, open, paths } = yield* written(serving(transportFailure));
      yield* open;
      yield* drafts.send(place, one);
      expect(yield* draft(one)).toMatchObject({
        text: 'Look',
        image: uploaded,
        standing: { is: 'unknown' },
      });
      yield* drafts.send(place, one);
      expect(paths()).toEqual([uploadPath, sendPath, sendPath]);
      expect(sent[2]?.body).toEqual(sent[1]?.body);

      // Without the image it is another message, which the person must first check.
      yield* drafts.removeImage(place, one);
      yield* drafts.send(place, one);
      expect(paths()).toHaveLength(3);
      expect((yield* draft(one)).standing).toMatchObject({ is: 'unknown', mustCheck: true });
    }).pipe(Effect.scoped),
  );

  it.effect('that a stop hands back has its image again, beside none but its own', () =>
    Effect.gen(function* () {
      const handed = () =>
        json(200, {
          status: 'cancelled',
          cancelled_chat_message: {
            message_id: 'm0',
            content: 'Look',
            restore_to_input: true,
            attachments: [file],
          },
        });
      const { drafts, draft, open } = yield* start(handed, phoneWith(photo));
      yield* open;
      const stop = (task: string) =>
        Effect.andThen(drafts.stop(place, one, { task: TaskId.make(task), answers: [] }), settled);
      yield* stop('t1');
      expect(yield* draft(one)).toMatchObject({ text: 'Look', image: uploaded });

      yield* drafts.pickImage(place, two);
      yield* settled;
      yield* Effect.andThen(
        drafts.stop(place, two, { task: TaskId.make('t2'), answers: [] }),
        settled,
      );
      expect(yield* draft(two)).toMatchObject({
        text: 'Look',
        image: { uri: photo.uri },
        upload: { is: 'left-out' },
      });
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    ['over the limit', { bytes: parameters.chatUpload.bytes + 1 }, 'too-large'],
    ['of a kind the app does not draw', { type: 'image/heic' }, 'wrong-kind'],
  ] as const)('takes no image %s, and keeps its text', ([, over, why]) =>
    Effect.gen(function* () {
      const { draft, sent, phone } = yield* written(taken, phoneWith({ ...photo, ...over }));
      const now = yield* draft(one);
      expect(now).toMatchObject({ text: 'Look', upload: { is: 'not-added', why } });
      expect(now.image).toBeUndefined();
      expect(sent).toEqual([]);
      expect(phone.copies.size).toBe(0);
    }).pipe(Effect.scoped),
  );

  it.effect('is not uploaded without text', () =>
    Effect.gen(function* () {
      const { drafts, draft, sent, open } = yield* written(serving(takenWith(imageId)));
      yield* open;
      yield* drafts.write(place, one, ' ');
      yield* drafts.send(place, one);
      expect(sent).toEqual([]);
      expect((yield* draft(one)).image).toEqual({
        uri: photo.uri,
        name: photo.name,
        type: photo.type,
      });
    }).pipe(Effect.scoped),
  );

  it.effect('sends nothing once another account is shown', () =>
    Effect.gen(function* () {
      const { drafts, open, show, paths, phone } = yield* written(serving(takenWith(imageId)));
      yield* drafts.send(place, one);
      yield* show('someone else');
      yield* open;
      expect(paths()).toEqual([uploadPath]);
      expect(phone.copies.size).toBe(0);
    }).pipe(Effect.scoped),
  );

  it.effect('leaves no copy of an image only picked once another account is shown', () =>
    Effect.gen(function* () {
      const { show, phone } = yield* written(serving(takenWith(imageId)));
      expect(phone.copies.size).toBe(1);
      yield* show('someone else');
      expect(phone.copies.size).toBe(0);
    }).pipe(Effect.scoped),
  );
});
