/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Layer, Option, Schema } from 'effect';
import { AccountId } from '../client/account';
import { AutopilotDetail, AutopilotId } from '../client/autopilots';
import { WorkspaceId } from '../client/workspaces';
import { AutopilotTriggers, layer, toTriggers } from './autopilot-triggers';
import { Environments } from './environment/environments';
import type { EnvironmentKey, Records } from './environment/record';

const place = {
  owner: { environment: 'server' as EnvironmentKey, account: AccountId.make('me') },
  workspace: WorkspaceId.make('a'),
  generation: 0,
};
const [first, second] = ['first', 'second'].map((id) => AutopilotId.make(id));

/** What a server sends of a webhook, with all that lets someone call it. */
const sent = {
  autopilot: { description: 'Check.' },
  triggers: [
    {
      id: 't1',
      kind: 'webhook',
      enabled: true,
      cron_expression: null,
      timezone: null,
      last_fired_at: '2026-12-14T16:20:00Z',
      webhook_token: 'SECRET',
      webhook_path: '/hooks/SECRET',
      webhook_url: 'https://multica.test/hooks/SECRET',
      provider: 'SECRET',
      has_signing_secret: true,
      signing_secret_hint: 'SECRET',
      event_filters: ['SECRET'],
      label: 'SECRET',
    },
    { id: 7 },
  ],
};

it('a webhook is decoded without what lets someone call it', () => {
  const { triggers } = Schema.decodeUnknownSync(AutopilotDetail)(sent);
  expect(JSON.stringify(triggers)).not.toContain('SECRET');
  expect(toTriggers(first, triggers, 5)).toEqual({
    autopilot: 'first',
    triggers: [
      { id: 't1', kind: 'webhook', on: true, lastFiredAt: Date.UTC(2026, 11, 14, 16, 20) },
    ],
    unreadable: 1,
    loadedAt: 5,
  });
});

describe('the triggers kept on the phone', () => {
  const copy = (id: AutopilotId, loadedAt: number) => toTriggers(id, [], loadedAt);
  const phone = () => {
    let stored = Option.none<unknown>();
    const records = {
      get: () => Effect.sync(() => stored),
      set: (_: string, value: unknown) =>
        Effect.sync(() => {
          stored = Option.some(value);
        }),
      removeSetAside: () => Effect.void,
    } as unknown as Records<unknown>;
    return layer.pipe(
      Layer.provide(
        // The records are all that this service uses.
        Layer.succeed(Environments, {
          records: () => records,
        } as unknown as Environments['Service']),
      ),
    );
  };

  it.effect('are the latest of each autopilot opened', () =>
    Effect.gen(function* () {
      const triggers = yield* AutopilotTriggers;
      yield* triggers.keep(place, copy(first, 1), () => true);
      yield* triggers.keep(place, copy(second, 2), () => true);
      yield* triggers.keep(place, copy(first, 3), () => true);
      expect(yield* triggers.kept(place, first)).toEqual(Option.some(copy(first, 3)));
      expect(yield* triggers.kept(place, second)).toEqual(Option.some(copy(second, 2)));
    }).pipe(Effect.provide(phone())),
  );

  it.effect('go with an autopilot the workspace no longer has', () =>
    Effect.gen(function* () {
      const triggers = yield* AutopilotTriggers;
      yield* triggers.keep(place, copy(first, 1), () => true);
      yield* triggers.keep(place, copy(second, 2), (id) => id === second);
      expect(yield* triggers.kept(place, first)).toEqual(Option.none());
      expect(yield* triggers.kept(place, second)).toEqual(Option.some(copy(second, 2)));
    }).pipe(Effect.provide(phone())),
  );
});
