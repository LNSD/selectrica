/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Deferred, Duration, Effect, Layer, Option, Stream, SubscriptionRef } from 'effect';
import type * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import { ChatId } from '../client/chats';
import { parameters } from '../client/parameters';
import { type Answer, clientLayer, json, transportFailure } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import { ChatDrafts, layer } from './chat-drafts';
import type { EnvironmentKey } from './environment/record';
import { WorkspaceChoice, type WorkspaceView } from './workspace';
import type { PlaceId } from './workspace-list';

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
  body._tag === 'Uint8Array' ? JSON.parse(new TextDecoder().decode(body.body)) : undefined;
const settled = Effect.repeat(Effect.yieldNow, { times: 50 });

/** The service over a server that answers each send with `answer`, which a test holds until it opens `gate`. */
const start = (answer: Answer) =>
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
    const services = yield* Layer.build(layer.pipe(Layer.provide(Layer.merge(choice, client))));
    const service = yield* Effect.provide(ChatDrafts, services);
    // As a tap does, which waits for no end.
    const send = (...of: Parameters<typeof service.send>) =>
      Effect.andThen(Effect.forkChild(service.send(...of)), settled);
    const drafts = { ...service, send };
    yield* settled;
    const first = <A>(stream: Stream.Stream<A>) =>
      Effect.map(Stream.runHead(stream), Option.getOrThrow);
    return {
      sent,
      drafts,
      end: (id: ChatId) => service.send(place, id),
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
        expect(yield* draft(one)).toEqual({ text: 'Next', notSent: Option.none() });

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

        yield* drafts.settle(place, one, ['m1']);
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
      expect(yield* draft(one)).toEqual({ text: '', notSent: Option.none() });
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
    ['a refusal by role', 403, 'not-allowed', false],
    ['a conversation that is gone', 404, 'not-found', false],
    ['an agent that cannot run', 409, 'not-accepted', false],
    ['too many requests', 429, 'too-many-requests', false],
    ['a request that timed out on the way', 408, 'took-too-long', true],
    ['a failure of the server', 503, 'server-problem', true],
    ['a reply that says nothing of it', 200, 'unreadable', true],
  ] as const)(
    'after %s is back in the field and is not sent again',
    ([, status, kind, mayBeSent]) =>
      Effect.gen(function* () {
        const { sent, drafts, draft, outgoing, open } = yield* start(() => json(status, {}));
        yield* drafts.write(place, one, 'Run it');
        yield* drafts.send(place, one);
        yield* open;
        yield* TestClock.adjust('5 minutes');
        yield* settled;
        expect(yield* draft(one)).toMatchObject({
          text: 'Run it',
          notSent: { value: { failure: { kind }, mayBeSent } },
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
        notSent: { value: { mayBeSent: true } },
      });
      expect(sent).toHaveLength(1);
    }).pipe(Effect.scoped),
  );

  it.effect(
    'goes before what was typed meanwhile, and warns until it is sent again or erased',
    () =>
      Effect.gen(function* () {
        const { drafts, draft, open } = yield* start(() => json(503, {}));
        yield* drafts.write(place, one, 'First');
        yield* drafts.send(place, one);
        yield* drafts.write(place, one, 'Second');
        yield* open;
        expect((yield* draft(one)).text).toBe('First\nSecond');
        yield* drafts.write(place, one, 'First\nSecond!');
        expect(Option.isSome((yield* draft(one)).notSent)).toBe(true);
        yield* drafts.write(place, one, '');
        expect(yield* draft(one)).toEqual({ text: '', notSent: Option.none() });
      }).pipe(Effect.scoped),
  );
});

describe('the end of a send', () => {
  it.effect.each([
    ['taken', taken, { status: 'taken' }],
    ['refused', () => json(409, {}), { status: 'not-sent', notSent: { mayBeSent: false } }],
    ['lost', transportFailure, { status: 'not-sent', notSent: { mayBeSent: true } }],
  ] as const)('that was %s is given to who asked for it', ([, answer, expected]) =>
    Effect.gen(function* () {
      const { drafts, end, open } = yield* start(answer);
      yield* open;
      yield* drafts.write(place, one, 'Run it');
      expect(yield* end(one)).toMatchObject(expected);
    }).pipe(Effect.scoped),
  );

  it.effect('is that nothing was sent when the account left before it', () =>
    Effect.gen(function* () {
      const { sent, drafts, end, open, show } = yield* start(taken);
      yield* open;
      yield* drafts.write(place, one, 'Run it');
      yield* show('other');
      expect(yield* end(one)).toEqual({ status: 'nothing' });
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
      expect(yield* draft(two)).toEqual({ text: 'For two', notSent: Option.none() });
      expect((yield* outgoing(two)).sends).toBe(0);
    }).pipe(Effect.scoped),
  );

  it.effect('goes when another account is shown, with the end of a send that was on its way', () =>
    Effect.gen(function* () {
      const { drafts, draft, outgoing, open, show } = yield* start(() => json(503, {}));
      yield* drafts.write(place, two, 'Unsent');
      yield* drafts.write(place, one, 'On its way');
      yield* drafts.send(place, one);
      yield* settled;
      yield* show('other');
      yield* show('me');
      yield* open;
      expect((yield* draft(one)).text).toBe('');
      expect((yield* draft(two)).text).toBe('');
      expect((yield* outgoing(one)).sending).toEqual(Option.none());
    }).pipe(Effect.scoped),
  );
});
