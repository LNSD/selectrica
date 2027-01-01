// The recorded-exchange check of adr-006 decision 13: with no server, the client still builds each recorded request
// and still makes of each recorded reply what the outcome says, at both bounds.
import { Effect, Exit, Fiber, Layer, Option } from 'effect';
import { type HttpClientRequest, UrlParams } from 'effect/http';
import { TestClock } from 'effect/testing';
import { Credential } from '../../src/client/credential';
import type { ClientFailure } from '../../src/client/failure';
import { type ImageClient, over as imageClientOver } from '../../src/client/image';
import type { Part } from '../../src/client/paging';
import { parameters } from '../../src/client/parameters';
import type { ClientServices } from '../../src/client/services';
import {
  type Answer,
  answering,
  clientLayer,
  fixedCredential,
} from '../../src/client/test-transport';
import { isUnreadable } from '../../src/client/tolerant';
import { type Exchange, isImage } from './exchange';
import {
  type ComparedHeader,
  comparedHeaders,
  type Outcome,
  onRoute,
  type RouteId,
  routes,
} from './outcomes';

type Call = Effect.Effect<unknown, ClientFailure, ClientServices | ImageClient>;
/** Each route's call; a route inside a workspace builds it from the workspace stored with the exchange. */
export type RouteCalls = Readonly<Record<RouteId, Call | ((exchange: Exchange) => Call)>>;
export type Release = { readonly tag: string; readonly sha: string };
export type Bounds = { readonly lower: Release; readonly upper: Release };
/** The stored exchanges, by bound tag, then by outcome ID. */
export type Recorded = ReadonlyMap<string, ReadonlyMap<string, Exchange>>;

export interface Report {
  /** The stored exchanges are unsound: a wrong bound, a request the client no longer builds, a reply that no longer decodes. A defect; gates a merge. */
  readonly problems: ReadonlyArray<string>;
  /** Owed outcomes with no exchange at a bound: the claim is not met there. Blocks a release, not a merge (adr-006 decision 13). */
  readonly missing: ReadonlyArray<string>;
  /** Outcomes with no exchange at a bound, with the reason decision 30 gives, shown beside the result. */
  readonly unproven: ReadonlyArray<string>;
}

const serverUrl = 'https://bound.test';
// A placeholder; the stored exchange names only the kind of credential it was sent under.
const placeholderToken = 'mul_recorded';

/** Where the next page of an agent's runs starts (adr-004 decision 35). */
export const nextPageHeader = 'x-agent-tasks-next-cursor';

/**
 * A stored reply's body, as sent. One with no body, such as a 204, has none; an image is stored in Base64, and the text
 * of a reply that is not declared as JSON, such as a refusal's, as it came.
 */
const bodyOf = ({ body, contentType }: Exchange['response']) => {
  if (body === null) return null;
  if (typeof body !== 'string' || contentType.startsWith('application/json'))
    return JSON.stringify(body);
  return isImage(contentType) ? new Uint8Array(Buffer.from(body, 'base64')) : body;
};

/** Runs the client's call for a route over the stored reply, and returns the request it built and its exit. */
const replay = (exchange: Exchange, call: Call) =>
  Effect.gen(function* () {
    let sent: HttpClientRequest.HttpClientRequest | undefined;
    const answer: Answer = (request) => {
      sent = request;
      return new Response(bodyOf(exchange.response), {
        status: exchange.response.status,
        headers: {
          'content-type': exchange.response.contentType,
          ...(exchange.response.next === undefined
            ? {}
            : { [nextPageHeader]: exchange.response.next }),
        },
      });
    };
    const layer = Layer.merge(
      clientLayer(answer, {
        url: serverUrl,
        os: exchange.inputs.os,
        credential:
          exchange.inputs.credential === 'none'
            ? Layer.succeed(Credential, { current: Effect.succeed(Option.none()) })
            : fixedCredential(placeholderToken),
      }),
      imageClientOver(answering(answer)),
    );
    // A reply the client repeats, such as a 503, runs its delays on the test clock.
    const fiber = yield* Effect.forkChild(Effect.exit(Effect.provide(call, layer)));
    yield* TestClock.adjust(parameters.waitLimit);
    const exit = yield* Fiber.join(fiber);
    return { request: sent, exit };
  });

const expectedHeader = (exchange: Exchange, route: RouteId, header: ComparedHeader) => {
  if (route === 'avatar' || route === 'agent-picture' || route === 'file-image') return undefined;
  switch (header.expect) {
    case 'storedOn':
      return header.routes.includes(route) ? exchange.request.headers[header.name] : undefined;
    case 'absent':
      return undefined;
    case 'stored':
      return exchange.request.headers[header.name];
    case 'equals':
      return header.value;
  }
};

