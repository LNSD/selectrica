import { Context, Data, Effect, Layer, Option, type Redacted, Result, Stream } from 'effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import type * as HttpClientResponse from 'effect/http/HttpClientResponse';
import { type ApiRoot, absoluteFrom, parseUrl, redirectStatuses, rootText } from './api-root';
import { authorizationHeader, repeatedStatuses, repeatSchedule } from './call';
import { Credential, RefusedCredential } from './credential';
import type { FileId } from './files';
import { imageSize } from './image-size';
import { parameters } from './parameters';
import { runOn } from './server';

/**
 * The client every image is loaded on, which adds nothing of the app's by itself: no sign-in, cookie, client identity or
 * `X-Request-ID`, to any host (adr-019 decision 1, adr-020 decision 1). It follows no redirect, so each one is checked
 * before anything is sent to it. Only `fileImageLoad` gives a request the sign-in.
 */
export class ImageClient extends Context.Service<ImageClient, HttpClient.HttpClient>()(
  'client/ImageClient',
) {}

/** An image client over the given `HttpClient`, which must follow no redirect and add no header or cookie itself. */
export const over = <E, R>(http: Layer.Layer<HttpClient.HttpClient, E, R>) =>
  Layer.effect(
    ImageClient,
    Effect.map(
      HttpClient.HttpClient,
      // A span of the request would hold the address, and a redirect's target among the reply's headers, which are
      // never recorded (adr-019 decision 10). With no span no trace header is sent either.
      HttpClient.transform((response) =>
        response.pipe(
          Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
          Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        ),
      ),
    ),
  ).pipe(Layer.provide(http));

/**
 * An image client over the given `fetch`, which must honour `redirect: 'manual'` and `credentials: 'omit'`. Its layer is
 * fresh, so it is built with its own `fetch` and options beside the app's transport, which uses the same
 * `FetchHttpClient.layer`.
 */
export const overFetch = (fetch: typeof globalThis.fetch) =>
  over(
    Layer.fresh(FetchHttpClient.layer).pipe(
      Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetch)),
      Layer.provide(
        Layer.succeed(FetchHttpClient.RequestInit, { redirect: 'manual', credentials: 'omit' }),
      ),
    ),
  );

/** Why an image did not load. The names go to the record as they are, so none may carry an address. */
export type ImageProblem =
  | 'unreachable'
  | 'timed out'
  | 'error status'
  | 'redirect refused'
  | 'too many redirects'
  | 'not an image'
  | 'too large'
  /** Of a file of a conversation alone, as no other image is asked for with the sign-in. */
  | 'signed out'
  | 'not available';

/** An image that did not load. It holds no cause: the client's own errors quote the address. */
export class ImageFailed extends Data.TaggedError('ImageFailed')<{
  readonly problem: ImageProblem;
  readonly repeatable: boolean;
  /** The status the server refused with. */
  readonly status?: number;
}> {}

const failed = (problem: ImageProblem, repeatable = false) =>
  new ImageFailed({ problem, repeatable });

/**
 * Where the server serves an uploaded image, under a signature that is its only credential (upstream
 * `server/internal/handler/avatar.go`, read at `bfdc2dc`).
 */
const signedPath = '/api/avatars/';

const portOf = ({ scheme, port }: ApiRoot) => port ?? (scheme === 'https' ? 443 : 80);

const sameOrigin = (a: ApiRoot, b: ApiRoot) =>
  a.scheme === b.scheme && a.host === b.host && portOf(a) === portOf(b);

/** Whether something may be sent to `root` for an image that `server` lists. */
type MayLoadFrom = (server: ApiRoot, root: ApiRoot) => boolean;

/** Any host over HTTPS, but over plain HTTP only the server's own origin (adr-019 decision 3). */
const anySecureHost: MayLoadFrom = (server, root) =>
  root.scheme === 'https' || sameOrigin(server, root);

interface Target {
  readonly root: ApiRoot;
  readonly path: string;
}

const targetOf = (server: ApiRoot, url: string, mayLoadFrom: MayLoadFrom): Option.Option<Target> =>
  Option.filter(Result.getSuccess(parseUrl(url)), ({ root }) => mayLoadFrom(server, root));

