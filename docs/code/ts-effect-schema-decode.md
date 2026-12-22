---
name: "ts-effect-schema-decode"
description: "Running an Effect Schema at the boundary: SchemaError mapped to the module's own tagged error before it leaves, Schema.decodeUnknownEffect against the adapters that throw, the errors: 'all' option, no asynchronous work inside a Schema, decoding a list item by item so one bad item does not cost the rest, and tests that assert on the issue path. Load when decoding a response, a stored value or a route parameter, reporting a decode failure, or testing a Schema"
type: "core"
scope: "pkg:npm/effect"
---

# Schema Decoding

**A decode failure is an expected failure of the module that decodes, reported in that module's own terms.**
The caller learns that a response was not understood, never how `Schema` describes the mismatch.

Whether a value gets a `Schema` at all is owned by [ts-effect-schema](ts-effect-schema.md). Writing the
declaration is owned by [ts-effect-schema-declare](ts-effect-schema-declare.md). This document is about
running a `Schema` and reporting what it found.

## 1. `SchemaError` Never Leaves the Module That Decodes

A decode fails with `SchemaError`. The module that owns the boundary maps it to one of its own tagged errors
before returning, and no exported signature carries `SchemaError` in its error channel.

`SchemaError` says which key had the wrong type. A screen cannot act on that: it needs to know which request
failed and whether a retry can help. If `SchemaError` escapes, every caller handles a failure it cannot
explain to the user, and the rendered issue text, written for a developer, is one `String(error)` away from
the screen.

```ts
// ❌ Bad — the error channel is SchemaError. The inbox screen had nothing to branch on, printed
// the message, and the user read `Expected string at ["items"][3]["title"]`.
const fetchInbox = (http: Http) =>
  http.getJson('/api/inbox').pipe(Effect.flatMap(Schema.decodeUnknownEffect(InboxPage)));
```

```ts
// ✅ Good — the client reports its own failure. The screen matches the tag and says the inbox
// could not be read. The boundary records safe evidence before translating the error.
const decodeInboxPage = Schema.decodeUnknownEffect(InboxPage, { errors: 'all' });

const fetchInbox = (http: Http) =>
  http.getJson('/api/inbox').pipe(
    Effect.flatMap((body) =>
      decodeInboxPage(body).pipe(
        Effect.tapError(recordSafeIssues),
        Effect.mapError(() => new UnexpectedResponse({ path: '/api/inbox' })),
      ),
    ),
  );
```

## 2. Decode With `Schema.decodeUnknownEffect`

A boundary decodes with `Schema.decodeUnknownEffect`, so the failure lands in the error channel beside every
other failure of the request.

| API                                 | Returns                   | Use                                                   |
|-------------------------------------|---------------------------|-------------------------------------------------------|
| `Schema.decodeUnknownEffect(S)`     | `Effect<A, SchemaError>`  | The default, at every boundary                        |
| `Schema.decodeUnknownOption(S)`     | `Option<A>`               | Synchronous code where the reason does not matter     |
| `Schema.decodeUnknownResult(S)`     | `Result<A, SchemaError>`  | Synchronous code that reports the reason              |
| `Schema.decodeUnknownSync(S)`       | `A`, or throws            | Never at a boundary                                   |
| `Schema.decodeUnknownPromise(S)`    | `Promise<A>`, or rejects  | Never                                                 |
| `Schema.is(S)`                      | a type guard              | A value already on the decoded side; it converts nothing |

`decodeUnknownSync` throws, and a throw is not in any error channel: nothing obliges the caller to handle it,
so malformed input becomes a crash instead of a tagged error.

```ts
// ❌ Bad — this throws on a stored value written by an older build. No caller could see the
// failure in the signature, and the first launch after an update crashed on the splash screen.
const readSettings = (raw: string) => Schema.decodeUnknownSync(StoredSettings)(raw);
```

```ts
// 🔶 Acceptable — a component reads a route parameter synchronously, and a link that does not
// decode has one outcome whatever the reason: the "not found" screen.
const issueId = Schema.decodeUnknownOption(IssueId, { errors: 'all' })(params.id);
```

## 3. Decode With `errors: 'all'`

Every boundary decoder is built with `{ errors: 'all' }`.

