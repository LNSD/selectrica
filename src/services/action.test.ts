/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Layer, Option, Schema, Scope, Stream, SubscriptionRef } from 'effect';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import { sendKeyedSignedIn, sendSignedIn } from '../client/call';
import { parameters } from '../client/parameters';
import { type Answer, clientLayer, json, transportFailure } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import { type ActionDefinition, makeAction } from './action';
import { type ActionAt, ActionNotices, actionKey, layer } from './action-notices';
import type { EnvironmentKey } from './environment/record';
import { WorkspaceChoice, type WorkspaceView } from './workspace';

const name = 'Rename the agent';
const owner = (account: string) => ({
  environment: 'e0' as EnvironmentKey,
  account: AccountId.make(account),
  generation: 0,
  signedIn: true,
});
const at: ActionAt = {
  place: { owner: owner('me'), workspace: WorkspaceId.make('a'), generation: 0 },
  target: 'atlas',
};
const agentPage = { screen: 'Agent', params: { agent: 'atlas' } };
const other: ActionAt = { ...at, target: 'juno' };
const shown = (account: string, workspace = 'a'): WorkspaceView => ({
  status: 'ready',
  owner: owner(account),
  snapshot: Option.some({
    copy: undefined,
    chosen: Option.some({ id: WorkspaceId.make(workspace) }),
  } as never),
  lost: Option.none(),
  refreshing: false,
  failure: Option.none(),
  behind: false,
});

const Reply = Schema.Struct({ ok: Schema.Boolean });
const common = {
  name,
  past: 'saved' as const,
  initial: '',
  isReady: (input: string) => input !== '',
  isSame: (a: string, b: string) => a === b,
};
const asked = (input: string) =>
  HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post('/api/stub'), { input });
// The stub routes borrow a recorded name, as every name is one of a route the app has.
const keyless: ActionDefinition<string> = {
  ...common,
  repeats: 'make-another',
  send: (_, input) => sendSignedIn('start chat', asked(input), Reply, { userEntered: true }),
};
const keyed: ActionDefinition<string> = {
  ...common,
  repeats: 'recognised-by-key',
  send: (_, input, key) =>
    sendKeyedSignedIn('start chat', asked(input), key, Reply, { userEntered: true }),
};

const saved = () => json(200, { ok: true });
const refused = () => json(400, {});
const never: Answer = () => Effect.never;
const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

/** An action over a server that gives each request the next of `answers`, and the last one from then on. */
const begin = (definition: ActionDefinition<string>, ...answers: ReadonlyArray<Answer>) =>
  Effect.gen(function* () {
    const sent: Array<{ readonly input: string; readonly key: string | undefined }> = [];
    const view = yield* SubscriptionRef.make<WorkspaceView>(shown('me'));
    const choice = Layer.succeed(WorkspaceChoice, {
      view: SubscriptionRef.changes(view),
    } as unknown as WorkspaceChoice['Service']);
    const client = clientLayer((request) => {
      const { body, headers } = request;
      sent.push({
        input: JSON.parse(new TextDecoder().decode((body as { body: Uint8Array }).body)).input,
        key: headers['idempotency-key'],
      });
      return (answers[sent.length - 1] ?? answers.at(-1) ?? never)(request);
    });
    const services = yield* Layer.build(Layer.mergeAll(client, Layer.provideMerge(layer, choice)));
    const action = yield* Effect.provide(makeAction(definition), services);
    const notices = yield* Effect.provide(ActionNotices, services);
    yield* settled;
    const first = <A>(stream: Stream.Stream<A>) =>
      Effect.map(Stream.runHead(stream), Option.getOrThrow);
    return {
      sent,
      action,
      notices,
      write: (input: string) => action.write(at, input),
      start: Effect.andThen(action.start(at), settled),
      startChecked: Effect.andThen(action.startChecked(at), settled),
      now: Effect.suspend(() => first(action.view(at))),
      told: Effect.suspend(() => first(notices.notices)),
      timeOut: Effect.andThen(TestClock.adjust(parameters.waitLimit), settled),
      show: (account: string, workspace?: string) =>
        Effect.andThen(SubscriptionRef.set(view, shown(account, workspace)), settled),
    };
  });

