---
name: "ts-effect-observability"
description: "Record safe evidence of failures and partial results. Load when tracing a boundary, logging a cause, adding annotations or testing a log sink"
type: "core"
scope: "pkg:npm/effect"
---

# Effect Logs and Spans

**Record enough to locate a failure without recording the data that caused it.**
Failure propagation is owned by [ts-effect-error-handling](ts-effect-error-handling.md).

## 1. Give the Logger a Cause It Can Recognize

Name the operation and supply a safe `Cause` as a separate log argument. An object embedded in the
message can disappear when the sink accepts only primitive message parts. If the cause may contain
private values, extract a safe category first. Keep the original failure on its propagation path.

```ts
// ✅ Good — the failure tag survives logging and carries no draft content.
import { Cause, Data, Effect } from 'effect';

class DraftUnavailable extends Data.TaggedError('DraftUnavailable') {}

export const report = (cause: Cause.Cause<DraftUnavailable>) =>
  Effect.logWarning('Draft restore failed', cause).pipe(
    Effect.annotateLogs('operation', 'draft.restore'),
  );
```

Use annotations for approved context and a span for the operation's duration and outcome.
Choose stable operation names. Keep credentials, personal identifiers, raw URLs and response bodies
out of names, annotations and messages. A typed error can still contain a raw nested cause.

## 2. Preserve Evidence of Partial Failure

Record a safe field location and issue category before translating a decode error. Retain only
schema-defined field names and safe positions. Replace dynamic keys with a fixed label and bound the
number of locations. Parser messages can quote the rejected value.

When some entries remain readable, record the unreadable count alongside the outcome. A successful
request span by itself would hide a page where every entry failed to decode.

## 3. Check the Record the Sink Emits

Run the operation through the configured logger or tracer and inspect the resulting record. A
logging call can accept annotations that its sink drops. Verify the operation, outcome and relevant
category or count. Put a distinctive synthetic private value in the input and assert it appears
nowhere in the serialized evidence, including nested causes and span attributes.

## Checklist

Before committing code, verify:

- [ ] A failure's operation and safe category reach the logger without exposing a raw private cause
- [ ] Decode evidence contains bounded safe locations or counts and excludes rejected content
- [ ] A sink test checks the emitted fields and the absence of the synthetic private value

## References

- [ts-effect-error-handling](ts-effect-error-handling.md) - Related: Owns propagation and deliberate recovery
- [ts-effect-schema-decode](ts-effect-schema-decode.md) - Related: Owns translating schema failures at the boundary
