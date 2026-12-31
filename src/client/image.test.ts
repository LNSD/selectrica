/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Fiber, Layer, Option, Ref, Tracer } from 'effect';
import type { HttpClientRequest } from 'effect/http';
import { TestClock } from 'effect/testing';
import { Credential } from './credential';
import { FileId } from './files';
import {
  type FileCopy,
  fileImageLoad,
  type ImageFailed,
  type ImageLoad,
  type ImageProblem,
  logoLoad,
  over,
  overFetch,
  personPictureLoad,
  pictureLoad,
} from './image';
import { parameters } from './parameters';
import { imageReply, pngOf, redirectTo } from './test-images';
import {
  type Answer,
  answering,
  clientServices,
  recordedRefusals,
  testServerUrl,
  testToken,
  transportFailure,
} from './test-transport';

const cloud = 'https://multica.test';
const home = 'http://192.168.1.20:8080';
const signed = '/api/avatars/sig/users/u/logo.png';

/** Loads a logo and gives how it ended with the address of every request, in order. */
const load = (
  server: string,
  listed: string,
  answer: Answer = () => imageReply(),
  loadOf: ImageLoad = logoLoad,
) =>
  Effect.gen(function* () {
    const sent: Array<string> = [];
    const loading = loadOf(server, listed);
    if (Option.isNone(loading)) return { sent, end: 'no usable address' as const };
    const recording: Answer = (request) => {
      sent.push(request.url);
      return answer(request);
    };
    const fiber = yield* Effect.forkChild(
      Effect.result(Effect.provide(loading.value, over(answering(recording)))),
    );
    // Past every repeat and limit; a load that ends sooner is unaffected.
    yield* TestClock.adjust(parameters.waitLimit);
    const result = yield* Fiber.join(fiber);
    const end: 'loaded' | ImageProblem =
      result._tag === 'Success' ? 'loaded' : (result.failure as ImageFailed).problem;
    return { sent, end };
  });

/** Answers each address with its own reply, and any other with an image. */
const at =
  (replies: Record<string, () => Response>): Answer =>
  ({ url }) =>
    (replies[url] ?? imageReply)();

describe('the address of a logo', () => {
  it.effect.each([
    ['a signed path', cloud, signed, `${cloud}${signed}`],
    ['a signed path on a server over http', home, signed, `${home}${signed}`],
    [
      "a signed path behind the server's public address",
      home,
      `https://public.test${signed}`,
      `${home}${signed}`,
    ],
    [
      'a signed path behind a public address on http',
      home,
      `http://public.test${signed}`,
      `${home}${signed}`,
    ],
    ['another path on the server', cloud, '/files/logo.png', `${cloud}/files/logo.png`],
    [
      'an https address on another host',
      home,
      'https://cdn.test/a.png?v=a%2Fb',
      'https://cdn.test/a.png?v=a%2Fb',
    ],
    ["an http address of the server's own origin", home, `${home}/logo.png`, `${home}/logo.png`],
    [
      'its own origin with the default port spelled out',
      'http://10.0.0.2',
      'http://10.0.0.2:80/a.png',
      'http://10.0.0.2:80/a.png',
    ],
  ])('is asked for %s', ([, server, listed, expected]) =>
    Effect.gen(function* () {
      expect(yield* load(server, listed)).toEqual({ sent: [expected], end: 'loaded' });
    }),
  );

  it.effect.each([
    ['empty', home, ''],
    ['an emoji', home, 'emoji:🦊'],
    ['the image itself', home, 'data:image/png;base64,iVBORw0KGgo='],
    ['another scheme', home, 'ftp://cdn.test/a.png'],
    ['http on another host', home, 'http://192.168.1.21:8080/a.png'],
    ['http on another port of the server', home, 'http://192.168.1.20:9000/a.png'],
    ['http while the server is on https', 'https://10.0.0.2', 'http://10.0.0.2/a.png'],
    ['a host hidden behind a user name', home, 'https://cdn.test@192.168.1.1/a.png'],
  ])('is not usable when it is %s, and nothing is sent', ([, server, listed]) =>
    Effect.gen(function* () {
      expect(yield* load(server, listed)).toEqual({ sent: [], end: 'no usable address' });
    }),
  );
});

