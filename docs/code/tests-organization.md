---
name: "tests-organization"
description: "Test placement and boundaries for logic, property tests, screen integration and Android journeys, including typed substitutes for external dependencies. Load when adding or moving a test, choosing a test environment or replacing a collaborator"
type: "arch"
scope: "global"
---

# Test Placement and Boundaries

**Place each test where it can observe the behavior it promises.** When a refresh fails,
use a logic test to check that the service retains the last successful result. Use a
screen test to check that the user can still read it and see that it is stale.

## Choose the Vitest project by what must run

The file path and suffix determine which project discovers the test. Use the smallest
environment that can prove the claim. Apply the tags in [tests-tiering](tests-tiering.md)
so a run filtered by kind also finds it.

| What must run | File location | Project |
|---|---|---|
| A module or its collaborators on the host | Beside the module in `src/` as `*.test.ts` | `logic` |
| Standalone logic or replay of recorded exchanges | `test/**/*.test.ts` outside the dedicated projects below | `logic` |
| A route in the React Native renderer | `test/mobile/**/*.test.tsx` | `mobile` |
| A server at each supported version bound | `test/bounds/bounds.test.ts` | `bounds` |
| The app installed on Android | `test/device/**/*.test.ts` | `device` |
| The release check for missing exchanges | `test/exchanges/claim.test.ts` | `claim` |

Keep fixture recording in the separate `record` project at `test/bounds/record.test.ts`.
Recording writes the evidence that contract tests read.

## Keep logic independent of the renderer

Keep route rendering and native dependencies out of the `logic` project.

Use a named example for a particular input and outcome. For an invariant, exercise the
same property over many generated inputs with `it.prop` or `it.effect.prop` from
`@effect/vitest`. Property tests belong in the same project as other logic tests.
For instance, a round trip over generated issues checks that encoding preserves their
data. A separate example with a missing key checks the rejection the generator for
valid issues cannot produce.

## Replace dependencies at the boundary

Exercise the real subject. Give it a typed substitute for the collaborator that would
otherwise need a server or device. Supply an Effect service through a `Layer` so a
change to the service contract reaches the test at type-check time. Replace a module
with `vi.mock` only when it is not a service. A mocked service escapes the type check
that the layer provides.

Choose the substitute according to what must still run. To check a screen's response to
a failed refresh, supply a service that fails. To check how that service interprets an
HTTP response, supply an HTTP client that returns the response and let the real service
read it. Stubbing the service in the second case would supply the very result under test.

```ts
// ✅ Good — the layer supplies the limit, leaving the decision to the real operation.
import { describe, expect, it } from '@effect/vitest';
import { Context, Effect, Layer } from 'effect';

class RunLimit extends Context.Service<RunLimit, { readonly maximum: number }>()('RunLimit') {}

const canStartRun = (active: number) =>
  Effect.gen(function* () {
    const limit = yield* RunLimit;
    return active < limit.maximum;
  });

describe('canStartRun', () => {
  it.effect('refuses another run when all slots are occupied', () =>
    Effect.gen(function* () {
      //* Given
      const limit = Layer.succeed(RunLimit, { maximum: 2 });

      //* When
      const allowed = yield* canStartRun(2).pipe(Effect.provide(limit));

      //* Then
      expect(allowed).toBe(false);
    }),
  );
});
```

## Answer an HTTP call with a prepared response

Build that HTTP client with `HttpClient.make`, answering each request with a prepared
web `Response`. Cover a successful response, an error status and a body
that fails to decode. Each one reaches the user differently: as data, as a server
failure or as a payload the app cannot read.

```ts
// ✅ Good — the stub answers with a 503; only the status is promised, so match those fields.
import { describe, expect, it } from '@effect/vitest';
import { Effect, Layer, Schema } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';

const Run = Schema.Struct({ id: Schema.String, state: Schema.String });

const fetchRun = (id: string) =>
  Effect.gen(function* () {
    const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk);
    const response = yield* client.get(`https://server.test/runs/${id}`);
    return yield* HttpClientResponse.schemaBodyJson(Run)(response);
  });

const answering = (response: () => Response) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) => Effect.succeed(HttpClientResponse.fromWeb(request, response()))),
  );

describe('fetchRun', () => {
  it.effect('fails with the status when the server is unavailable', () =>
    Effect.gen(function* () {
      //* Given
      const server = answering(() => new Response(null, { status: 503 }));

      //* When
      const result = yield* Effect.result(fetchRun('r-7').pipe(Effect.provide(server)));

      //* Then
      expect(result).toMatchObject({
        failure: { reason: { _tag: 'StatusCodeError', response: { status: 503 } } },
      });
    }),
  );
});
```

## Distinguish a rendered screen from an installed app

In a screen integration test, render the real routes and providers, act on controls found by role and name and
assert what appears on screen. Import test APIs from `vitest`. Keep `jest.*` out of test code.

Register each Android journey as a Vitest test in `test/device/`. Keep any Maestro steps
in `test/android/` as YAML and invoke them from the device test. Let the device project
acquire the target and prepare the app. A screen test can show the retry control
after a simulated connection failure. Only a device journey can establish what happens
when the phone loses its connection.

## Checklist

- [ ] The file location and suffix select the intended test environment.
- [ ] Examples cover concrete cases and generated inputs exercise a stated invariant.
- [ ] The subject runs for real, and the substitute leaves the behavior under test intact.
- [ ] A service is replaced with a `Layer`; `vi.mock` replaces only a module that is not a service.
- [ ] An HTTP client stub answers with a prepared `Response`, with cases for success, an error status and a body that fails to decode.
- [ ] Screen tests exercise visible behavior and device claims have device coverage.

## References

- [tests-tiering](tests-tiering.md) - Companion: Classifying tests and selecting coverage
- [tests-functions](tests-functions.md) - Foundation: Isolating fixtures and controlling time within a case
- [principle-information-hiding](principle-information-hiding.md) - Foundation: Testing through the public surface
