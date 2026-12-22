---
name: "ts-effect-result-contracts"
description: "Tie the success channel of Effect.Effect to the decoder or operation that supplies it. Distinguish empty success, a missing value and failure. Load when reviewing Effect signatures, bodyless replies, Schema.Decoder parameters, fallbacks, Exit handling or error recovery"
type: "core"
scope: "pkg:npm/effect"
---

# Effect Result Contracts

**Every success of `Effect.Effect<A, E, R>` produces an `A`, including recovery paths.**
The rules for generic defaults and overloads are owned by [ts-generics](ts-generics.md).
Boundary decoding is owned by [ts-effect-schema-decode](ts-effect-schema-decode.md).

## 1. Tie a Decoded Success to Its Decoder

A caller that requests a decoded payload supplies a `Schema.Decoder<A>` or an operation that
produces the payload. Follow the success channel through the runner. If an empty response can
bypass the decoder, that branch cannot promise a caller-selected `A`.

```ts
// ❌ Bad — the caller asks for a title even when there is no body to decode.
import type { Effect, Schema } from 'effect';

declare function publish<A>(decoder: Schema.Decoder<A> | 'empty'): Effect.Effect<A>;
const missing = publish<{ title: string }>('empty');
```

```ts
// ✅ Good — both paths send the request, and only the payload path reads the response body.
import { Data, Effect, Schema } from 'effect';

class PublishFailed extends Data.TaggedError('PublishFailed') {}
interface Reply {
  readonly decode: <A>(decoder: Schema.Decoder<A>) => Effect.Effect<A, PublishFailed>;
}
declare const submit: Effect.Effect<Reply, PublishFailed>;

const publish = <A>(decoder: Schema.Decoder<A>) =>
  Effect.flatMap(submit, (reply) => reply.decode(decoder));
const publishWithoutBody = Effect.asVoid(submit);

const published = publish(Schema.Struct({ title: Schema.String }));
```

Trace the bodyless path with a successful submission and a failed one. Check that it submits the
request, skips the body read and propagates a submission failure. Returning `Effect.void` in place
of `submit` silently skips the request. Applying `Effect.asVoid` after decoding still reads the body.
Neither mistake is visible in the success type alone.

## 2. Preserve the Difference Between Completion, Absence and Failure

Use `Effect.void` for an already completed step with no value. Use `Effect.asVoid` to discard a
successful value while keeping the work, failures and requirements of an existing operation.
A lookup that can succeed without a match carries that fact in its success type.

```ts
// ✅ Good — an absent draft is distinct from a store that could not be read.
import { Data, type Effect, type Option, Schema } from 'effect';

const Draft = Schema.Struct({ title: Schema.String });
type Draft = typeof Draft.Type;
class ReadFailed extends Data.TaggedError('ReadFailed') {}
declare const loadDraft: Effect.Effect<Option.Option<Draft>, ReadFailed>;
```

Trace each handler to the channel it returns. A handler may propagate or translate a typed failure.
If it recovers with a value, check what the caller infers from it. Returning `Option.none()` makes the
caller believe no draft exists. Only recover as absent when the contract explicitly equates that
failure with absence. Exercise a missing record and an unavailable store separately.

## 3. Check What a Completed Exit Proves

Use `Exit.isSuccess` to establish that the operation completed before reporting its result. A failed
`Exit` alone cannot tell the caller which steps finished. If a local change and remote confirmation
can succeed independently, represent that distinction in the result. A failed local write cannot
justify telling the user that only confirmation remains.

Use `Effect.option` only when every typed failure means absence. For example, a missing index can
start empty, while an unreadable index must prevent a replacement that would orphan existing entries.
Failure classification is owned by [ts-effect-error-handling](ts-effect-error-handling.md).

## Checklist

Before committing code, verify:

- [ ] A payload requires its decoder. A bodyless call submits, skips decoding, succeeds with void and preserves submission errors
- [ ] Each handler preserves a typed failure or returns a justified success, including any mapping to absence
- [ ] Each outcome derived from an `Exit` has evidence for every step it claims completed

## References

- [ts-effect-error-handling](ts-effect-error-handling.md) - Related: Owns typed recovery and interruption
- [ts-generics](ts-generics.md) - Related: Owns generic return paths, defaults and overloads
- [ts-effect-schema-decode](ts-effect-schema-decode.md) - Related: Owns decoding and mapping schema failures
- [principle-representable-states](principle-representable-states.md) - Foundation: Keeps valid outcomes distinct