describe('a logo request', () => {
  it.effect('carries nothing of the app to the server, another host or a redirect', () =>
    Effect.gen(function* () {
      //* Given
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];
      const answer: Answer = (request) => {
        requests.push(request);
        return at({ [`${cloud}${signed}`]: () => redirectTo('https://store.test/a?sig=1') })(
          request,
        );
      };

      //* When
      yield* load(cloud, signed, answer);
      yield* load(cloud, 'https://cdn.test/a.png', answer);

      //* Then
      expect(requests.map(({ url }) => new URL(url).host)).toEqual([
        'multica.test',
        'store.test',
        'cdn.test',
      ]);
      for (const { headers } of requests)
        expect({ ...headers }).toEqual({ 'cache-control': 'no-store' });
    }),
  );

  it.effect('has the platform send no cookie, follow no redirect and keep no copy', () =>
    Effect.gen(function* () {
      //* Given
      const calls: Array<RequestInit | undefined> = [];
      const fetch: typeof globalThis.fetch = async (_, init) => {
        calls.push(init);
        return imageReply();
      };

      //* When
      yield* Option.getOrThrow(logoLoad(cloud, signed)).pipe(Effect.provide(overFetch(fetch)));

      //* Then
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ credentials: 'omit', redirect: 'manual', method: 'GET' });
      expect({ ...calls[0]?.headers }).toEqual({ 'cache-control': 'no-store' });
    }),
  );
});

describe('the trace of a logo load', () => {
  it.effect('holds no span of a request, whose address and redirect are private', () =>
    Effect.gen(function* () {
      //* Given
      const spans: Array<string> = [];
      const tracer = Tracer.make({
        span: (options) => {
          spans.push(options.name);
          return new Tracer.NativeSpan(options);
        },
      });
      const answer = at({ [`${cloud}${signed}`]: () => redirectTo('https://store.test/a?sig=1') });

      //* When
      const loaded = yield* load(cloud, signed, answer).pipe(
        Effect.withSpan('around'),
        Effect.withTracer(tracer),
      );

      //* Then
      expect(loaded.end).toBe('loaded');
      expect(spans).toEqual(['around']);
    }),
  );
});

describe('a redirect of a logo', () => {
  const from = `${home}${signed}`;

  it.effect.each([
    [
      'https on another host',
      'https://store.test/a.png?X-Sig=a%2Bb',
      'https://store.test/a.png?X-Sig=a%2Bb',
    ],
    ["http on the server's own origin", `${home}/moved.png`, `${home}/moved.png`],
    ['a path', '/moved.png', `${home}/moved.png`],
    [
      'a signed path on another host, as sent',
      `https://public.test${signed}`,
      `https://public.test${signed}`,
    ],
  ])('is followed from http to %s', ([, location, target]) =>
    Effect.gen(function* () {
      const loaded = yield* load(home, signed, at({ [from]: () => redirectTo(location) }));
      expect(loaded).toEqual({ sent: [from, target], end: 'loaded' });
    }),
  );

  it.effect.each([
    ['http on another host', home, signed, 'http://192.168.1.21/a.png'],
    ['another scheme', home, signed, 'file:///etc/hosts'],
    [
      "http from https, the server's own origin included",
      home,
      'https://cdn.test/a.png',
      `${home}/a.png`,
    ],
  ])('is refused to %s, and nothing is sent there', ([, server, listed, location]) =>
    Effect.gen(function* () {
      const loaded = yield* load(server, listed, () => redirectTo(location));
      expect(loaded.end).toBe('redirect refused');
      expect(loaded.sent).toHaveLength(1);
    }),
  );

  it.effect('is not followed without end', () =>
    Effect.gen(function* () {
      const loaded = yield* load(cloud, signed, () => redirectTo('/again'));
      expect(loaded.end).toBe('too many redirects');
      expect(loaded.sent).toHaveLength(parameters.logo.redirects + 1);
    }),
  );
});