/** The path and query of an absolute address, whatever its host: a server's public address need not be one we accept. */
const pathOf = (address: string) => /^https?:\/\/[^/?#\\]+(\/.*)$/is.exec(address)?.[1];

/**
 * Where a listed image is loaded from (adr-019 decisions 2 and 3): a signed path from the server the app talks to,
 * whatever host the address names, and any other address as given. None when the address cannot be used, so nothing is
 * sent.
 */
const firstTarget = (server: ApiRoot, listed: string, mayLoadFrom: MayLoadFrom) => {
  const address = listed.trim();
  const path = pathOf(address);
  return targetOf(
    server,
    absoluteFrom(server, path?.startsWith(signedPath) ? path : address),
    mayLoadFrom,
  );
};

/** Where a redirect leads; none when it is refused: a downgrade from HTTPS, or a host the image may not come from. */
const nextTarget = (server: ApiRoot, from: ApiRoot, location: string, mayLoadFrom: MayLoadFrom) =>
  Option.filter(
    targetOf(server, absoluteFrom(from, location), mayLoadFrom),
    ({ root }) => from.scheme === 'http' || root.scheme === 'https',
  );

/** Where an image may come from, how much of it is read, and how many redirects lead to it. */
interface Limits {
  readonly mayLoadFrom: MayLoadFrom;
  readonly bytes: number;
  readonly side: number;
  readonly redirects: number;
}

/** The credential a request carries, for a file of the person's own server alone. */
type SignIn = Option.Option<Redacted.Redacted<string>>;

/**
 * Asks for the image. `no-store` keeps the reply out of the platform's HTTP cache on disk, which sign-out would not
 * reach (adr-019 decision 7).
 *
 * @server since Multica v0.4.14
 */
const ask = ({ root, path }: Target, signIn: SignIn) =>
  Effect.gen(function* () {
    const client = (yield* ImageClient).pipe(HttpClient.withScope);
    const plain = HttpClientRequest.get(`${rootText(root)}${path}`, {
      headers: { 'cache-control': 'no-store' },
    });
    const request = Option.match(signIn, {
      onNone: () => plain,
      onSome: (secret) => authorizationHeader(plain, secret),
    });
    return yield* Effect.mapError(client.execute(request), () => failed('unreachable', true));
  });

const follow = (server: ApiRoot, first: Target, limits: Limits, signIn: SignIn) =>
  Effect.gen(function* () {
    let target = first;
    for (let hop = 0; hop <= limits.redirects; hop += 1) {
      // The sign-in is for the first address alone: where a redirect leads never gets it.
      const response = yield* ask(target, hop === 0 ? signIn : Option.none());
      const { location } = response.headers;
      if (!redirectStatuses.has(response.status) || location === undefined) return response;
      const next = nextTarget(server, target.root, location, limits.mayLoadFrom);
      if (Option.isNone(next)) return yield* failed('redirect refused');
      target = next.value;
    }
    return yield* failed('too many redirects');
  });

/** The reply's bytes, read only up to the size limit: a server's stated length is only a claim. */
const bytesOf = (response: HttpClientResponse.HttpClientResponse, limits: Limits) =>
  Effect.gen(function* () {
    const chunks: Array<Uint8Array> = [];
    let size = 0;
    yield* response.stream.pipe(
      Stream.mapError(() => failed('unreachable', true)),
      Stream.runForEach((chunk) => {
        chunks.push(chunk);
        size += chunk.length;
        return size > limits.bytes ? Effect.fail(failed('too large')) : Effect.void;
      }),
    );
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.length;
    }
    return bytes;
  });

const attempt = (server: ApiRoot, target: Target, limits: Limits, signIn: SignIn = Option.none()) =>
  Effect.gen(function* () {
    const response = yield* follow(server, target, limits, signIn).pipe(
      Effect.timeoutOrElse({
        duration: parameters.attemptLimit,
        orElse: () => Effect.fail(failed('timed out', true)),
      }),
    );
    if (response.status !== 200)
      return yield* new ImageFailed({
        problem: 'error status',
        repeatable: repeatedStatuses.has(response.status),
        status: response.status,
      });
    const bytes = yield* bytesOf(response, limits);
    const size = imageSize(bytes);
    if (Option.isNone(size)) return yield* failed('not an image');
    if (Math.max(size.value.width, size.value.height) > limits.side)
      return yield* failed('too large');
    return bytes;
  }).pipe(Effect.scoped);

