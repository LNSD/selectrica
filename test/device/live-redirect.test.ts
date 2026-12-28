/** @module-tag e2e */
// A redirect of the live connection's dial, which Android's own WebSocket client answers and no host test runs: the app
// signs in through a proxy of the disposable server, the proxy redirects `/ws` to another origin, and nothing may reach
// that origin. The app then connects again by itself once the redirect is gone.
import { createServer, request as httpRequest, type IncomingMessage } from 'node:http';
import { type AddressInfo, createServer as createTcpServer, type Server } from 'node:net';
import type { Duplex } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeWorkspace } from '../bounds/server';
import { adb, keep, launch, tap, waitForText } from './screen';
import {
  openSignIn,
  selfHosted,
  setupTimeout,
  signInWithToken,
  workspaceName,
} from './self-hosted';

const portOf = (server: Server) => (server.address() as AddressInfo).port;
const listen = (server: Server) =>
  new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

describe('a redirect of the live connection', { tags: 'functional' }, () => {
  /** The server behind the proxy. */
  let upstream = '';
  let redirecting = false;
  let redirected = 0;
  let accepted = 0;
  let reachedOther = 0;

  const other = createTcpServer((socket) => {
    reachedOther++;
    socket.destroy();
  });
  const forward = (request: IncomingMessage) =>
    httpRequest(new URL(request.url ?? '/', upstream), {
      method: request.method,
      headers: request.headers,
    });
  const proxy = createServer((request, response) => {
    const forwarded = forward(request).on('response', (reply) => {
      response.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(response);
    });
    forwarded.on('error', () => response.destroy());
    request.pipe(forwarded);
  });
  proxy.on('upgrade', (request: IncomingMessage, phone: Duplex) => {
    phone.on('error', () => phone.destroy());
    if (redirecting) {
      redirected++;
      phone.end(
        `HTTP/1.1 307 Temporary Redirect\r\nLocation: http://localhost:${portOf(other)}${request.url}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`,
      );
      return;
    }
    // Uncompressed, so that the server's acceptance can be read as it passes.
    delete request.headers['sec-websocket-extensions'];
    const dial = forward(request);
    dial.on('error', () => phone.destroy());
    dial.on('upgrade', (reply, server, head) => {
      server.on('error', () => phone.destroy());
      phone.on('close', () => server.destroy());
      const headers = Object.entries(reply.headers).map(([name, value]) => `${name}: ${value}\r\n`);
      phone.write(`HTTP/1.1 101 Switching Protocols\r\n${headers.join('')}\r\n`);
      phone.write(head);
      if (head.includes('auth_ack')) accepted++;
      server.on('data', (data: Buffer) => {
        if (data.includes('auth_ack')) accepted++;
      });
      server.pipe(phone);
      phone.pipe(server);
    });
    dial.end();
  });

  const step = selfHosted();
  beforeAll(async () => {
    await Promise.all([listen(proxy), listen(other)]);
    for (const server of [proxy, other])
      adb('reverse', `tcp:${portOf(server)}`, `tcp:${portOf(server)}`);
  });
  // Runs before the hook of `selfHosted`, so the emulator is still there.
  afterAll(() => {
    for (const server of [proxy, other]) {
      adb('reverse', '--remove', `tcp:${portOf(server)}`);
      server.close();
    }
    proxy.closeAllConnections();
  });

  it(
    'live-redirect: sends nothing where the server redirects the live connection, and connects again once it stops',
    step(async ({ server, signIn, token }) => {
      upstream = server.url;
      await makeWorkspace(server.url, workspaceName, 'device', signIn);
      await openSignIn(`http://localhost:${portOf(proxy)}`);
      await tap('Access token');
      await signInWithToken(token);
      await waitForText(workspaceName);
      await expect.poll(() => accepted, { timeout: 60_000 }).toBeGreaterThan(0);

      redirecting = true;
      launch();
      // Three dials: the app was redirected, and tried again.
      await expect.poll(() => redirected, { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
      await waitForText(workspaceName);
      keep('live-redirected');
      expect(reachedOther).toBe(0);

      accepted = 0;
      redirecting = false;
      // Nothing is tapped: the next dial of the back-off, at most 36 s away, is accepted.
      await expect.poll(() => accepted, { timeout: 60_000 }).toBeGreaterThan(0);
      expect(reachedOther).toBe(0);
      keep('live-again');
    }),
    setupTimeout,
  );
});
