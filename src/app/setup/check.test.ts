import { describe, expect, it } from '@effect/vitest';
import { Effect, Option, Result, Stream } from 'effect';
import { capabilityNames } from '../../client/capabilities';
import { answering, json } from '../../client/test-transport';
import { parseAddress } from './address';
import { check } from './check';

const root = Result.getOrThrow(parseAddress('https://multica.test'));

// Everything a check of a ready server emits, when `GET /api/config` answers with `config`.
const checking = (config: Record<string, unknown>) =>
  Stream.runCollect(check(root)).pipe(
    Effect.provide(
      answering((request) =>
        json(200, request.url.endsWith('/readyz') ? { status: 'ok' } : config),
      ),
    ),
  );

describe('the setup check', () => {
  it.effect('reaches the server, then secures the connection, then identifies it', () =>
    Effect.gen(function* () {
      //* When
      const progress = yield* checking({ issue_blockers_supported: true });

      //* Then
      expect(progress).toEqual([
        { _tag: 'At', step: 'reach' },
        { _tag: 'At', step: 'secure' },
        { _tag: 'At', step: 'identify' },
        { _tag: 'Passed', checked: { root, version: Option.none() } },
      ]);
    }),
  );

  it.effect.each(
    capabilityNames.flatMap((name) => [[name, true] as const, [name, false] as const]),
  )('identifies a server that declares only %s as %s', ([name, declared]) =>
    Effect.gen(function* () {
      //* When
      const progress = yield* checking({ [name]: declared });

      //* Then
      expect(progress.at(-1)).toMatchObject({ _tag: 'Passed' });
    }),
  );

  it.effect('refuses a server that reports a version but declares no flag', () =>
    Effect.gen(function* () {
      //* When
      const progress = yield* checking({ server_version: '0.17.0' });

      //* Then
      expect(progress.at(-1)).toEqual({
        _tag: 'Failed',
        problem: { step: 'identify', reason: 'not-multica' },
      });
    }),
  );
});
