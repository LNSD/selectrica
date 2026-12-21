---
name: "ts-effect-schema"
description: "Which values get an Effect Schema and which do not: Schema as the only validation library, the origin test that makes a typed route parameter or stored value as untrusted as an API response, and the plain predicate kept for a union the app owns and for the render path. Load when deciding whether a value needs a Schema, adding a validation dependency, or writing a type guard"
type: "core"
scope: "pkg:npm/effect"
---

# Schemas

**A `Schema` checks the shape of a value the app did not produce, and nothing else.** A value that comes from
outside gets one; a value the compiler already typed does not.

Where the decode happens, and what the code past it may assume, is owned by
[principle-validate-at-edge](principle-validate-at-edge.md). This document owns the decision that comes before
it: whether a value gets a `Schema` at all.

## 1. `Schema` Is the Only Validation Library

Every shape check on outside input is an Effect `Schema`. No second validation library is added, and no
hand-written `typeof` ladder stands in for one.

One library means one failure type to map, one way to derive a type from a declaration, and one source of
generated values for property tests. A second library splits all three: its failures need their own mapping to
a tagged error, and its declarations cannot be reused by a `Schema` that embeds them.

```ts
// ❌ Bad — a guard written by hand checks two of the five fields the screen reads. The server
// renamed `title`, the guard still passed, and the inbox rendered rows with no text.
const isInboxItem = (value: unknown): value is InboxItem =>
  typeof value === 'object' && value !== null && 'id' in value && 'kind' in value;
```

```ts
// ✅ Good — the declaration is the check. A field the screen reads cannot be left out of it,
// because the type the screen uses is derived from the same declaration.
const InboxItem = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(['mention', 'assignment', 'run_finished']),
  title: Schema.String,
});
```

## 2. A Value Gets a Schema by Its Origin, Not Its Type

A value gets a `Schema` when it enters from outside the app and its shape is not the app's to guarantee: a
response from the Multica API, a value read back from the phone's storage, a deep link, a route parameter, a
push notification payload.

The test is where the value came from, not how it is typed. `unknown` is a hint, not the rule. A value handed
over by a library is untrusted even when the library types it, because that type is a claim the library makes
and not a fact the compiler checked. A route parameter arrives typed `string`, and it is still whatever the
link that opened the app contained.

```ts
// ❌ Bad — the parameter is typed, so it looked safe. A shared link carried `status=closed`, a
// value the app never writes, and the filter matched nothing: an empty list with no explanation.
const { status } = useRoute<RouteProp<{ Issues: { status: IssueStatus } }, 'Issues'>>().params;
```

```ts
// ✅ Good — the parameter is decoded like any other outside value. A link the app cannot read
// falls back to the unfiltered list instead of an empty one.
const IssueStatus = Schema.Literals(['todo', 'in_progress', 'done']);

const IssueFilter = Schema.Struct({ status: IssueStatus });

const filter = Schema.decodeUnknownOption(IssueFilter)(useRoute().params);
```

## 3. A Value the App Owns Keeps a Plain Predicate

A `Schema` is not used on a value the compiler already typed. Three cases keep ordinary TypeScript:

- **A union the app declared.** Narrowing one is a predicate or a `switch` on its discriminant. A decode would
  re-prove a fact the compiler holds, and add a failure branch that can never run.
- **A check that depends on other state.** Whether the workspace is signed in, or an issue is still in the
  cache, is a question about the app and not about the payload. It stays in the domain.
- **The render path.** A decode costs far more than a predicate. It runs once where the value enters, never
  per row of a list and never on each render.

```ts
// ❌ Bad — the items were decoded when the response arrived. Decoding them again for every
// render re-proves it, and scrolling a long inbox dropped frames on a mid-range phone.
const mentions = items.filter((item) => Schema.is(Mention)(item));
```

```ts
// ✅ Good — a predicate narrows a union the app owns. It costs nothing and cannot fail.
const mentions = items.filter((item): item is Mention => item.kind === 'mention');
```

## Checklist

Before committing code, verify:

- [ ] No validation library other than Effect `Schema` is imported, and no hand-written guard checks the shape
      of an outside value
- [ ] Every value entering from the API, the phone's storage, a deep link, a route parameter or a notification
      has a `Schema`, including the ones a library hands over already typed
- [ ] No `Schema` decodes a value the compiler already typed; a union the app declared is narrowed with a
      predicate or a `switch`
- [ ] No check that needs other state was moved into a `Schema`
- [ ] No decode runs per list row or per render

## References

- [principle-validate-at-edge](principle-validate-at-edge.md) - Foundation: Where the decode happens, and why
  nothing past it checks again