/** `load` as a read, with a read's repeats and its limit for all of them (adr-004 decision 8). */
const asRead = <R>(load: Effect.Effect<Uint8Array, ImageFailed, R>) =>
  load.pipe(
    Effect.retry({
      schedule: repeatSchedule,
      times: parameters.repeats.times,
      while: ({ repeatable }) => repeatable,
    }),
    Effect.timeoutOrElse({
      duration: parameters.waitLimit,
      orElse: () => Effect.fail(failed('timed out')),
    }),
  );

/** The load of an image at an address a server lists; none when the app may not load from it. */
export type ImageLoad = (
  serverUrl: string,
  listed: string,
) => Option.Option<Effect.Effect<Uint8Array, ImageFailed, ImageClient>>;

/**
 * The load of an image from `listed`, the `avatar_url` its server at `serverUrl` gave; none when that is no address the
 * app may load from, and nothing is then sent (adr-019 decision 4).
 *
 * The load is a read, with a read's limits and repeats (adr-004 decision 8). A repeat starts again from the listed
 * address, since a redirect's target expires.
 */
const loadWithin =
  (limits: Limits): ImageLoad =>
  (serverUrl, listed) =>
    Option.gen(function* () {
      const server = (yield* Result.getSuccess(parseUrl(serverUrl))).root;
      const target = yield* firstTarget(server, listed, limits.mayLoadFrom);
      return asRead(attempt(server, target, limits));
    });

/** The load of a workspace's logo. */
export const logoLoad = loadWithin({ ...parameters.logo, mayLoadFrom: anySecureHost });

/**
 * The load of the signed-in person's picture: a logo's, but from the server's own origin alone, redirects included
 * (adr-019 decision 13).
 */
export const personPictureLoad = loadWithin({ ...parameters.logo, mayLoadFrom: sameOrigin });

/**
 * The load of an agent's picture: a logo's, within tighter limits (adr-020 decisions 1 and 8). None for an emoji too,
 * which `emojiOf` reads.
 *
 * @server since Multica v0.1.8
 */
export const pictureLoad = loadWithin({ ...parameters.agentPicture, mayLoadFrom: anySecureHost });

/**
 * Which copy of a file is asked for. The server has the first two for a large image alone: a smaller copy, and the image as
 * it was sent, which it hands out itself. `download` is there for every file, and can lead to the server's storage.
 */
export type FileCopy = 'thumbnail' | 'original' | 'download';

/** No other address than the one the app makes. */
const nowhereElse: MayLoadFrom = () => false;

/** What a refusal says of a file: the server answers for one the person may not read as for one that is gone. */
const refusedFile = (failure: ImageFailed) => {
  if (failure.status === 401) return failed('signed out');
  return failure.status === 403 || failure.status === 404 ? failed('not available') : failure;
};

/**
 * The load of an image a conversation holds, as the signed-in person. Its address is made here, from the server the
 * credential was issued by and the file's ID, so the credential goes to its issuer alone (adr-014 decision 7). No redirect
 * is followed, and a refused credential is signalled as any call signals it (adr-004 decision 13).
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const fileImageLoad = (id: FileId, copy: FileCopy) =>
  Effect.gen(function* () {
    const credential = yield* (yield* Credential).current.pipe(
      Effect.catchTag('CredentialUnavailable', () => Effect.fail(failed('signed out'))),
    );
    if (Option.isNone(credential)) return yield* failed('signed out');
    const { secret, server } = credential.value;
    const parsed = Result.getSuccess(parseUrl(server.url));
    if (Option.isNone(parsed)) return yield* failed('not available');
    const { root } = parsed.value;
    const limits = { ...parameters.chatImage, mayLoadFrom: nowhereElse };
    const target = { root, path: `/api/attachments/${id}/${copy}` };
    const refused = yield* RefusedCredential;
    return yield* runOn(
      server,
      asRead(attempt(root, target, limits, Option.some(secret))).pipe(
        Effect.mapError(refusedFile),
        Effect.tapError(({ problem }) =>
          problem === 'signed out' ? refused.signal(credential) : Effect.void,
        ),
      ),
    );
  });
