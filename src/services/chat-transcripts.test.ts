/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Layer, Option, SubscriptionRef } from 'effect';
import { AccountId } from '../client/account';
import { type ChatCursor, ChatId, type ChatMessage } from '../client/chats';
import { TaskId } from '../client/tasks';
import { WorkspaceId } from '../client/workspaces';
import {
  ChatTranscripts,
  layer,
  type SentPart,
  type Transcript,
  transcriptsHeld,
  withEarlier,
  withNewest,
} from './chat-transcripts';
import type { EnvironmentKey } from './environment/record';
import { WorkspaceChoice, type WorkspaceView } from './workspace';
import type { PlaceId } from './workspace-list';

const timeOf = (n: number) => new Date(Date.UTC(2026, 11, 21, 9, n)).toISOString();
const message = (n: number, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `m${n}`,
  role: n % 2 === 0 ? 'assistant' : 'user',
  content: `text ${n}`,
  created_at: timeOf(n),
  ...over,
});
const cursor = (n: number): ChatCursor => ({ created_at: timeOf(n), id: `m${n}` });
/** The messages `from` to `to`, before which there are more unless they start at the first. */
const part = (from: number, to: number): SentPart => ({
  items: Array.from({ length: to - from + 1 }, (_, at) => message(from + at)),
  next: from > 1 ? Option.some(cursor(from)) : Option.none(),
});
const loaded = (from: number, to: number) => withNewest(Option.none(), part(from, to), 0);
const ids = ({ messages }: Transcript) => messages.map(({ id }) => id);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, at) => `m${from + at}`);

describe('the newest messages loaded again', () => {
  it('stand once each after the earlier ones held, with those that came since', () => {
    const held = withEarlier(loaded(5, 8), cursor(5), part(3, 4));
    const again = withNewest(Option.some(held), part(6, 10), 7);
    expect(ids(again)).toEqual(range(3, 10));
    expect(again.earlier).toEqual(Option.some(cursor(3)));
    expect(again.loadedAt).toBe(7);
  });

  it('take the place of what is held when messages between the two are missing', () => {
    const again = withNewest(Option.some(loaded(1, 4)), part(7, 9), 0);
    expect(ids(again)).toEqual(range(7, 9));
    expect(again.earlier).toEqual(Option.some(cursor(7)));
  });

  it('leave out a held message the server no longer has', () => {
    const items = part(1, 4).items.filter((_, at) => at !== 2);
    const again = withNewest(Option.some(loaded(1, 4)), { items, next: Option.none() }, 0);
    expect(ids(again)).toEqual(['m1', 'm2', 'm4']);
  });

  it('bring the present text of a message held before', () => {
    const items = [message(3), message(4, { content: 'changed' })];
    const next = Option.some(cursor(3));
    const { messages } = withNewest(Option.some(loaded(1, 4)), { items, next }, 0);
    expect(messages.map(({ text }) => text)).toEqual(['text 1', 'text 2', 'text 3', 'changed']);
  });
});

describe('the messages before those held', () => {
  it('go in front of them, one the server sends twice left out', () => {
    const overlapping = { ...part(3, 6), next: Option.some(cursor(3)) };
    const all = withEarlier(loaded(5, 8), cursor(5), overlapping);
    expect(ids(all)).toEqual(range(3, 8));
    expect(all.earlier).toEqual(Option.some(cursor(3)));
  });

  it('are dropped when what is held no longer starts where they end', () => {
    const held = loaded(7, 9);
    expect(withEarlier(held, cursor(5), part(3, 4))).toEqual(held);
  });
});

it.each([
  ['the person', { role: 'user' }, 'person'],
  ['the agent', { role: 'assistant' }, 'agent'],
  ['nobody known', { role: 'narrator' }, 'system'],
  ['a wakeup, though sent as the person', { role: 'user', message_kind: 'wakeup' }, 'system'],
] as const)('a message of %s is told apart', (_, over, from) => {
  const items = [message(1, over)];
  const { messages } = withNewest(Option.none(), { items, next: Option.none() }, 0);
  expect(messages.map((its) => its.from)).toEqual([from]);
});

