/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Layer, Option, Ref } from 'effect';
import { layer as capabilitiesLayer, capabilityNames, ServerCapabilities } from './capabilities';
import { Server } from './server';
import { fakeSignals, noSignals } from './test-signals';
import { clientLayer } from './test-transport';

const layer = Layer.provide(capabilitiesLayer, noSignals);

// A reply of GET /api/config as Multica Cloud sends it, without a credential.
const cloudConfig = {
  cdn_domain: 'static.multica.ai',
  allow_signup: true,
  feature_flags: { docs_v1: true, plugins_v1: false },
  local_worktree_supported: true,
  agent_conversation_starters_supported: true,
  webhook_payload_conditions_supported: true,
  issue_create_properties_supported: true,
  issue_blockers_supported: true,
  comment_delete_keep_replies_supported: true,
  issue_batch_ops_supported: true,
};

const allSupported = Object.fromEntries(capabilityNames.map((name) => [name, true]));

type Reply = 'fail' | Record<string, unknown>;

// The capabilities over a stub whose reply a test changes between reads; also records the URLs asked.
const withConfig = (first: Reply) =>
  Effect.gen(function* () {
    const reply = yield* Ref.make<Reply>(first);
    const asked = yield* Ref.make<ReadonlyArray<string>>([]);
    const services = Layer.provideMerge(
      layer,
      clientLayer((request) =>
        Effect.gen(function* () {
          yield* Ref.update(asked, (all) => [...all, request.url]);
          const current = yield* Ref.get(reply);
          return current === 'fail'
            ? Response.json({ error: 'not found' }, { status: 404 })
            : Response.json(current);
        }),
      ),
    );
    return { reply, asked, services };
  });

