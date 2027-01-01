/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Fiber, Layer, PubSub, Stream, SubscriptionRef } from 'effect';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import { FileId } from '../client/files';
import { type FileCopy, over } from '../client/image';
import type { Acceptance } from '../client/live';
import { parameters } from '../client/parameters';
import { imageReply, pngOf } from '../client/test-images';
import { type Answer, answering, clientServices, transportFailure } from '../client/test-transport';
import { ChatImages, type ImageNow, layer } from './chat-images';
import type { EnvironmentKey } from './environment/record';
import { layer as slots } from './image-slots';
import { LiveEvents } from './live-events';
import { WorkspaceChoice, type WorkspaceView } from './workspace';

const fileOf = (n: number) => FileId.make(`0b9f4a52-7c1e-4d38-9a60-${String(n).padStart(12, '0')}`);
const ownerOf = (account: string) => ({
  environment: 'home' as EnvironmentKey,
  account: AccountId.make(account),
});
const viewOf = (account: string) =>
  ({ status: 'ready', owner: ownerOf(account) }) as unknown as WorkspaceView;

const settled = Effect.promise(async () => {
  for (let i = 0; i < 30; i++) await new Promise<void>((resolve) => setImmediate(resolve));
});

const start = (first: Answer) =>
  Effect.gen(function* () {
    const sent: Array<string> = [];
    let answer = first;
    const http = answering((request) => {
      sent.push(request.url.split('/attachments/')[1] ?? request.url);
      return answer(request);
    });
    const view = yield* SubscriptionRef.make(viewOf('alice'));
    const accepted = yield* PubSub.unbounded<Acceptance>();
    const services = yield* Layer.build(
      layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(WorkspaceChoice, {
              view: SubscriptionRef.changes(view),
            } as unknown as WorkspaceChoice['Service']),
            Layer.succeed(LiveEvents, {
              accepted: Stream.fromPubSub(accepted),
            } as unknown as LiveEvents['Service']),
            slots,
            over(http),
            clientServices(http),
          ),
        ),
      ),
    );
    const images = yield* Effect.provide(ChatImages, services);
    yield* settled;
    return {
      sent,
      loadAgain: Effect.andThen(images.loadAgain, settled),
      accept: Effect.andThen(PubSub.publish(accepted, { afterGap: true }), settled),
      show: (account: string) =>
        Effect.andThen(SubscriptionRef.set(view, viewOf(account)), settled),
      answerWith: (next: Answer) => {
        answer = next;
      },
      /** Puts an image on the screen: what it says since, and what takes it off again. */
      open: (n: number, copy: FileCopy = 'download', account = 'alice') =>
        Effect.gen(function* () {
          const told: Array<ImageNow['is']> = [];
          const fiber = yield* Effect.forkChild(
            Stream.runForEach(images.image(ownerOf(account), { id: fileOf(n), copy }), ({ is }) =>
              Effect.sync(() => told.push(is)),
            ),
          );
          yield* settled;
          return { told, leave: Effect.andThen(Fiber.interrupt(fiber), settled) };
        }),
    };
  });