describe('an action', () => {
  it.effect('started twice is sent once, and again on another thing', () =>
    Effect.gen(function* () {
      const { sent, action, write, start, now } = yield* begin(keyless, never);
      yield* write('A');
      yield* Effect.all([action.start(at), action.start(at)], { concurrency: 2 });
      yield* start;
      expect(sent).toHaveLength(1);
      expect(yield* now).toMatchObject({ input: 'A', standing: { is: 'running' } });

      yield* action.write(other, 'B');
      yield* action.start(other);
      yield* settled;
      expect(sent.map(({ input }) => input)).toEqual(['A', 'B']);
    }).pipe(Effect.scoped),
  );

  it.effect('that was saved empties the field, so a late second tap sends nothing', () =>
    Effect.gen(function* () {
      const { sent, write, start, now } = yield* begin(keyless, saved);
      yield* write('A');
      yield* start;
      yield* start;
      expect(sent).toHaveLength(1);
      expect(yield* now).toMatchObject({ input: '', standing: { is: 'idle' } });
    }).pipe(Effect.scoped),
  );

  it.effect('that was saved keeps what was typed since', () =>
    Effect.gen(function* () {
      const { write, start, timeOut, now } = yield* begin(keyless, () =>
        Effect.delay(Effect.sync(saved), '5 seconds'),
      );
      yield* write('A');
      yield* start;
      yield* write('A and B');
      yield* timeOut;
      expect(yield* now).toMatchObject({ input: 'A and B', standing: { is: 'idle' } });
    }).pipe(Effect.scoped),
  );

  it.effect('sends nothing before the time a refusal for too many requests stated', () =>
    Effect.gen(function* () {
      const { sent, write, start } = yield* begin(
        keyed,
        () => json(429, {}, { 'Retry-After': '60' }),
        saved,
      );
      yield* write('A');
      yield* start;
      yield* TestClock.adjust('59 seconds');
      yield* start;
      expect(sent).toHaveLength(1);
      yield* TestClock.adjust('1 second');
      yield* start;
      expect(sent).toHaveLength(2);
    }).pipe(Effect.scoped),
  );

  it.effect('is forgotten with its account, and its late end reaches nobody', () =>
    Effect.gen(function* () {
      const { write, start, timeOut, show, now, told } = yield* begin(keyless, never);
      yield* write('A');
      yield* start;
      yield* show('someone else');
      yield* show('me');
      yield* write('B');
      yield* timeOut;
      expect(yield* now).toMatchObject({ input: 'B', standing: { is: 'idle' } });
      expect(yield* told).toEqual([]);
    }).pipe(Effect.scoped),
  );
});

