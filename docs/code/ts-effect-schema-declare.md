---
name: "ts-effect-schema-declare"
description: "Declaring an Effect Schema: the type derived from the declaration, only the fields the app reads, Schema.optionalKey against Schema.NullOr and Schema.OptionFromNullOr, Schema.Literals for a closed set, a union on the discriminant the API sends with its members ordered, Schema.StructWithRest for a value sent back whole, encoding through the same Schema, and module-scope declaration and redacted secrets. Load when writing or changing a Schema declaration"
type: "core"
scope: "pkg:npm/effect"
---

# Schema Declarations

**The `Schema` is the one declaration of a shape.** Its type, its encoder and the values its tests generate
all come from it, so none of them can disagree with it.

Whether a value gets a `Schema` at all is owned by [ts-effect-schema](ts-effect-schema.md). Running a
`Schema` and reporting its failure is owned by [ts-effect-schema-decode](ts-effect-schema-decode.md). This
document is about writing the declaration.

## 1. Declare the Schema, Derive the Type

The TypeScript type is derived from the `Schema` and never written beside it. The two share one name: the
`Schema` is the value, the type is the type.

A hand-written interface next to a `Schema` is a second declaration of one contract, and the compiler does not
compare them. A field added to one does not reach the other.

```ts
// ❌ Bad — two declarations. `dueAt` was added to the interface only, so the Schema stripped it
// from every response and the due date never showed, with no type error anywhere.
interface Issue {
  readonly id: string;
  readonly title: string;
  readonly dueAt?: string;
}

const Issue = Schema.Struct({ id: Schema.String, title: Schema.String });
```

```ts
// ✅ Good — one declaration. The type follows the Schema by construction.
const Issue = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  dueAt: Schema.optionalKey(Schema.String),
});
type Issue = typeof Issue.Type;
```

A decoded struct and a decoded array are `readonly`. A decoded value is a snapshot of outside input: widen a
signature to `readonly` rather than reaching for `Schema.mutable`.

## 2. Declare the Fields the App Reads

A `Schema` for a response declares the fields the app uses, not every field the API documents. Undeclared
properties are stripped, not rejected, and `onExcessProperty: 'error'` is never set on a response.

The server is upgraded on its own schedule, and the app on a phone may be months older. A client that rejects
an unknown field turns a harmless server release into a broken app. Each declared field is also one more way a
response can fail to decode, so a field nothing reads is risk with no benefit.

## 3. Distinguish Missing and Nullable Fields

"The key is absent" and "the key holds `null`" are different facts on the wire, and each has its own
declaration.

| Declaration                  | Decoded type               | On the wire                        |
|------------------------------|----------------------------|------------------------------------|
| `Schema.optionalKey(S)`      | `key?: A`                  | key absent, or a value             |
| `Schema.optional(S)`         | `key?: A \| undefined`     | as above, and `undefined` accepted |
| `Schema.NullOr(S)`           | `key: A \| null`           | key required, `null` kept          |
| `Schema.OptionFromNullOr(S)` | `key: Option<A>`           | key required, `null` becomes `None` |
| `Schema.OptionFromOptionalNullOr(S)` | `key: Option<A>` | absent or `null` becomes `None` |

- When omission and `null` mean the same thing, use `Schema.OptionFromOptionalNullOr`. It encodes
  `None` by omitting the key by default. Choose `onNoneEncoding: null` if the wire requires null.
  When the two have different meanings, preserve both with `Schema.optionalKey(Schema.NullOr(S))`.
- A field that can be absent but never null uses `Schema.optionalKey`. JSON cannot carry `undefined`, so
  `Schema.optional` admits a present-but-undefined value that cannot arrive and that every reader must then
  handle.
- A field that is always sent and may be `null` is `Schema.OptionFromNullOr`, so the code past the edge reads
  an `Option` and never a `null`. `Schema.NullOr` is for a value that is only passed along.

```ts
// ❌ Bad — `assignee` is always sent, and is `null` when nobody is assigned. Declared optional,
// the first unassigned issue failed to decode and the whole list showed an error.
const Issue = Schema.Struct({ id: Schema.String, assignee: Schema.optionalKey(Member) });
```

```ts
// ✅ Good — required and nullable on the wire, an Option in the app.
const Issue = Schema.Struct({ id: Schema.String, assignee: Schema.OptionFromNullOr(Member) });
```

## 4. A Closed Set Is `Schema.Literals`

A field with a fixed set of values is declared as `Schema.Literals([...])`, never as `Schema.String` with a
membership check after the decode.

With `Schema.String` the decoded type is `string`, so the illegal value is representable everywhere between
the decode and the check, and every `switch` on it needs a default branch that hides a missing case.

```ts
// ❌ Bad — the type is `string`. A badge for a new status was never added, and nothing failed:
// the `switch` fell through to a blank badge.
const AgentRun = Schema.Struct({ id: Schema.String, status: Schema.String });
```

```ts
// ✅ Good — the set is in the Schema. The decoded type is the union, and a `switch` over it is
// checked for exhaustiveness.
const RunStatus = Schema.Literals(['queued', 'running', 'succeeded', 'failed']);
const AgentRun = Schema.Struct({ id: Schema.String, status: RunStatus });
```

## 5. A Union Uses the Discriminant the API Sends, Most Specific Member First

A discriminated union is a `Schema.Union` of plain `Schema.Struct` members, each with a `Schema.Literal` on
the field the API actually sends. `Schema.TaggedStruct` is not used for a wire type: it requires a `_tag`
field, and the API sends none.

Members are tried in the order they are declared and the first match wins. A member that matches a wider
shape, placed first, takes values meant for a later one and strips their extra fields without an error.

