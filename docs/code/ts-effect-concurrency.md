---
name: "ts-effect-concurrency"
description: "Serialize shared transitions, check ownership and bound the lifetime of work. Load when reviewing a cache, a server switch, an interruptible write, layer startup or a background fiber"
type: "core"
scope: "pkg:npm/effect"
---

# Concurrent Effects

**A result belongs to the operation that requested it. Check that it still belongs before using it.**
One service owns the ordering of changes to the same state.

## 1. Bind Each Operation to Its Owner

Capture the owner and its authority together. A credential travels with the session that issued it.
Resolve the destination from that same session. A second lookup of the active server after a wait can
send a credential to another server. A reused address alone cannot identify a session.

Carry the owner's identity through retries, cache fills and writes. Invalidate outstanding work on a
change of owner. Cancellation saves work, but a reply can already be waiting to publish. Check the
identity again as part of publication. Use a fresh generation when leaving and returning to the same
owner must invalidate earlier work.

```ts
// ✅ Good — a late count cannot repopulate a cleared inbox, even after returning to the same account.
import { Ref } from 'effect';

interface Inbox {
  readonly generation: number;
  readonly unread: number;
}

export const publish = (inbox: Ref.Ref<Inbox>, generation: number, unread: number) =>
  Ref.update(inbox, (current) =>
    current.generation === generation ? { ...current, unread } : current,
  );
```

## 2. Serialize the Check and the Change

Use a single atomic update for a pure decision. For an effectful transition use
`SynchronizedRef.modifyEffect`, `SubscriptionRef.modifyEffect` or a shared semaphore. Every competing
writer, including deletion and invalidation, participates. A lock on the write alone leaves room for a
deletion between the ownership check and the write.

Fetch outside the critical section. Derive the new view from the latest selection inside it. A refresh
that copies the selection made before the fetch can undo a tap. Acquire a permit once at the outer
operation and keep inner steps free of attempts to reacquire that permit.

## 3. Identify the Point at Which a Change Takes Effect

Name the durable step that commits the change and the in-memory state that must agree with it. Protect
only the short transition between them from interruption. Keep network waits interruptible. If the
process can stop between writes, persist enough information to resume safely on restart.

Separate retryable housekeeping from the committed outcome. If removing an old copy fails after a
switch, retain the cleanup obligation and report the switch accurately. When deletion itself is the
promised outcome, a pending deletion cannot count as completion.

## 4. Give Shared Work a Service Scope

Start a shared load in its service's scope with `Effect.forkScoped` or `Effect.forkIn`. Use a
`FiberHandle` for one replaceable job or a `FiberMap` for independent keys. A caller that needs the
existing result joins the running fiber. Suppressing a duplicate start alone gives no such result.

Keep network recovery out of the layer acquisition path needed to show local state. Publish a safe
initial view first. Closing the scope stops its workers, while leaving one screen only ends that
screen's wait. A screen-owned read ends with its screen.

## Checklist

Before committing code, verify:

- [ ] A delayed result cannot cross an owner change, including leaving and returning to the same owner
- [ ] All writers share the atomic decision or lock, including invalidation and deletion
- [ ] Interruption before and after the commit leaves a recoverable state and an accurate outcome
- [ ] Shared work survives a departing caller, stops with its scope and leaves startup usable offline

## References

- [ts-effect-atom-react](ts-effect-atom-react.md) - Related: Owns repeated actions and screen lifetimes
- [principle-single-responsibility](principle-single-responsibility.md) - Foundation: One owner orders a transition
