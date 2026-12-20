import { describe, expect, it } from '@effect/vitest';
import { Effect, Fiber, Layer, Option, Redacted, Ref, Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { TestClock } from 'effect/testing';
import { readCapabilities } from './capabilities';
import { Credential, SignInPrompt } from './credential';
import { parameters } from './parameters';
import { type Answer, clientLayer, json, testToken } from './test-transport';
import { isUnreadable, openLiterals, tolerantArray } from './tolerant';
import { inWorkspace } from './workspace';
import { readWorkspaces } from './workspaces';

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
      expect(item).toEqual({ id: '1', name: 'Workspace 1', slug: 'ws-1', description: null });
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

// A prompt that stays open and counts how often it was opened.
const countingPrompt = (opened: Ref.Ref<number>) =>
  Layer.succeed(SignInPrompt, {
    open: Effect.andThen(
      Ref.update(opened, (n) => n + 1),
      Effect.never,
    ),
  });

describe('a refused credential (FR-074)', () => {
  it.effect('raises one prompt for several simultaneous refusals', () =>
    Effect.gen(function* () {
      const opened = yield* Ref.make(0);
      const refuse: Answer = () => json(401, { error: 'invalid token' });
      yield* Effect.gen(function* () {
        const failures = yield* Effect.all(
          [readWorkspaces, readWorkspaces, readWorkspaces].map(Effect.flip),
          { concurrency: 'unbounded' },
        );
        expect(failures.map((error) => error.failure.kind)).toEqual([
          'signed-out',
          'signed-out',
          'signed-out',
        ]);
        // The prompt runs in the client's scope; let it start before looking.
        yield* Effect.yieldNow;
        expect(yield* Ref.get(opened)).toBe(1);
      }).pipe(Effect.provide(clientLayer(refuse, { prompt: countingPrompt(opened) })));
    }),
  );

  it.effect('raises none for a late refusal stamped with an old credential', () =>
    Effect.gen(function* () {
      const opened = yield* Ref.make(0);
      const token = yield* Ref.make('mul_old');
      const credential = Layer.succeed(Credential, {
        current: Effect.map(Ref.get(token), (value) => Option.some(Redacted.make(value))),
      });
      // The user signs in again while the request is in flight; its 401 arrives after.
      const answer: Answer = () =>
        Effect.as(Ref.set(token, 'mul_new'), json(401, { error: 'invalid token' }));
      yield* Effect.gen(function* () {
        const error = yield* Effect.flip(readWorkspaces);
        expect(error.failure.kind).toBe('signed-out');
        yield* Effect.yieldNow;
        expect(yield* Ref.get(opened)).toBe(0);
      }).pipe(Effect.provide(clientLayer(answer, { credential, prompt: countingPrompt(opened) })));
    }),
  );

  it.effect(
    'tells a 503 from the credential check as a server problem and raises none (FR-018)',
    () =>
      Effect.gen(function* () {
        const opened = yield* Ref.make(0);
        const unavailable: Answer = () => json(503, { error: 'pat lookup unavailable' });
        yield* Effect.gen(function* () {
          const fiber = yield* Effect.forkChild(Effect.flip(readWorkspaces));
          yield* TestClock.adjust(parameters.waitLimit);
          const error = yield* Fiber.join(fiber);
          expect(error.failure.kind).toBe('server-problem');
          yield* Effect.yieldNow;
          expect(yield* Ref.get(opened)).toBe(0);
        }).pipe(Effect.provide(clientLayer(unavailable, { prompt: countingPrompt(opened) })));
      }),
  );

  it.effect('raises one prompt and sends nothing when there is no credential', () =>
    Effect.gen(function* () {
      const opened = yield* Ref.make(0);
      const sent = yield* Ref.make(0);
      const none = Layer.succeed(Credential, { current: Effect.succeedNone });
      const answer: Answer = () =>
        Effect.as(
          Ref.update(sent, (n) => n + 1),
          json(200, []),
        );
      yield* Effect.gen(function* () {
        const error = yield* Effect.flip(readWorkspaces);
        expect(error.failure).toEqual({ kind: 'signed-out', nextStep: 'sign-in-again' });
        yield* Effect.yieldNow;
        expect(yield* Ref.get(opened)).toBe(1);
        expect(yield* Ref.get(sent)).toBe(0);
      }).pipe(
        Effect.provide(clientLayer(answer, { credential: none, prompt: countingPrompt(opened) })),
      );
    }),
  );

  it.effect('opens the prompt again for a refusal after it closed', () =>
    Effect.gen(function* () {
      const opened = yield* Ref.make(0);
      // A prompt the user closes at once.
      const closing = Layer.succeed(SignInPrompt, { open: Ref.update(opened, (n) => n + 1) });
      const refuse: Answer = () => json(401, { error: 'invalid token' });
      yield* Effect.gen(function* () {
        yield* Effect.flip(readWorkspaces);
        yield* Effect.yieldNow;
        yield* Effect.flip(readWorkspaces);
        yield* Effect.yieldNow;
        expect(yield* Ref.get(opened)).toBe(2);
      }).pipe(Effect.provide(clientLayer(refuse, { prompt: closing })));
    }),
  );
});

describe('a request inside a workspace', () => {
  it('names it by X-Workspace-ID and never by X-Workspace-Slug', () => {
    const request = inWorkspace('ws-id')(HttpClientRequest.get('/api/issues'));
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