```ts
// ❌ Bad — both members accept an object with an `id`. An agent actor matched the first one,
// lost its `model`, and the timeline showed every agent as a person.
const Actor = Schema.Union([
  Schema.Struct({ id: Schema.String }),
  Schema.Struct({ id: Schema.String, model: Schema.String }),
]);
```

```ts
// ✅ Good — the field the API sends tells the members apart, so the order cannot matter.
const Actor = Schema.Union([
  Schema.Struct({ type: Schema.Literal('member'), id: Schema.String }),
  Schema.Struct({ type: Schema.Literal('agent'), id: Schema.String, model: Schema.String }),
]);
```

## 6. A Value Sent Back Whole Keeps Its Undeclared Fields

A value the app reads and later sends back, or stores, as a whole is declared with `Schema.StructWithRest`,
so the fields the `Schema` does not name survive the decode.

Stripping is right for a value the app only reads ([§2](#2-declare-the-fields-the-app-reads)). For a value
that makes the return trip it is data loss: what goes back is only what the app declared.

```ts
// ❌ Bad — the app edits the title and sends the issue back. The Schema kept three keys, so the
// update cleared the labels and the estimate that an agent had set.
const Issue = Schema.Struct({ id: Schema.String, title: Schema.String, status: IssueStatus });
```

```ts
// ✅ Good — the rest of the issue stays attached, and what is sent back is what was received.
const Issue = Schema.StructWithRest(
  Schema.Struct({ id: Schema.String, title: Schema.String, status: IssueStatus }),
  [Schema.Record(Schema.String, Schema.Unknown)],
);
```

A test for such a `Schema` asserts that an undeclared field survives. One that inspects only the declared
fields passes on the version that strips.

## 7. Encode With the Schema That Decoded

A value written to the phone's storage or sent in a request body is encoded with `Schema.encodeEffect`,
through the same `Schema` that decodes it. The inverse is never written by hand with `JSON.stringify` over a
domain value.

A `Schema` is one declaration of both directions. A hand-written encoder drifts from it: an `Option` or a
`Date` in the decoded type is written in a form the decoder does not accept, and the value fails to decode on
the next launch.

```ts
// ❌ Bad — the decoded issue holds an Option. Stringified by hand it was stored as
// `{"_id":"Option","_tag":"None"}`, and the cached list was discarded on every launch.
const cacheIssue = (store: KeyValueStore, issue: Issue) =>
  store.write(`issue:${issue.id}`, JSON.stringify(issue));
```

```ts
// ✅ Good — one Schema, both directions. What is written is what the decoder reads back.
const StoredIssue = Schema.fromJsonString(Issue);

const cacheIssue = (store: KeyValueStore, issue: Issue) =>
  Schema.encodeEffect(StoredIssue)(issue).pipe(
    Effect.flatMap((text) => store.write(`issue:${issue.id}`, text)),
  );
```

A `Schema` whose encoded and decoded sides differ has a property test that decoding an encoded value gives the
value back.

## 8. A Schema Is Declared Once, at Module Scope

A `Schema` is a module-level constant. It is never built inside a function or a component.

A `Schema` built inside a function is rebuilt on every call, on a path that runs per response. It also cannot
be imported, so the test, the encoder and the screen each end up with their own copy of the shape.

```ts
// ❌ Bad — a new Schema for every response, and no name a test can import.
const decodeInbox = (body: unknown) =>
  Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ id: Schema.String })))(body);
```

```ts
// ✅ Good — declared once and shared by the decoder, the encoder and the tests.
const InboxPage = Schema.Array(InboxItem);
const decodeInbox = Schema.decodeUnknownEffect(InboxPage);
```

## 9. Decode Secrets Directly Into `Redacted`

Use `Schema.RedactedFromValue` for a credential received as plain data. A plain string returned to
the caller can appear in diagnostics before a later wrapper runs. Keep the decoded value redacted
until the authorized transport or protected store needs its contents. Encoding can expose the value.

```ts
// ✅ Good — a caller can pass the grant along without handling the clear text.
import { Schema } from 'effect';

export const Grant = Schema.Struct({ secret: Schema.RedactedFromValue(Schema.String) });
```

## Checklist

Before committing code, verify:

- [ ] Each type is `type X = typeof X.Type`; no interface is written beside its `Schema`
- [ ] A response `Schema` declares only fields the app reads, and never sets `onExcessProperty: 'error'`
- [ ] Missing and null values collapse only when equivalent, and encoding preserves the wire contract
- [ ] A closed set of values is `Schema.Literals`, not `Schema.String` plus a later check
- [ ] A union discriminates on the field the API sends, with no `Schema.TaggedStruct` in a wire type and no
      member that also matches a later member's values
- [ ] A value sent back or stored whole is a `Schema.StructWithRest`, and a test asserts an undeclared field
      survives
- [ ] Stored values and request bodies are encoded with the `Schema` that decodes them, never with
      `JSON.stringify` over a domain value, and a round-trip property test covers a `Schema` whose two sides
      differ
- [ ] Every `Schema` is a module-level constant
- [ ] A decoded credential is already redacted when it reaches its first caller

## References

- [ts-effect-schema](ts-effect-schema.md) - Extends: Which values get a `Schema`, and which keep a plain predicate
- [ts-effect-schema-decode](ts-effect-schema-decode.md) - Related: Owns running the `Schema` and turning its failure into a
  tagged error
- [principle-validate-at-edge](principle-validate-at-edge.md) - Foundation: Conversions and invariants live in
  the `Schema`, once, at the boundary

## External References

- [Effect Schema documentation](https://effect.website/docs/schema/introduction/)