describe('an action on a route with no key', () => {
  it.effect.each([
    { name: 'no answer', answer: never, kind: 'took-too-long' },
    { name: 'a lost connection', answer: transportFailure, kind: 'unreachable' },
    { name: 'a 408', answer: () => json(408, {}), kind: 'took-too-long' },
    { name: 'a 500', answer: () => json(500, {}), kind: 'server-problem' },
    { name: 'an unreadable reply', answer: () => json(200, {}), kind: 'unreadable' },
  ])('may have been saved after $name, and was sent once', ({ answer, kind }) =>
    Effect.gen(function* () {
      const { sent, write, start, timeOut, now } = yield* begin(keyless, answer);
      yield* write('A');
      yield* start;
      yield* timeOut;
      yield* TestClock.adjust('5 minutes');
      expect(sent).toHaveLength(1);
      expect(yield* now).toMatchObject({
        input: 'A',
        standing: { is: 'unknown', failure: { kind }, isLastRefused: false, mustCheck: false },
      });
    }).pipe(Effect.scoped),
  );

  it.effect.each([400, 401, 403, 404, 409, 422, 429])('was not saved after a %i', (status) =>
    Effect.gen(function* () {
      const { sent, write, start, timeOut, now } = yield* begin(keyless, () => json(status, {}));
      yield* write('A');
      yield* start;
      yield* timeOut;
      expect(sent).toHaveLength(1);
      expect(yield* now).toMatchObject({ input: 'A', standing: { is: 'refused' } });
    }).pipe(Effect.scoped),
  );

  it.effect('is sent again only once the person was told to check', () =>
    Effect.gen(function* () {
      const { sent, write, start, startChecked, timeOut, now } = yield* begin(
        keyless,
        never,
        saved,
      );
      yield* write('A');
      yield* start;
      yield* timeOut;
      yield* startChecked;
      expect(sent).toHaveLength(1);

      yield* start;
      expect(sent).toHaveLength(1);
      expect(yield* now).toMatchObject({ standing: { is: 'unknown', mustCheck: true } });

      yield* startChecked;
      expect(sent).toHaveLength(2);
      expect(yield* now).toMatchObject({ input: '', standing: { is: 'idle' } });
    }).pipe(Effect.scoped),
  );

  it.effect.each([403, 429])('may still have been saved after "send again" got a %i', (status) =>
    Effect.gen(function* () {
      const { sent, write, start, startChecked, now } = yield* begin(
        keyless,
        () => json(500, {}),
        () => json(status, {}),
      );
      yield* write('A');
      yield* start;
      yield* start;
      yield* startChecked;
      expect(sent).toHaveLength(2);
      expect(yield* now).toMatchObject({
        standing: { is: 'unknown', isLastRefused: true, mustCheck: false },
      });

      yield* TestClock.adjust('5 minutes');
      yield* start;
      expect(sent).toHaveLength(2);
      expect(yield* now).toMatchObject({ standing: { is: 'unknown', mustCheck: true } });
    }).pipe(Effect.scoped),
  );

  it.effect('that the person found saved is over, and keeps what was typed since', () =>
    Effect.gen(function* () {
      const { action, write, start, timeOut, now } = yield* begin(keyless, never);
      yield* write('A');
      yield* start;
      yield* timeOut;
      yield* write('B');
      yield* action.settle(at);
      expect(yield* now).toMatchObject({ input: 'B', standing: { is: 'settled' } });
      yield* write('C');
      expect(yield* now).toMatchObject({ input: 'C', standing: { is: 'idle' } });
      yield* action.undo(at);
      expect(yield* now).toMatchObject({ input: 'C', standing: { is: 'idle' } });
    }).pipe(Effect.scoped),
  );

  it.effect('that the person found saved by mistake may have been saved again, once undone', () =>
    Effect.gen(function* () {
      const { action, sent, write, start, now } = yield* begin(keyless, () => json(500, {}));
      yield* write('A');
      yield* start;
      yield* start;
      const before = yield* now;
      expect(before).toMatchObject({ input: 'A', standing: { is: 'unknown', mustCheck: true } });
      yield* action.settle(at);
      expect(yield* now).toMatchObject({ input: '', standing: { is: 'settled' } });
      yield* action.undo(at);
      expect(yield* now).toEqual(before);
      yield* start;
      expect(sent).toHaveLength(1);
    }).pipe(Effect.scoped),
  );
});

