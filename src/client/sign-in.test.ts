/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Redacted } from 'effect';
import { verifyCode } from './sign-in';
import { clientLayer, json, onServerHere } from './test-transport';

describe('verifyCode', () => {
  it.effect('returns the session redacted, with its value kept for the protected store', () =>
    Effect.gen(function* () {
      //* Given
      const session = 'session_secret_9f1c';
      const user = { id: 'account-1', name: 'Test Person', email: 'person@example.test' };
      const server = clientLayer(() => json(200, { token: session, user }));

      //* When
      const reply = yield* onServerHere((here) => verifyCode(here, user.email, '123456')).pipe(
        Effect.provide(server),
      );

      //* Then
      expect(JSON.stringify(reply)).not.toContain(session);
      expect(Redacted.value(reply.token)).toBe(session);
    }),
  );
});