By default a decode stops at the first issue. A response that changed in three places then takes three
reports and three releases to fix, each one found only after the previous fix ships. Collecting every issue
lets the boundary summarize the mismatch. The option is passed where the decoder is built, as in
[§1](#1-schemaerror-never-leaves-the-module-that-decodes), so no call site can forget it.

Safe diagnostic fields are owned by [ts-effect-observability](ts-effect-observability.md).

## 4. A Schema Does No Asynchronous Work

A `Schema` is pure shape, checks and conversions. No transformation inside one sleeps, fetches or reads
storage.

The same `Schema` is run by the synchronous adapters, in a route and in tests, and those throw when the
`Schema` needs asynchronous work to finish. The failure appears only on the payload that reaches that branch.
A check that needs the network or the store is not a shape check in the first place, and stays in the domain.

## 5. Decode a List Item by Item When Items Fail Independently

Where one malformed item must not cost the user the rest of a list, decode each item independently.
When positions matter, use an ordered union with the item schema first and a final fallback that
transforms unknown input into a tagged unreadable placeholder. Keep that placeholder in the original
slot. When positions do not matter, decode the envelope with `Schema.Unknown` entries and partition
the results. Both forms expose how many entries failed.

A strict item decoder in `Schema.Array` rejects the entire list on the first invalid item by default.
One malformed entry can hide forty-nine readable ones.

```ts
// ❌ Bad — one run with a status this build does not know failed the page, and the runs screen
// showed "could not load" while every other run was readable.
const decodeRuns = Schema.decodeUnknownEffect(Schema.Struct({ items: Schema.Array(AgentRun) }));
```

```ts
// ✅ Good — the readable runs are shown, and the unreadable ones are counted so the screen can
// say that some were left out. `Effect.partition` never fails: it returns both groups.
const RunsEnvelope = Schema.Struct({ items: Schema.Array(Schema.Unknown) });
const decodeRunsEnvelope = Schema.decodeUnknownEffect(RunsEnvelope, { errors: 'all' });
const decodeRun = Schema.decodeUnknownEffect(AgentRun, { errors: 'all' });

const decodeRuns = (body: unknown) =>
  Effect.gen(function* () {
    const envelope = yield* decodeRunsEnvelope(body);
    const [runs, unreadable] = yield* Effect.partition(envelope.items, decodeRun);
    return { runs, unreadableCount: unreadable.length };
  });
```

A list whose items only make sense together, such as the ordered steps of one run, is still decoded whole.

## 6. Test the Accept Case, the Reject Case, and the Path

Every boundary `Schema` has a test that it accepts a valid value and one that it rejects an invalid one. The
reject test asserts on the path of the issue, never on the rendered message.

The message is presentation and changes between Effect releases. The path into the payload is the contract:
it is what must not regress.

```ts
// ❌ Bad — asserts on wording. An Effect upgrade rephrased the message and the test failed,
// while a real regression in which field is checked would have passed.
expect(error.message).toBe('Expected string\n  at ["title"]');
```

```ts
// ✅ Good — asserts on where the decode failed.
const toIssues = SchemaIssue.makeFormatterStandardSchemaV1();

it.effect('rejects an item with no title', () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(Schema.decodeUnknownEffect(InboxItem)({ id: 'a' }));
    expect(toIssues(error.issue).issues).toContainEqual(
      expect.objectContaining({ path: ['title'] }),
    );
  }),
);
```

## Checklist

Before committing code, verify:

- [ ] No exported function has `SchemaError` in its error channel; the decoding module maps it to its own
      tagged error, and no screen shows a `SchemaError` message
- [ ] Boundaries decode with `Schema.decodeUnknownEffect`; `decodeUnknownOption` and `decodeUnknownResult`
      appear only in synchronous code, and `decodeUnknownSync` and `decodeUnknownPromise` not at all
- [ ] Every boundary decoder is built with `{ errors: 'all' }`
- [ ] No `Schema` sleeps, fetches or reads storage
- [ ] A list whose items fail independently is decoded item by item, with a count and positions where needed
- [ ] Each boundary `Schema` has an accept test and a reject test, and the reject test asserts on the issue
      path

## References

- [ts-effect-schema](ts-effect-schema.md) - Extends: Which values get a `Schema`, and which keep a plain predicate
- [ts-effect-schema-declare](ts-effect-schema-declare.md) - Related: Owns the declaration a decoder runs, and encoding
  through it
- [ts-effect-observability](ts-effect-observability.md) - Related: Owns safe evidence for rejected data
- [principle-validate-at-edge](principle-validate-at-edge.md) - Foundation: Malformed input becomes a tagged
  error at the edge, once
- [principle-least-surprise](principle-least-surprise.md) - Foundation: A function that can fail says so in
  its return type, which a decoder that throws does not

## External References

- [Effect Schema documentation](https://effect.website/docs/schema/introduction/)