describe('the server capabilities', () => {
  it.effect('read a removed flag as unsupported and the others as supported', () =>
    Effect.gen(function* () {
      //* Given
      const { issue_blockers_supported: _removed, ...config } = cloudConfig;
      const { services } = yield* withConfig(config);

      //* When
      const capabilities = yield* ServerCapabilities.use((s) => s.current).pipe(
        Effect.provide(services),
      );

      //* Then
      expect(capabilities).toStrictEqual({
        supports: { ...allSupported, issue_blockers_supported: false },
        serverVersion: Option.none(),
        webApp: Option.none(),
      });
    }),
  );

  it.effect('read an explicitly false flag as unsupported and the others as supported', () =>
    Effect.gen(function* () {
      //* Given
      const { services } = yield* withConfig({ ...cloudConfig, issue_blockers_supported: false });

      //* When
      const capabilities = yield* ServerCapabilities.use((s) => s.current).pipe(
        Effect.provide(services),
      );

      //* Then
      expect(capabilities.supports).toStrictEqual({
        ...allSupported,
        issue_blockers_supported: false,
      });
    }),
  );

  it.effect('decode a reply with an added property as they would without it', () =>
    Effect.gen(function* () {
      //* Given
      const plain = yield* withConfig(cloudConfig);
      const extended = yield* withConfig({ ...cloudConfig, newer_thing: { nested: true } });

      //* When
      const without = yield* ServerCapabilities.use((s) => s.current).pipe(
        Effect.provide(plain.services),
      );
      const withAdded = yield* ServerCapabilities.use((s) => s.current).pipe(
        Effect.provide(extended.services),
      );

      //* Then
      expect(withAdded).toStrictEqual(without);
    }),
  );

  it.effect('keep the earlier result when a later read fails', () =>
    Effect.gen(function* () {
      //* Given
      const { reply, services } = yield* withConfig(cloudConfig);

      //* When
      const capabilities = yield* Effect.gen(function* () {
        const service = yield* ServerCapabilities;
        yield* service.current;
        yield* Ref.set(reply, 'fail');
        yield* service.refresh;
        return yield* service.current;
      }).pipe(Effect.provide(services));

      //* Then
      expect(capabilities.supports).toStrictEqual(allSupported);
    }),
  );

  it.effect('read the server once while a successful read stands', () =>
    Effect.gen(function* () {
      //* Given
      const { asked, services } = yield* withConfig(cloudConfig);

      //* When
      yield* Effect.gen(function* () {
        const service = yield* ServerCapabilities;
        yield* service.current;
        yield* service.current;
        yield* service.current;
      }).pipe(Effect.provide(services));

      //* Then
      expect(yield* Ref.get(asked)).toHaveLength(1);
    }),
  );

  it.effect('fail with the failure kind, never too old, when the first read fails', () =>
    Effect.gen(function* () {
      //* Given
      const { services } = yield* withConfig('fail');

      //* When
      const error = yield* Effect.flip(ServerCapabilities.use((s) => s.current)).pipe(
        Effect.provide(services),
      );

      //* Then
      expect(error.failure.kind).toBe('not-found');
    }),
  );

  it.effect('read again on the next use after a failed read', () =>
    Effect.gen(function* () {
      //* Given
      const { reply, services } = yield* withConfig('fail');

      //* When
      const capabilities = yield* Effect.gen(function* () {
        const service = yield* ServerCapabilities;
        yield* Effect.flip(service.current);
        yield* Ref.set(reply, cloudConfig);
        return yield* service.current;
      }).pipe(Effect.provide(services));

      //* Then
      expect(capabilities.supports).toStrictEqual(allSupported);
    }),
  );

  it.effect('read the new server after a change of server', () =>
    Effect.gen(function* () {
      //* Given
      const { asked, services } = yield* withConfig(cloudConfig);

      //* When
      yield* Effect.gen(function* () {
        yield* (yield* Server).change('https://other.test');
        yield* ServerCapabilities.use((s) => s.current);
      }).pipe(Effect.provide(services));

      //* Then
      expect(yield* Ref.get(asked)).toContain('https://other.test/api/config');
    }),
  );

  it.effect('read every later server after a read cut short by a change of server', () =>
    Effect.gen(function* () {
      //* Given
      const asked = yield* Ref.make<ReadonlyArray<string>>([]);
      const services = Layer.provideMerge(
        layer,
        clientLayer((request) =>
          Effect.flatMap(
            Ref.update(asked, (all) => [...all, request.url]),
            () =>
              request.url.startsWith('https://multica.test')
                ? Effect.never
                : Effect.succeed(Response.json(cloudConfig)),
          ),
        ),
      );

      //* When
      yield* Effect.gen(function* () {
        const server = yield* Server;
        const settle = Effect.repeat(Effect.yieldNow, { times: 20 });
        yield* settle;
        yield* server.change('https://b.test');
        yield* settle;
        yield* server.change('https://c.test');
        yield* settle;
      }).pipe(Effect.provide(services));

      //* Then
      expect(yield* Ref.get(asked)).toEqual(
        expect.arrayContaining(['https://b.test/api/config', 'https://c.test/api/config']),
      );
    }),
  );
  it.effect(
    'fail with the new server failure, not the old result, when the read after a change of server fails',
    () =>
      Effect.gen(function* () {
        //* Given
        const { reply, services } = yield* withConfig(cloudConfig);

        //* When
        const error = yield* Effect.gen(function* () {
          const service = yield* ServerCapabilities;
          yield* service.current;
          yield* Ref.set(reply, 'fail');
          yield* (yield* Server).change('https://b.test');
          return yield* Effect.flip(service.current);
        }).pipe(Effect.provide(services));

        //* Then
        expect(error.failure.kind).toBe('not-found');
      }),
  );

  it.effect('read again on the next use after a failed refresh', () =>
    Effect.gen(function* () {
      //* Given
      const { reply, services } = yield* withConfig(cloudConfig);

      //* When
      const capabilities = yield* Effect.gen(function* () {
        const service = yield* ServerCapabilities;
        yield* service.current;
        yield* Ref.set(reply, 'fail');
        yield* service.refresh;
        yield* Ref.set(reply, { local_worktree_supported: true });
        return yield* service.current;
      }).pipe(Effect.provide(services));

      //* Then
      expect(capabilities.supports.issue_blockers_supported).toBe(false);
    }),
  );
  it.effect('keep the earlier result of a new server when its later read fails', () =>
    Effect.gen(function* () {
      //* Given
      const { reply, services } = yield* withConfig(cloudConfig);

      //* When
      const capabilities = yield* Effect.gen(function* () {
        const service = yield* ServerCapabilities;
        yield* service.current;
        yield* (yield* Server).change('https://b.test');
        yield* service.current;
        yield* Ref.set(reply, 'fail');
        yield* service.refresh;
        return yield* service.current;
      }).pipe(Effect.provide(services));

      //* Then
      expect(capabilities.supports).toStrictEqual(allSupported);
    }),
  );
  it.effect(
    "learn the new server's capabilities, not the old server's, after a change of server",
    () =>
      Effect.gen(function* () {
        //* Given
        const { issue_blockers_supported: _removed, ...selfHosted } = cloudConfig;
        const services = Layer.provideMerge(
          layer,
          clientLayer((request) =>
            Response.json(request.url.startsWith('https://b.test') ? selfHosted : cloudConfig),
          ),
        );

        //* When
        const capabilities = yield* Effect.gen(function* () {
          const service = yield* ServerCapabilities;
          yield* service.current;
          yield* (yield* Server).change('https://b.test');
          yield* Effect.repeat(Effect.yieldNow, { times: 20 });
          return yield* service.current;
        }).pipe(Effect.provide(services));

        //* Then
        expect(capabilities.supports).toStrictEqual({
          ...allSupported,
          issue_blockers_supported: false,
        });
      }),
  );

  it.effect.each([
    ['a release below the supported range', '0.14.0'],
    ['a release above the supported range', '0.99.0'],
  ] as const)('report the same support for %s as for no reported version', ([_, version]) =>
    Effect.gen(function* () {
      //* Given
      const { issue_blockers_supported: _removed, ...config } = cloudConfig;
      const unversioned = yield* withConfig(config);
      const versioned = yield* withConfig({ ...config, server_version: version });

      //* When
      const without = yield* ServerCapabilities.use((s) => s.current).pipe(
        Effect.provide(unversioned.services),
      );
      const withVersion = yield* ServerCapabilities.use((s) => s.current).pipe(
        Effect.provide(versioned.services),
      );

      //* Then
      expect(withVersion.supports).toStrictEqual(without.supports);
      expect(without.supports).toStrictEqual({ ...allSupported, issue_blockers_supported: false });
    }),
  );

  it.effect('read the capabilities again on each return to the foreground (FR-063)', () =>
    Effect.gen(function* () {
      //* Given
      const signals = yield* fakeSignals;
      const asked = yield* Ref.make(0);
      const services = Layer.provideMerge(
        Layer.provide(capabilitiesLayer, signals.layer),
        clientLayer(() =>
          Effect.as(
            Ref.update(asked, (n) => n + 1),
            Response.json(cloudConfig),
          ),
        ),
      );
      const settle = Effect.repeat(Effect.yieldNow, { times: 20 });

      //* When
      const reads = yield* Effect.gen(function* () {
        yield* ServerCapabilities;
        yield* settle;
        const atStart = yield* Ref.get(asked);
        yield* signals.app('inactive');
        yield* signals.app('active');
        yield* settle;
        const afterInactive = yield* Ref.get(asked);
        yield* signals.app('background');
        yield* settle;
        const inBackground = yield* Ref.get(asked);
        yield* signals.app('active');
        yield* settle;
        // iOS passes through inactive on the way back.
        yield* signals.app('background');
        yield* signals.app('inactive');
        yield* signals.app('active');
        yield* settle;
        return { atStart, afterInactive, inBackground, afterReturns: yield* Ref.get(asked) };
      }).pipe(Effect.provide(services));

      //* Then
      expect(reads).toEqual({ atStart: 1, afterInactive: 1, inBackground: 1, afterReturns: 3 });
    }),
  );
});