const compareRequest = (
  exchange: Exchange,
  route: RouteId,
  template: string,
  request: HttpClientRequest.HttpClientRequest | undefined,
) => {
  if (request === undefined) return ['the client sent no request'];
  const problems: Array<string> = [];
  const url = new URL(request.url);
  const query = UrlParams.toString(request.urlParams);
  if (request.method !== exchange.request.method)
    problems.push(`method ${request.method}, recorded ${exchange.request.method}`);
  // A path with an identifier carries the one the client was given, not the recorded one: both must be the route's.
  const samePath = template.includes('{id}')
    ? onRoute(url.pathname, template)
    : url.pathname === exchange.request.path;
  if (!samePath) problems.push(`path ${url.pathname}, recorded ${exchange.request.path}`);
  if (query !== exchange.request.query)
    problems.push(`query "${query}", recorded "${exchange.request.query}"`);
  for (const header of comparedHeaders) {
    const built = request.headers[header.name];
    const wanted = expectedHeader(exchange, route, header);
    if (built !== wanted)
      problems.push(
        `header ${header.name} is ${built ?? 'absent'}, expected ${wanted ?? 'absent'}`,
      );
  }
  return problems;
};

const compareResult = (outcome: Outcome, exit: Exit.Exit<unknown, ClientFailure>) => {
  if ('decodes' in outcome.expected) {
    if (Exit.isSuccess(exit))
      // A list decodes item by item, so an item that fails leaves a placeholder rather than failing the call.
      return Array.isArray(exit.value) && exit.value.some(isUnreadable)
        ? ['an item of the reply does not decode']
        : [];
    const failure = Exit.findErrorOption(exit);
    return [
      `the reply does not decode: ${Option.match(failure, { onNone: () => 'defect', onSome: (error) => error.failure.kind })}`,
    ];
  }
  if ('page' in outcome.expected) {
    if (Exit.isFailure(exit)) return ['the page does not decode'];
    const { items, next } = exit.value as Part<unknown, string>;
    const read = Option.isSome(next) ? 'more' : 'last';
    return [
      ...(items.some(isUnreadable) ? ['an item of the reply does not decode'] : []),
      ...(read === outcome.expected.page
        ? []
        : [`the page is read as ${read}, expected ${outcome.expected.page}`]),
    ];
  }
  if ('readiness' in outcome.expected) {
    const read = Exit.isSuccess(exit) ? exit.value : 'a failure';
    return read === outcome.expected.readiness
      ? []
      : [`the reply is read as ${String(read)}, expected ${outcome.expected.readiness}`];
  }
  if ('image' in outcome.expected) {
    const ended = Exit.isSuccess(exit) ? exit.value : 'a failure';
    return ended === outcome.expected.image
      ? []
      : [`the image's load ends as ${String(ended)}, expected ${outcome.expected.image}`];
  }
  const kind = Exit.isFailure(exit)
    ? Option.getOrUndefined(Exit.findErrorOption(exit))?.failure.kind
    : 'success';
  return kind === outcome.expected.kind
    ? []
    : [`the reply is told as ${kind ?? 'a defect'}, expected ${outcome.expected.kind}`];
};

// A fixture holds no credential and no personal data (adr-006 decision 4).
const forbidden: ReadonlyArray<[string, RegExp]> = [
  ['a mul_ token', /mul_[A-Za-z0-9]{8,}/],
  ['a JWT', /eyJ[A-Za-z0-9_-]{10,}\./],
  ['an email address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
];

/** Checks every outcome at both bounds against the stored exchanges. */
export const check = (
  bounds: Bounds,
  outcomes: ReadonlyArray<Outcome>,
  recorded: Recorded,
  calls: RouteCalls,
) =>
  Effect.gen(function* () {
    const problems: Array<string> = [];
    const unproven: Array<string> = [];
    const missing: Array<string> = [];
    for (const [bound, release] of [
      ['lower', bounds.lower],
      ['upper', bounds.upper],
    ] as const) {
      const stored = recorded.get(release.tag) ?? new Map<string, Exchange>();
      for (const outcome of outcomes) {
        const where = `${outcome.id} at ${release.tag}`;
        const status = outcome[bound];
        const exchange = stored.get(outcome.id);
        if (exchange === undefined) {
          if (status.status !== 'owed')
            unproven.push(`${where}: ${status.status}, ${status.reason}`);
          else missing.push(`${where}: owed, no exchange is stored`);
          continue;
        }
        if (exchange.release.tag !== release.tag || exchange.release.sha !== release.sha)
          problems.push(
            `${where}: names ${exchange.release.tag} ${exchange.release.sha}, not ${release.tag} ${release.sha}`,
          );
        const route = routes[outcome.route];
        if (exchange.request.method !== route.method || !onRoute(exchange.request.path, route.path))
          problems.push(
            `${where}: recorded for ${exchange.request.method} ${exchange.request.path}, not ${route.method} ${route.path}`,
          );
        const text = JSON.stringify(exchange);
        for (const [what, pattern] of forbidden)
          if (pattern.test(text)) problems.push(`${where}: holds ${what}`);
        const call = calls[outcome.route];
        const { request, exit } = yield* replay(
          exchange,
          typeof call === 'function' ? call(exchange) : call,
        );
        for (const problem of [
          ...compareRequest(exchange, outcome.route, route.path, request),
          ...compareResult(outcome, exit),
        ])
          problems.push(`${where}: ${problem}`);
      }
      for (const id of stored.keys())
        if (!outcomes.some((outcome) => outcome.id === id))
          problems.push(
            `${id} at ${release.tag}: stored for an outcome adr-004 decision 30 does not list`,
          );
    }
    return { problems, missing, unproven } satisfies Report;
  });
