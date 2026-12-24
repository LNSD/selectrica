/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Fiber, Layer, Option, Redacted, Ref, Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { TestClock } from 'effect/testing';
import { readCapabilities } from './capabilities';
import { Credential } from './credential';
import { parameters } from './parameters';
import {
  type Answer,
  type ClientLayerOptions,
  clientLayer,
  credentialFrom,
  json,
  recordedRefusals,
  testToken,
} from './test-transport';
import { isUnreadable, openLiterals, tolerantArray } from './tolerant';
import { inWorkspace } from './workspace';
import { readWorkspaces, WorkspaceId } from './workspaces';

const entry = (id: string) => ({
  id,
  name: `Workspace ${id}`,
  slug: `ws-${id}`,
  description: null,
  context: null,
  settings: {},
  repos: [],
  issue_prefix: 'WS',
  avatar_url: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
});

const withoutOneDeclaration: Answer = (request) =>
  request.url.endsWith('/api/config')
    ? json(200, { issue_blockers_supported: true })
    : json(200, [entry('1')]);

const run = (answer: Answer) => Effect.provide(readWorkspaces, clientLayer(answer));

describe('the workspace list', () => {
  it.effect(
    'decodes every workspace, sent with the bearer credential and no workspace header',
    () =>
      Effect.gen(function* () {
        const seen: Array<Record<string, string>> = [];
        const list = yield* run((request) => {
          seen.push(request.headers);
          return json(200, [entry('1'), entry('2')]);
        });
        expect(list.map((item) => (isUnreadable(item) ? item._tag : item.name))).toEqual([
          'Workspace 1',
          'Workspace 2',
        ]);
        expect(seen[0]?.authorization).toBe(`Bearer ${testToken}`);
        expect(seen[0]?.['x-workspace-id']).toBeUndefined();
        expect(seen[0]?.['x-workspace-slug']).toBeUndefined();
      }),
  );

  it.effect('decodes an empty list', () =>
    Effect.gen(function* () {
      expect(yield* run(() => json(200, []))).toEqual([]);
    }),
  );

  it.effect('decodes an entry with a property the app does not know (FR-033)', () =>
    Effect.gen(function* () {
      const [item] = yield* run(() => json(200, [{ ...entry('1'), added_later: { x: 1 } }]));
      expect(item).toEqual({
        id: '1',
        name: 'Workspace 1',
        slug: 'ws-1',
        avatar_url: null,
        description: null,
      });
    }),
  );

  it.effect('shows the other entries and a placeholder for one that does not decode (FR-035)', () =>
    Effect.gen(function* () {
      const list = yield* run(() => json(200, [entry('1'), { id: 2 }, entry('3')]));
      expect(list.map((item) => (isUnreadable(item) ? item._tag : item.id))).toEqual([
        '1',
        'UnreadableItem',
        '3',
      ]);
    }),
  );

  it.effect('tells a reply whose envelope does not decode as a reply that could not be read', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(run(() => json(200, { workspaces: [] })));
      expect(error.failure.kind).toBe('unreadable');
    }),
  );

  it.effect('still loads with a declaration missing from the capability reply (SC-004)', () =>
    Effect.gen(function* () {
      const capabilities = yield* readCapabilities;
      expect(capabilities.supports.local_worktree_supported).toBe(false);
      expect(yield* readWorkspaces).toHaveLength(1);
    }).pipe(Effect.provide(clientLayer(withoutOneDeclaration))),
  );
});

describe('a refused credential (adr-004 decision 13)', () => {
  const run = (answer: Answer, credential?: ClientLayerOptions['credential']) =>
    Effect.gen(function* () {
      const stamps = yield* Ref.make<ReadonlyArray<Option.Option<string>>>([]);
      const fiber = yield* Effect.forkChild(
        Effect.flip(
          Effect.provide(
            readWorkspaces,
            clientLayer(answer, { refused: recordedRefusals(stamps), credential }),
          ),
        ),
      );
      yield* TestClock.adjust(parameters.waitLimit);
      const error = yield* Fiber.join(fiber);
      return { kind: error.failure.kind, stamps: yield* Ref.get(stamps) };
    });

  it.effect('signals the refusal stamped with the credential the request was sent under', () =>
    Effect.gen(function* () {
      //* Given
      const token = yield* Ref.make('mul_old');
      const credential = credentialFrom(
        Effect.map(Ref.get(token), (value) => Option.some(Redacted.make(value))),
      );
      // The credential changes while the request is in flight; its 401 arrives after.
      const answer: Answer = () =>
        Effect.as(Ref.set(token, 'mul_new'), json(401, { error: 'invalid token' }));

      //* When
      const result = yield* run(answer, credential);

      //* Then
      expect(result).toEqual({ kind: 'signed-out', stamps: [Option.some('mul_old')] });
    }),
  );

  it.effect('signals nothing for a 503 from the credential check (FR-018)', () =>
    Effect.gen(function* () {
      //* When
      const result = yield* run(() => json(503, { error: 'pat lookup unavailable' }));

      //* Then
      expect(result).toEqual({ kind: 'server-problem', stamps: [] });
    }),
  );

  it.effect('signals and sends nothing when there is no credential', () =>
    Effect.gen(function* () {
      //* Given
      const sent = yield* Ref.make(0);
      const none = Layer.succeed(Credential, { current: Effect.succeedNone });
      const answer: Answer = () =>
        Effect.as(
          Ref.update(sent, (n) => n + 1),
          json(200, []),
        );

      //* When
      const result = yield* run(answer, none);

      //* Then
      expect(result).toEqual({ kind: 'signed-out', stamps: [Option.none()] });
      expect(yield* Ref.get(sent)).toBe(0);
    }),
  );
});

describe('a request inside a workspace', () => {
  it('names it by X-Workspace-ID and never by X-Workspace-Slug', () => {
    const request = inWorkspace(WorkspaceId.make('ws-id'))(HttpClientRequest.get('/api/issues'));
    expect(request.headers['x-workspace-id']).toBe('ws-id');
    expect(request.headers['x-workspace-slug']).toBeUndefined();
  });
});

describe('the shared tolerant decoding (decision 16)', () => {
  const Item = Schema.Struct({ id: Schema.String, state: openLiterals(['active', 'archived']) });
  const decode = Schema.decodeUnknownSync(tolerantArray(Item));

  it('keeps an unknown value of an open value set as an unknown value (FR-034)', () => {
    expect(
      decode([
        { id: '1', state: 'active' },
        { id: '2', state: 'frozen' },
      ]),
    ).toEqual([
      { id: '1', state: 'active' },
      { id: '2', state: { _tag: 'UnknownValue', value: 'frozen' } },
    ]);
  });

  it('puts a placeholder where an item does not decode (FR-035)', () => {
    expect(decode([{ id: '1', state: 7 }])).toEqual([{ _tag: 'UnreadableItem' }]);
  });
});