describe('the load of a logo', () => {
  const { bytes: maxBytes, side } = parameters.logo;
  const oversized = () => {
    const image = new Uint8Array(maxBytes + 1);
    image.set(pngOf(64, 64));
    return imageReply(image);
  };

  it.effect.each<readonly [string, () => Response, ImageProblem]>([
    ['a refusal', () => new Response(null, { status: 401 }), 'error status'],
    [
      'an SVG',
      () => new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }),
      'not an image',
    ],
    [
      'a page sent as an image',
      () => imageReply(new TextEncoder().encode('<html>')),
      'not an image',
    ],
    ['more bytes than the limit', oversized, 'too large'],
    ['an image too wide to draw', () => imageReply(pngOf(side + 1, 1)), 'too large'],
    ['an image too tall to draw', () => imageReply(pngOf(1, side + 1)), 'too large'],
  ])('fails once on %s', ([, reply, problem]) =>
    Effect.gen(function* () {
      const loaded = yield* load(cloud, signed, reply);
      expect(loaded).toEqual({ sent: [`${cloud}${signed}`], end: problem });
    }),
  );

  it.effect('takes an image as large as the limits', () =>
    Effect.gen(function* () {
      const image = new Uint8Array(maxBytes);
      image.set(pngOf(side, side));
      expect((yield* load(cloud, signed, () => imageReply(image))).end).toBe('loaded');
    }),
  );

  it.effect.each<readonly [string, Answer]>([
    ['a dropped request', transportFailure],
    ['a 503', () => new Response(null, { status: 503 })],
    ['a request with no reply', () => Effect.never],
  ])('starts again from the listed address after %s at a redirect', ([, broken]) =>
    Effect.gen(function* () {
      //* Given
      let failures = 1;
      const answer: Answer = (request) => {
        if (request.url === `${cloud}${signed}`) return redirectTo('https://store.test/a.png');
        failures -= 1;
        return failures === 0 ? broken(request) : imageReply();
      };

      //* When
      const loaded = yield* load(cloud, signed, answer);

      //* Then
      const once = [`${cloud}${signed}`, 'https://store.test/a.png'];
      expect(loaded).toEqual({ sent: [...once, ...once], end: 'loaded' });
    }),
  );

  it.effect('joins an image that arrives in parts', () =>
    Effect.gen(function* () {
      //* Given
      const image = pngOf(64, 64);
      const parts = [image.slice(0, 10), image.slice(10, 25), image.slice(25)];
      const body = new ReadableStream({
        start: (stream) => {
          for (const part of parts) stream.enqueue(part);
          stream.close();
        },
      });

      //* When
      const loaded = yield* Option.getOrThrow(logoLoad(cloud, signed)).pipe(
        Effect.provide(over(answering(() => new Response(body)))),
      );

      //* Then
      expect(loaded).toEqual(image);
    }),
  );

  it.effect('starts again when the connection drops inside the image', () =>
    Effect.gen(function* () {
      //* Given
      const cut = () =>
        new Response(new ReadableStream({ pull: (stream) => stream.error(new Error('dropped')) }));
      let first = true;
      const answer: Answer = () => {
        const reply = first ? cut() : imageReply();
        first = false;
        return reply;
      };

      //* When
      const loaded = yield* load(cloud, signed, answer);

      //* Then
      expect(loaded).toEqual({ sent: [`${cloud}${signed}`, `${cloud}${signed}`], end: 'loaded' });
    }),
  );

  it.effect('gives up after the repeats of a read', () =>
    Effect.gen(function* () {
      const loaded = yield* load(cloud, signed, transportFailure);
      expect(loaded.end).toBe('unreachable');
      expect(loaded.sent).toHaveLength(1 + parameters.repeats.times);
    }),
  );

  it.effect('ends at the wait limit when the image never finishes', () =>
    Effect.gen(function* () {
      const stuck = new Response(
        new ReadableStream({ start: (body) => body.enqueue(pngOf(1, 1)) }),
      );
      expect((yield* load(cloud, signed, () => stuck)).end).toBe('timed out');
    }),
  );
});

