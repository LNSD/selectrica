---
name: "ts-generics"
description: "A generic result needs evidence on each success path, and an empty result or default keeps its actual type. Load when reviewing generic returns, overloads, assertions, omitted arguments or fallback branches"
type: "core"
scope: "global"
---

# Generic Returns and Defaults

**Every successful return path must produce the type the caller was promised.** A type parameter
can describe a value supplied by the caller or produced by a supplied operation.

## 1. Require an Input That Produces the Result

When a caller chooses `A`, trace each returned value of type `A` to an input or operation that
produces it. A type argument alone supplies no runtime evidence. Check the implementation as well
as the public signature.

A branch that returns an empty collection or `Option.none<A>()` supplies no element of type `A`.
It needs no producer for an element. Follow the populated branches to check where each element
comes from.

```ts
// ❌ Bad — the caller can request a number even though the reader only has text.
declare function readTitle<A>(text: string): A;
const count = readTitle<number>('Unread');
```

```ts
// ✅ Good — the reader returns text and the caller computes the length it needs.
const readTitle = (text: string) => text.trim();
const count = readTitle('Unread').length;
```

Trace the success value through any wrapper to the branch that constructs it. A decoder establishes
its output only on paths that use it. A function that always fails has no successful value to prove.

## 2. Give Empty Returns and Defaults Their Actual Types

A successful operation with no result returns void. A lookup that can miss represents absence in its
result. A default for an arbitrary type parameter must come from an input of that type. A generic
constraint describes a minimum shape and cannot supply additional fields a caller might require.

```ts
// ❌ Bad — omitting the map still promises every route the caller chose.
declare function routes<A extends Record<string, string>>(extra?: A): A;
const path = routes<{ inbox: string }>().inbox;
```

```ts
// ✅ Good — the default guarantees home and callers must account for a missing inbox.
const routes = (extra: { readonly inbox?: string } = {}) => ({ ...extra, home: '/' });
const basic = routes();
const extended = routes({ inbox: '/inbox' });
```

## 3. Check Both Sides of Each Overload

For each public signature, pair a valid call with one that omits its evidence. Check the inferred
success type as well as what an explicit type argument can demand. Then check the implementation.
An overload can hide a branch returning the wrong value even when callers see the right signature.

```ts
// ❌ Bad — the empty path accepts a result type whose fields cannot be produced.
declare function reply<A>(body: 'empty' | (() => A)): A;
const title = reply<{ title: string }>('empty').title;
```

```ts
// ✅ Good — only the producer overload has a type parameter.
function reply(body: 'empty'): void;
function reply<A>(body: () => A): A;
function reply<A>(body: 'empty' | (() => A)): A | undefined {
  if (body === 'empty') return undefined;
  return body();
}

const empty = reply('empty');
const title = reply(() => ({ title: 'Inbox' })).title;
```

The explicit call `reply<number>('empty')` must fail type-checking. The valid call with a producer
still infers the type of the returned object.

## Checklist

Before committing code, verify:

- [ ] Every path that supplies a value of the caller's chosen type has a source for that value
- [ ] A missing argument or empty reply cannot promise fields or payloads chosen by the caller
- [ ] Each overload accepts the intended call, rejects the unsupported one and agrees with its return branch

## References

- [principle-representable-states](principle-representable-states.md) - Foundation: Keeps dependent choices together
- [ts-effect-result-contracts](ts-effect-result-contracts.md) - Related: Owns the success channel of an Effect
