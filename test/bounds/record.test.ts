// Records the exchanges of adr-004 decision 30 at both bounds and stores them as fixtures. It needs a container
// runtime and is started by hand: `just record-exchanges`. Each request is built by the app's own client code;
// setting up the test account is a use of the sign-in routes, not a claim on them (adr-006 decision 23).
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { Effect, Exit, Layer, Option, Redacted } from 'effect';
import { FetchHttpClient } from 'effect/http';
import { describe, it } from 'vitest';
import releases from '../../multica-releases.json' with { type: 'json' };
import { readAgents } from '../../src/client/agents';
import type { ClientServices } from '../../src/client/services';
import { verifyCode } from '../../src/client/sign-in';
import { clientServices, credentialFrom, credentialHere } from '../../src/client/test-transport';
import { deleteToken, TokenId } from '../../src/client/tokens';
import { calls, recordedCode, recordedEmail } from '../exchanges/calls';
import type { CredentialKind, Exchange } from '../exchanges/exchange';
import { comparedHeaders, outcomes, type RouteId } from '../exchanges/outcomes';
import {
  type BoundServer,
  fresh,
  get,
  makeToken,
  makeWorkspace,
  post,
  signInAccount,
  signInAs,
  startServer,
} from './server';

const os = 'android';
const settings =
  'adr-006 decision 22: DATABASE_URL set, APP_ENV=test, DO_NOT_TRACK=1, MULTICA_DEV_VERIFICATION_CODE set, no JWT_SECRET, no email service, PORT unset';
const timeout = 600_000;

type Wire = { request: Request; response: Response; body: string };
type Captured = Wire & { decoded: boolean };
type Credentials = typeof CredentialKind.Type;

/** Sends the client's own call for a route with the given credential, and captures the last exchange on the wire. */
const send = (url: string, route: RouteId, token: string | undefined) => {
  const call = calls[route];
  if (typeof call === 'function') throw new Error(`${route} is sent inside a workspace`);
  return sendCall(url, call, token);
};

/** Sends one of the client's calls with the given credential, and captures the last exchange on the wire. */
const sendCall = async (
  url: string,
  call: Effect.Effect<unknown, unknown, ClientServices>,
  token: string | undefined,
): Promise<Captured> => {
  let last: Wire | undefined;
  const capturing: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const response = await fetch(request.clone());
    last = { request, response, body: await response.clone().text() };
    return response;
  };
  const http = FetchHttpClient.layer.pipe(
    Layer.provide(Layer.succeed(FetchHttpClient.Fetch, capturing)),
  );
  const credential = credentialFrom(
    Effect.succeed(token === undefined ? Option.none() : Option.some(Redacted.make(token))),
  );
  const exit = await Effect.runPromiseExit(
    Effect.provide(call, clientServices(http, { url, credential, os })),
  );
  if (last === undefined) throw new Error('the client sent no request');
  // Whether the client decoded the reply, for a row whose criterion is that it decodes.
  return { ...last, decoded: Exit.isSuccess(exit) };
};

/**
 * Steps 5 to 8 of OUT-004's method in adr-004 decision 30: the owner makes a project in its workspace and invites a
 * fresh address as a guest of it; a second account signs in at that address and accepts. Returns the guest's
 * sign-in token.
 */
const makeGuest = async (server: BoundServer, workspace: string, ownerToken: string) => {
  const project = await post(
    server.url,
    '/api/projects',
    { title: 'Recording project' },
    ownerToken,
    { 'x-workspace-id': workspace },
  );
  const email = `guest-${fresh()}@example.test`;
  await post(
    server.url,
    `/api/workspaces/${workspace}/members`,
    { email, role: 'guest', project_ids: [String(project.id)] },
    ownerToken,
  );
  const guest = await signInAs(server, email);
  const pending = (await get(server.url, '/api/invitations', guest)) as Array<{
    id: string;
    workspace_id: string;
  }>;
  const invitation = pending.find(({ workspace_id }) => workspace_id === workspace);
  if (invitation === undefined)
    throw new Error('the guest has no pending invitation to the workspace');
  await post(server.url, `/api/invitations/${invitation.id}/accept`, {}, guest);
  return guest;
};