describe('the signed-in person’s picture', () => {
  const loadPicture = (server: string, listed: string, answer?: Answer) =>
    load(server, listed, answer, personPictureLoad);

  it.effect.each([
    ['a signed path', cloud, signed, `${cloud}${signed}`],
    [
      "a signed path behind the server's public address",
      home,
      `https://public.test${signed}`,
      `${home}${signed}`,
    ],
    [
      "an address of the server's own origin",
      cloud,
      `${cloud}/files/a.png`,
      `${cloud}/files/a.png`,
    ],
  ])('is asked for at %s, from the server alone', ([, server, listed, expected]) =>
    Effect.gen(function* () {
      expect(yield* loadPicture(server, listed)).toEqual({ sent: [expected], end: 'loaded' });
    }),
  );

  it.effect.each([
    ['another host', 'https://lh3.example.test/a/person.png'],
    ['another port of the server', `${cloud}:8443/a.png`],
    ['the server’s host over http', `${cloud.replace('https:', 'http:')}/a.png`],
  ])('is not usable on %s, and nothing is sent', ([, listed]) =>
    Effect.gen(function* () {
      expect(yield* loadPicture(cloud, listed)).toEqual({ sent: [], end: 'no usable address' });
    }),
  );

  it.effect('follows a redirect on the server, and sends nothing to where one leaves it', () =>
    Effect.gen(function* () {
      const within = `${cloud}/files/a.png`;
      const replies = {
        [`${cloud}${signed}`]: () => redirectTo('/files/a.png'),
        [within]: () => redirectTo('https://store.test/a?sig=1'),
      };
      expect(yield* loadPicture(cloud, signed, at(replies))).toEqual({
        sent: [`${cloud}${signed}`, within],
        end: 'redirect refused',
      });
      expect(
        (yield* loadPicture(
          cloud,
          signed,
          at({ [`${cloud}${signed}`]: () => redirectTo('/files/a.png') }),
        )).end,
      ).toBe('loaded');
    }),
  );
});

describe('an agent’s picture', () => {
  const loadPicture = (listed: string, answer?: Answer) => load(home, listed, answer, pictureLoad);

  it.effect('is asked for with nothing of the app, on the person’s own server or another', () =>
    Effect.gen(function* () {
      //* Given
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];
      const answer: Answer = (request) => {
        requests.push(request);
        return at({ [`${home}${signed}`]: () => redirectTo('https://store.test/a?sig=1') })(
          request,
        );
      };

      //* When
      yield* loadPicture('/api/agent-avatars/v1/525.png', answer);
      yield* loadPicture(`https://public.test${signed}`, answer);
      yield* loadPicture('https://cdn.test/a.png', answer);

      //* Then
      expect(requests.map(({ url }) => url)).toEqual([
        `${home}/api/agent-avatars/v1/525.png`,
        `${home}${signed}`,
        'https://store.test/a?sig=1',
        'https://cdn.test/a.png',
      ]);
      for (const { headers } of requests)
        expect({ ...headers }).toEqual({ 'cache-control': 'no-store' });
    }),
  );

  it.effect('at the default path of another host is loaded from that host', () =>
    Effect.gen(function* () {
      const listed = 'https://elsewhere.test/api/agent-avatars/v1/1.png';
      expect(yield* loadPicture(listed)).toEqual({ sent: [listed], end: 'loaded' });
    }),
  );

  it.effect.each([
    ['of 2 MiB', () => imageReply(padded(2 * 1024 * 1024)), 'loaded'],
    ['over 2 MiB', () => imageReply(padded(2 * 1024 * 1024 + 1)), 'too large'],
    ['2048 pixels long', () => imageReply(pngOf(2048, 10)), 'loaded'],
    ['over 2048 pixels long', () => imageReply(pngOf(10, 2049)), 'too large'],
  ] as const)('%s ends as %s', ([, answer, end]) =>
    Effect.gen(function* () {
      expect((yield* loadPicture('https://cdn.test/a.png', answer)).end).toBe(end);
    }),
  );
});

