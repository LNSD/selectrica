import { type Effect, Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { expectTypeOf } from 'vitest';
import { send, sendIgnoringBody } from '../../src/client/call';
import type { ServerSession } from '../../src/client/server';

const request = HttpClientRequest.post('/api/thing');
const options = { userEntered: false };

// Checked by `just check`, never run: what a send yields comes from its decoder, or is nothing. If a payload can be
// asked for without a decoder, an expectation below goes unused and tsc fails.
export const sendResults = (server: ServerSession) => {
  const decoded = send(
    server,
    'check sign-in code',
    request,
    Schema.Struct({ name: Schema.String }),
    options,
  );
  expectTypeOf<Effect.Success<typeof decoded>>().toEqualTypeOf<{ readonly name: string }>();

  const ignored = sendIgnoringBody(server, 'send sign-in code', request, options);
  expectTypeOf<Effect.Success<typeof ignored>>().toEqualTypeOf<void>();

  // @ts-expect-error: a payload needs a decoder.
  send<{ readonly name: string }>(server, 'check sign-in code', request, 'none', options);
  // @ts-expect-error: a send that ignores the body has no payload to ask for.
  sendIgnoringBody<{ readonly name: string }>(server, 'send sign-in code', request, options);
};