/**
 * The criterion of OUT-004: the owner's workspace is listed with `context` null, `repos` empty and `settings` empty.
 * An owner's fresh workspace also has `context` null and `repos` empty; only the narrowed `settings` tells a guest's
 * entry apart.
 */
const isGuestEntry = (captured: Captured, workspace: string) => {
  if (captured.response.status !== 200) return false;
  const entries = JSON.parse(captured.body) as Array<{
    id: string;
    context: unknown;
    repos: unknown;
    settings: unknown;
  }>;
  const entry = entries.find(({ id }) => id === workspace);
  return (
    entry !== undefined &&
    entry.context === null &&
    Array.isArray(entry.repos) &&
    entry.repos.length === 0 &&
    typeof entry.settings === 'object' &&
    entry.settings !== null &&
    Object.keys(entry.settings).length === 0
  );
};

const ids = (captured: Captured) =>
  captured.response.status === 200
    ? (JSON.parse(captured.body) as Array<{ id: string }>).map(({ id }) => id)
    : [];

const toExchange = (
  outcome: string,
  release: Exchange['release'],
  server: BoundServer,
  captured: Captured,
  credential: Credentials,
  action: string | undefined,
  workspace: string | undefined,
): Exchange => {
  const url = new URL(captured.request.url);
  const headers = Object.fromEntries(
    comparedHeaders.flatMap(({ name }) => {
      const value = captured.request.headers.get(name);
      return value === null ? [] : [[name, value]];
    }),
  );
  return {
    outcome,
    release,
    server: { image: server.digest, settings },
    recordedAt: new Date().toISOString(),
    inputs: {
      os,
      credential,
      ...(action ? { action } : {}),
      ...(workspace ? { workspace } : {}),
    },
    request: {
      method: captured.request.method,
      path: url.pathname,
      query: url.search.replace(/^\?/, ''),
      headers,
    },
    response: {
      status: captured.response.status,
      contentType: captured.response.headers.get('content-type') ?? '',
      // A reply with no body, such as a 204, is stored as null.
      body: redact(captured.body === '' ? null : JSON.parse(captured.body)),
    },
  };
};

/**
 * The reply as recorded, with credentials and personal data replaced (adr-006 decision 4): a session, a token or its
 * prefix, and an email address. Everything else is kept as the server sent it.
 */
const redact = (value: unknown): unknown => {
  if (typeof value === 'string')
    return value
      .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, 'recorded-session')
      .replace(/mul_[A-Za-z0-9]+/g, 'mul_')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, 'account at the test server');
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, redact(inner)]));
  return value;
};