/** An image file of the given size. */
const padded = (size: number) => {
  const bytes = new Uint8Array(size);
  bytes.set(pngOf(64, 64));
  return bytes;
};

describe('an image of a conversation', () => {
  const id = FileId.make('0b9f4a52-7c1e-4d38-9a60-1f2e3d4c5b6a');
  const path = `${testServerUrl}/api/attachments/${id}`;

  /** Loads it and gives how that ended, each request with the sign-in it carried, and the sign-ins told as refused. */
  const loadFile = (
    answer: Answer,
    { copy = 'download', signedIn = true }: { copy?: FileCopy; signedIn?: boolean } = {},
  ) =>
    Effect.gen(function* () {
      const sent: Array<readonly [string, string | undefined]> = [];
      const http = answering((request) => {
        sent.push([request.url, request.headers.authorization]);
        return answer(request);
      });
      const refusals = yield* Ref.make<ReadonlyArray<Option.Option<string>>>([]);
      const services = Layer.merge(
        clientServices(http, {
          refused: recordedRefusals(refusals),
          ...(!signedIn && {
            credential: Layer.succeed(Credential, { current: Effect.succeedNone }),
          }),
        }),
        over(http),
      );
      const fiber = yield* Effect.forkChild(
        Effect.result(Effect.provide(fileImageLoad(id, copy), services)),
      );
      yield* TestClock.adjust(parameters.waitLimit);
      const result = yield* Fiber.join(fiber);
      return {
        sent,
        end: result._tag === 'Success' ? 'loaded' : result.failure.problem,
        refusals: (yield* Ref.get(refusals)).flatMap(Option.toArray),
      };
    });
  const signedInAs = `Bearer ${testToken}`;

  it.effect.each(['thumbnail', 'original', 'download'] as const)(
    'is asked for as the signed-in person, from their server alone: %s',
    (copy) =>
      Effect.gen(function* () {
        expect(yield* loadFile(() => imageReply(), { copy })).toEqual({
          sent: [[`${path}/${copy}`, signedInAs]],
          end: 'loaded',
          refusals: [],
        });
      }),
  );

  it.effect.each([
    'https://storage.test/file.png?signature=s',
    `${testServerUrl}/elsewhere.png`,
    '/elsewhere.png',
  ])('is not followed to %s', (location) =>
    Effect.gen(function* () {
      const { sent, end } = yield* loadFile(() => redirectTo(location));
      expect(sent).toEqual([[`${path}/download`, signedInAs]]);
      expect(end).toBe('redirect refused');
    }),
  );

  it.effect('is not asked for without a sign-in', () =>
    Effect.gen(function* () {
      const { sent, end } = yield* loadFile(() => imageReply(), { signedIn: false });
      expect(sent).toEqual([]);
      expect(end).toBe('signed out');
    }),
  );

  it.effect('tells of a refused sign-in as any request does', () =>
    Effect.gen(function* () {
      const { end, refusals } = yield* loadFile(() => new Response(null, { status: 401 }));
      expect(end).toBe('signed out');
      expect(refusals).toEqual([testToken]);
    }),
  );

  it.effect.each([403, 404])(
    'refused with %i is not available, and not asked for again',
    (status) =>
      Effect.gen(function* () {
        const { sent, end } = yield* loadFile(() => new Response(null, { status }));
        expect(end).toBe('not available');
        expect(sent).toHaveLength(1);
      }),
  );

  it.effect('is not kept past its limits', () =>
    Effect.gen(function* () {
      const { bytes, side } = parameters.chatImage;
      const heavy = new Uint8Array(bytes + 1);
      heavy.set(pngOf(8, 8));
      expect((yield* loadFile(() => imageReply(heavy))).end).toBe('too large');
      expect((yield* loadFile(() => imageReply(pngOf(side + 1, 8)))).end).toBe('too large');
      expect((yield* loadFile(() => imageReply(pngOf(side, 8)))).end).toBe('loaded');
    }),
  );
});