describe('a reply the server marks as stopped', () => {
  const load = (over: Partial<ChatMessage>, written: ReadonlyMap<TaskId, string>) => {
    const items = [message(2, { content: 'Stopped.', task_id: TaskId.make('t1'), ...over })];
    return withNewest(Option.none(), { items, next: Option.none() }, 0, written).messages[0];
  };

  it.each([
    ['holds what the agent had written', {}, [[TaskId.make('t1'), 'Half a']], 'known', 'Half a'],
    ['is empty when the agent had only worked', {}, [[TaskId.make('t1'), '']], 'known', ''],
    ['says so when what was written did not load', {}, [], 'unknown', ''],
    [
      'is the agent’s own when it ends in that word',
      {},
      [[TaskId.make('t1'), 'Done. Stopped.']],
      undefined,
      'Stopped.',
    ],
    ['is none when a person wrote it', { role: 'user' }, [], undefined, 'Stopped.'],
  ] as const)('%s', (_, over, written, stopped, text) => {
    expect(load(over, new Map<TaskId, string>(written))).toMatchObject({ stopped, text });
  });
});

describe('the conversations held', () => {
  const owner = (account: string) => ({
    environment: 'e0' as EnvironmentKey,
    account: AccountId.make(account),
    generation: 0,
    signedIn: true,
  });
  const placeOf = (account: string, workspace = 'a'): PlaceId => ({
    owner: owner(account),
    workspace: WorkspaceId.make(workspace),
    generation: 0,
  });
  const chat = ChatId.make('c1');
  const shown = (account: string): WorkspaceView => ({
    status: 'ready',
    owner: owner(account),
    snapshot: Option.none(),
    lost: Option.none(),
    refreshing: false,
    failure: Option.none(),
    behind: false,
  });
  /** Holds them while `account` is shown, and says how to show another or none. */
  const start = Effect.gen(function* () {
    const view = yield* SubscriptionRef.make<WorkspaceView>(shown('me'));
    const choice = Layer.succeed(WorkspaceChoice, {
      view: SubscriptionRef.changes(view),
    } as unknown as WorkspaceChoice['Service']);
    const services = yield* Layer.build(Layer.provide(layer, choice));
    const transcripts = yield* Effect.provide(ChatTranscripts, services);
    const settled = Effect.repeat(Effect.yieldNow, { times: 20 });
    yield* settled;
    return {
      transcripts,
      show: (next: WorkspaceView) => Effect.andThen(SubscriptionRef.set(view, next), settled),
    };
  });

  it.effect('are those of one workspace, never of another with a conversation of that ID', () =>
    Effect.gen(function* () {
      const { transcripts } = yield* start;
      yield* transcripts.keep(placeOf('me'), chat, loaded(1, 2));
      expect(yield* transcripts.held(placeOf('me', 'b'), chat)).toEqual(Option.none());
      expect(yield* transcripts.held(placeOf('me'), chat)).toEqual(Option.some(loaded(1, 2)));
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    ['another account is shown', shown('other')],
    ['no account is', { status: 'none' } as const],
  ] as const)('go once %s, and are not back with the first', ([, next]) =>
    Effect.gen(function* () {
      const { transcripts, show } = yield* start;
      yield* transcripts.keep(placeOf('me'), chat, loaded(1, 2));
      yield* show(next);
      // A reply that comes after the change is not held either.
      yield* transcripts.keep(placeOf('me'), chat, loaded(1, 2));
      yield* show(shown('me'));
      expect(yield* transcripts.held(placeOf('me'), chat)).toEqual(Option.none());
    }).pipe(Effect.scoped),
  );

  it.effect('are the last ones kept, up to a number', () =>
    Effect.gen(function* () {
      const { transcripts } = yield* start;
      const all = Array.from({ length: transcriptsHeld + 1 }, (_, at) => ChatId.make(`c${at}`));
      for (const id of all) yield* transcripts.keep(placeOf('me'), id, loaded(1, 2));
      const held = yield* Effect.forEach(all, (id) => transcripts.held(placeOf('me'), id));
      expect(held.map(Option.isSome)).toEqual(all.map((_, at) => at > 0));
    }).pipe(Effect.scoped),
  );
});