describe('an image of a conversation', () => {
  it.effect('is asked for once, however often it comes back on the screen', () =>
    Effect.gen(function* () {
      const { open, sent } = yield* start(() => imageReply());
      yield* (yield* open(1)).leave;
      expect((yield* open(1)).told).toEqual(['loaded']);
      expect(sent).toHaveLength(1);
    }).pipe(Effect.scoped),
  );

  it.effect('is not held as it was sent, which can be large', () =>
    Effect.gen(function* () {
      const { open, sent } = yield* start(() => imageReply());
      yield* (yield* open(1, 'original')).leave;
      yield* open(1, 'original');
      expect(sent).toHaveLength(2);
    }).pipe(Effect.scoped),
  );

  it.effect('makes room for later ones, the one seen longest ago first', () =>
    Effect.gen(function* () {
      //* Given
      const third = Math.ceil(parameters.chatImage.held / 3 / (4 / 3)) + 1024;
      const heavy = new Uint8Array(third);
      heavy.set(pngOf(8, 8));
      const { open, sent } = yield* start(() => imageReply(heavy));
      /** Until it is loaded, as so much of it takes a while to turn into text. */
      const see = (n: number) =>
        Effect.gen(function* () {
          const { told, leave } = yield* open(n);
          while (told.at(-1) !== 'loaded') yield* settled;
          yield* leave;
        });
      for (const n of [1, 2, 1, 3]) yield* see(n);
      expect(sent).toHaveLength(3);

      //* When
      yield* see(1);
      yield* see(2);

      //* Then
      expect(sent.map((path) => path.split('/')[0]?.at(-1))).toEqual(['1', '2', '3', '2']);
    }).pipe(Effect.scoped),
  );

  it.effect('is not there for another account', () =>
    Effect.gen(function* () {
      const { open, show, sent, answerWith } = yield* start(() => imageReply());
      yield* (yield* open(1)).leave;
      yield* show('bob');
      answerWith(() => new Response(null, { status: 404 }));
      expect((yield* open(1, 'download', 'bob')).told.at(-1)).toBe('failed');
      expect(sent).toHaveLength(2);
    }).pipe(Effect.scoped),
  );

  /** Two images that failed without a connection, which is then back. */
  const offline = Effect.gen(function* () {
    const phone = yield* start(transportFailure);
    const [one, two] = [yield* phone.open(1), yield* phone.open(2)];
    yield* TestClock.adjust(parameters.waitLimit);
    yield* settled;
    expect([one.told.at(-1), two.told.at(-1)]).toEqual(['failed', 'failed']);
    phone.answerWith(() => imageReply());
    return { ...phone, one, two };
  });

  it.effect('that failed loads again with the others when the person asks', () =>
    Effect.gen(function* () {
      const { one, two, loadAgain } = yield* offline;
      yield* loadAgain;
      expect(one.told).toEqual(['loading', 'failed', 'loading', 'loaded']);
      expect(two.told.at(-1)).toBe('loaded');
    }).pipe(Effect.scoped),
  );

  it.effect('that failed loads again by itself once live updates run', () =>
    Effect.gen(function* () {
      const { one, accept } = yield* offline;
      yield* accept;
      expect(one.told.at(-1)).toBe('loaded');
    }).pipe(Effect.scoped),
  );

  it.effect('is shown as it was sent when the server cannot make the smaller copy it names', () =>
    Effect.gen(function* () {
      const { open, sent } = yield* start(({ url }) =>
        url.endsWith('/thumbnail') ? new Response(null, { status: 404 }) : imageReply(),
      );
      const { told } = yield* open(1, 'thumbnail');
      expect(told).toEqual(['loading', 'loaded']);
      expect(sent).toEqual([`${fileOf(1)}/thumbnail`, `${fileOf(1)}/original`]);
    }).pipe(Effect.scoped),
  );

  it.effect('that the person may not read is not asked for again', () =>
    Effect.gen(function* () {
      const { open, loadAgain, sent } = yield* start(() => new Response(null, { status: 404 }));
      const { told } = yield* open(1);
      yield* loadAgain;
      expect(told).toEqual(['loading', 'failed']);
      expect(sent).toHaveLength(1);
    }).pipe(Effect.scoped),
  );

  it.effect('stops loading as it leaves the screen, and gives its place to the next', () =>
    Effect.gen(function* () {
      const { open, answerWith } = yield* start(() => Effect.never);
      for (let n = 1; n <= parameters.imagesAtOnce; n += 1) yield* (yield* open(n)).leave;
      answerWith(() => imageReply());
      expect((yield* open(9)).told.at(-1)).toBe('loaded');
    }).pipe(Effect.scoped),
  );
});