describe('an action on a route with a key', () => {
  const conflict = () => json(409, {});

  it.effect('sends the same key when the same input is tried again', () =>
    Effect.gen(function* () {
      const { sent, write, start, now } = yield* begin(keyed, conflict, saved);
      yield* write('A');
      yield* start;
      expect(yield* now).toMatchObject({ standing: { is: 'unknown' } });
      yield* start;
      expect(sent).toHaveLength(2);
      expect(sent[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
      expect(sent[1]?.key).toBe(sent[0]?.key);
    }).pipe(Effect.scoped),
  );

  it.effect('sends another key after an edit, once the person was told to check', () =>
    Effect.gen(function* () {
      const { sent, write, start, startChecked, now } = yield* begin(keyed, conflict, saved);
      yield* write('A');
      yield* start;
      yield* write('B');
      yield* start;
      expect(sent).toHaveLength(1);
      expect(yield* now).toMatchObject({ standing: { is: 'unknown', mustCheck: true } });
      yield* startChecked;
      expect(sent.map(({ input }) => input)).toEqual(['A', 'B']);
      expect(sent[1]?.key).not.toBe(sent[0]?.key);
    }).pipe(Effect.scoped),
  );

  it.effect.each([400, 422])('sends another key after a %i, which refused it', (status) =>
    Effect.gen(function* () {
      const { sent, write, start, now } = yield* begin(keyed, () => json(status, {}), saved);
      yield* write('A');
      yield* start;
      expect(yield* now).toMatchObject({ standing: { is: 'refused' } });
      yield* start;
      expect(sent).toHaveLength(2);
      expect(sent[1]?.key).not.toBe(sent[0]?.key);
    }).pipe(Effect.scoped),
  );

  it.effect('may still have been saved when only its second try was refused', () =>
    Effect.gen(function* () {
      const { sent, write, start, now } = yield* begin(keyed, conflict, refused);
      yield* write('A');
      yield* start;
      yield* start;
      expect(sent).toHaveLength(2);
      expect(yield* now).toMatchObject({ standing: { is: 'unknown' } });
    }).pipe(Effect.scoped),
  );

  it.effect('keeps its key for "send again" when an edit was taken back', () =>
    Effect.gen(function* () {
      const { sent, write, start, startChecked } = yield* begin(keyed, conflict, saved);
      yield* write('A');
      yield* start;
      yield* write('B');
      yield* start;
      yield* write('A');
      yield* startChecked;
      expect(sent.map(({ input }) => input)).toEqual(['A', 'A']);
      expect(sent[1]?.key).toBe(sent[0]?.key);
    }).pipe(Effect.scoped),
  );

  it.effect.each([400, 409])('keeps its key after an edit of it got a %i', (status) =>
    Effect.gen(function* () {
      const { sent, write, start, startChecked, now } = yield* begin(
        keyed,
        conflict,
        () => json(status, {}),
        saved,
      );
      yield* write('A');
      yield* start;
      yield* write('B');
      yield* start;
      yield* startChecked;
      expect(yield* now).toMatchObject({ standing: { is: 'unknown' } });
      yield* write('A');
      yield* start;
      expect(sent.map(({ input }) => input)).toEqual(['A', 'B', 'A']);
      expect(sent[2]?.key).toBe(sent[0]?.key);
    }).pipe(Effect.scoped),
  );

  it.effect('is not sent under a key the server has forgotten', () =>
    Effect.gen(function* () {
      const { sent, write, start, now } = yield* begin(keyed, conflict, saved);
      yield* write('A');
      yield* start;
      yield* TestClock.adjust(parameters.keyLife);
      yield* start;
      expect(sent).toHaveLength(1);
      expect(yield* now).toMatchObject({ standing: { is: 'unknown', mustCheck: true } });
    }).pipe(Effect.scoped),
  );
});

describe('the notice of a failed action', () => {
  it.effect('is posted when no screen shows the action, and goes when one does', () =>
    Effect.gen(function* () {
      const { notices, write, start, told } = yield* begin(keyless, refused);
      // The screen that starts it is left before it ends.
      yield* Effect.scoped(notices.attend(actionKey(name, at), agentPage));
      yield* write('A');
      yield* start;
      expect(yield* told).toMatchObject([{ name, ended: { is: 'refused' }, back: agentPage }]);

      yield* notices.attend(actionKey(name, at), agentPage);
      expect(yield* told).toEqual([]);
    }).pipe(Effect.scoped),
  );

  it.effect('is not posted while a screen in front shows the action', () =>
    Effect.gen(function* () {
      const { notices, write, start, told } = yield* begin(keyless, refused);
      const screen = yield* Scope.make();
      yield* Scope.provide(notices.attend(actionKey(name, at), agentPage), screen);
      yield* write('A');
      yield* start;
      expect(yield* told).toEqual([]);
    }).pipe(Effect.scoped),
  );

  it.effect('waits while another workspace is shown', () =>
    Effect.gen(function* () {
      const { write, start, show, told } = yield* begin(keyless, refused);
      yield* write('A');
      yield* show('me', 'b');
      yield* start;
      expect(yield* told).toEqual([]);
      yield* show('me', 'a');
      expect(yield* told).toHaveLength(1);
    }).pipe(Effect.scoped),
  );
});