describe.each([releases.lower, releases.upper])('recording at $tag', (release) => {
  it(
    'records every outcome it can produce',
    async () => {
      const server = await startServer(release);
      const directory = new URL(`../exchanges/fixtures/${release.tag}/`, import.meta.url);
      await mkdir(directory, { recursive: true });
      const held: Array<string> = [];
      const stored = new Set<string>();
      const store = async (
        outcome: string,
        captured: Captured,
        credential: Credentials,
        action?: string,
        workspace?: string,
      ) => {
        stored.add(outcome);
        await writeFile(
          new URL(`${outcome}.json`, directory),
          `${JSON.stringify(toExchange(outcome, release, server, captured, credential, action, workspace), null, 2)}\n`,
        );
      };
      /** Stores the exchange only when the reply shows the outcome, by the row's criterion. */
      const record = async (
        outcome: string,
        captured: Captured,
        credential: Credentials,
        holds: boolean,
        action?: string,
        workspace?: string,
      ) => {
        if (holds) await store(outcome, captured, credential, action, workspace);
        else held.push(`${outcome}: got ${captured.response.status} ${captured.body}`);
      };

      try {
        const signIn = await signInAccount(server, 'recorder');

        const config = await send(server.url, 'config', undefined);
        await record('OUT-001', config, 'none', config.response.status === 200 && config.decoded);

        const ready = await send(server.url, 'readiness', undefined);
        await record(
          'OUT-024',
          ready,
          'none',
          ready.response.status === 200 && JSON.parse(ready.body).status === 'ok',
        );

        const empty = await send(server.url, 'workspaces', signIn);
        await record(
          'OUT-003',
          empty,
          'sign-in token',
          empty.response.status === 200 && ids(empty).length === 0,
        );

        const first = await makeWorkspace(server.url, 'Recording workspace', 'rec', signIn);
        const token = await makeToken(server.url, 'recording', {}, signIn);
        const list = await send(server.url, 'workspaces', token);
        await record('OUT-002', list, 'mul_ token', ids(list).includes(first));

        const second = await makeWorkspace(server.url, 'Second recording workspace', 'rec', signIn);
        const bound = await makeToken(server.url, 'recording', { workspace_id: first }, signIn);
        const narrowed = await send(server.url, 'workspaces', bound);
        await record(
          'OUT-005',
          narrowed,
          'mul_ token',
          ids(narrowed).length === 1 && ids(narrowed)[0] === first,
          "a mul_ token made with workspace_id of the first of the account's two workspaces",
        );

        // A failed guest setup is held, not thrown, so the outcomes after it are still recorded.
        try {
          const guest = await makeGuest(server, first, signIn);
          const guestList = await send(server.url, 'workspaces', guest);
          await record(
            'OUT-004',
            guestList,
            'sign-in token',
            isGuestEntry(guestList, first),
            'a second account, invited as a guest of the first workspace with one of its projects, that accepted',
          );
        } catch (error) {
          held.push(`OUT-004: the guest setup failed: ${String(error)}`);
        }

        const refused = await send(
          server.url,
          'workspaces',
          `mul_${randomBytes(20).toString('hex')}`,
        );
        await record(
          'OUT-006',
          refused,
          'invalid mul_ token',
          refused.response.status === 401 && refused.body.includes('invalid token'),
        );

        const mcp = await makeToken(server.url, 'recording', { scopes: ['mcp:read'] }, signIn);
        const scoped = await send(server.url, 'workspaces', mcp);
        await record(
          'OUT-007',
          scoped,
          'mul_ token',
          scoped.response.status === 403 &&
            scoped.body.includes('token scope does not allow REST API access') &&
            !('code' in JSON.parse(scoped.body)),
          'a mul_ token made with scopes ["mcp:read"]',
        );

        // The sign-in routes (adr-014, "Server evidence"), each through the client's own call.
        const sent = await send(server.url, 'send-code', undefined);
        await record('OUT-028', sent, 'none', sent.response.status === 200 && sent.decoded);
        const again = await send(server.url, 'send-code', undefined);
        await record(
          'OUT-029',
          again,
          'none',
          again.response.status === 429,
          'a second code asked for the same email at once',
        );
        const wrong = await send(server.url, 'verify-code', undefined);
        await record(
          'OUT-031',
          wrong,
          'none',
          server.code !== recordedCode && wrong.response.status === 400,
          'a code that is not the one the server generated',
        );
        const verified = await sendCall(
          server.url,
          verifyCode(recordedEmail, server.code),
          undefined,
        );
        await record(
          'OUT-030',
          verified,
          'none',
          verified.response.status === 200 && verified.decoded,
          'the code the server generated for the run',
        );
        const account = await send(server.url, 'account', signIn);
        await record(
          'OUT-026',
          account,
          'sign-in token',
          account.response.status === 200 && account.decoded,
        );
        const unknown = await send(server.url, 'account', `mul_${randomBytes(20).toString('hex')}`);
        await record(
          'OUT-027',
          unknown,
          'invalid mul_ token',
          unknown.response.status === 401 && unknown.body.includes('invalid token'),
        );
        const pasted = await makeToken(server.url, 'withdrawal', {}, signIn);
        const tokens = await send(server.url, 'tokens', pasted);
        await record(
          'OUT-032',
          tokens,
          'mul_ token',
          tokens.response.status === 200 && tokens.decoded,
        );
        const own = (JSON.parse(tokens.body) as Array<{ id: string; token_prefix: string }>).filter(
          ({ token_prefix }) => pasted.startsWith(token_prefix),
        );
        const [only] = own;
        if (own.length === 1 && only !== undefined) {
          const withdrawn = await sendCall(
            server.url,
            Effect.flatMap(credentialHere(pasted), (credential) =>
              deleteToken(credential, TokenId.make(only.id)),
            ),
            pasted,
          );
          await record(
            'OUT-033',
            withdrawn,
            'mul_ token',
            withdrawn.response.status === 204 && withdrawn.decoded,
            'the one token of the list whose prefix the pasted token starts with',
          );
        } else held.push(`OUT-033: ${own.length} tokens match the prefix`);

        // The agent list (adr-004 decision 31), each request through the client's own call.
        const noAgents = await sendCall(server.url, readAgents(first), signIn);
        await record(
          'OUT-036',
          noAgents,
          'sign-in token',
          noAgents.response.status === 200 && ids(noAgents).length === 0,
          undefined,
          first,
        );
        const outsider = await signInAccount(server, 'outsider');
        const notMember = await sendCall(server.url, readAgents(first), outsider);
        await record(
          'OUT-039',
          notMember,
          'sign-in token',
          notMember.response.status === 404 && notMember.body.includes('workspace not found'),
          "a second account, not a member, names the first account's workspace",
          first,
        );
        const elsewhere = await sendCall(server.url, readAgents(second), bound);
        await record(
          'OUT-040',
          elsewhere,
          'mul_ token',
          elsewhere.response.status === 403 &&
            elsewhere.body.includes('token is bound to a different workspace') &&
            !('code' in JSON.parse(elsewhere.body)),
          "a mul_ token bound to the account's first workspace names its second",
          second,
        );

        await server.stopDatabase();
        const down = await send(server.url, 'workspaces', token);
        const action = 'the database container stopped after step 4 of adr-006 decision 23';
        if (down.response.status === 500) await store('OUT-022', down, 'mul_ token', action);
        await record(
          'OUT-008',
          down,
          'mul_ token',
          down.response.status === 503 &&
            /pat lookup unavailable|failed to verify account access/.test(down.body),
          action,
        );

        // Readiness may answer from its last check for a while after the database stops: ask again, a second
        // apart, for up to 60 seconds.
        let unready = await send(server.url, 'readiness', undefined);
        for (let tries = 0; tries < 60 && unready.response.status !== 503; tries += 1) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          unready = await send(server.url, 'readiness', undefined);
        }
        await record(
          'OUT-025',
          unready,
          'none',
          unready.response.status === 503 && JSON.parse(unready.body).status !== 'ok',
          action,
        );
      } finally {
        await server.stop();
      }
      // Every owed outcome this run did not store, whether it was tried and held or has no method yet.
      const bound = release === releases.lower ? 'lower' : 'upper';
      for (const outcome of outcomes)
        if (
          outcome[bound].status === 'owed' &&
          !stored.has(outcome.id) &&
          !held.some((line) => line.startsWith(outcome.id))
        )
          held.push(`${outcome.id}: not attempted, no method in adr-004 decision 30`);
      console.log(
        `${release.tag} (${release.sha}) ${server.digest}\nheld:\n  ${held.join('\n  ')}`,
      );
    },
    timeout,
  );
});
