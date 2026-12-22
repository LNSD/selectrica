---
name: "ts-effect-error-handling"
description: "Keep expected failures typed and preserve defects and interruption. Load when reviewing a service error union, recovery, orDie, ignore, Exit or Cause"
type: "core"
scope: "pkg:npm/effect"
---

# Effect Failure Channels

**Keep a failure in the error channel until a caller can decide what to do about it.**
The meaning of a recovered value is owned by [ts-effect-result-contracts](ts-effect-result-contracts.md).

## 1. Expose Expected Failures in Service and Layer Types

Give each recoverable failure a tag the caller can act on. Translate implementation errors at the
owning boundary with `Effect.mapError`. Keep distinct remedies distinct even when the operations run
in sequence. A server may have accepted a change before saving it on the phone failed.

Reserve `Effect.orDie` and `Layer.orDie` for violated invariants where the caller has no recovery.
A locked phone, unavailable storage and an unreachable server are expected conditions. Turning them
into defects hides the retry path from the type checker.

## 2. Recover Only the Cases the Handler Understands

Use `Effect.catchTag` or `Effect.catchTags` for selected errors. A general handler is appropriate when
every member has the same recovery. Assigning a specific cause to an unrecognized error silently
misclassifies the next failure added to the union.

```ts
// ✅ Good — an expired preview can be fetched again, while a failed read still reaches the caller.
import { Data, Effect } from 'effect';

class Expired extends Data.TaggedError('Expired') {}
class ReadFailed extends Data.TaggedError('ReadFailed') {}
class Offline extends Data.TaggedError('Offline') {}

declare const preview: Effect.Effect<string, Expired | ReadFailed>;
declare const download: Effect.Effect<string, Offline>;

export const load: Effect.Effect<string, ReadFailed | Offline> = preview.pipe(
  Effect.catchTag('Expired', () => download),
);
```

## 3. Preserve Interruption and Defects

Use `Effect.result` to inspect typed failures as values. Use `Effect.exit` or `Effect.catchCause`
when the boundary owns cancellation or defect handling as well. A cancelled request must not tell
the user that the server failed.

At such a boundary, distinguish interruption alone with `Cause.hasInterruptsOnly`. A cause containing
both interruption and a defect still carries a defect. Propagate unhandled causes with
`Effect.failCause` so the next owner can inspect the complete failure.

## 4. Make Discarded Failures Deliberate

Use `Effect.ignore` only when the caller's promise still holds after failure. Record the failure or
explain at the call why losing it is harmless. A failed prefetch may leave the current page usable.
A failed save that the caller relies on must reach that caller. Check what happens to a background
fiber's failure when nobody joins it.

## Checklist

Before committing code, verify:

- [ ] Service and layer error types retain each actionable storage and network failure
- [ ] A selective handler leaves unrelated tags available to callers
- [ ] Cancellation alone produces no failure notice and a mixed cause retains its defect
- [ ] Each ignored failure preserves the promised outcome and has evidence or a local justification

## References

- [ts-effect-result-contracts](ts-effect-result-contracts.md) - Related: Owns the meaning of successful recovery
- [ts-effect-observability](ts-effect-observability.md) - Related: Owns the evidence retained on failure
- [principle-least-surprise](principle-least-surprise.md) - Foundation: A signature tells callers what can fail
