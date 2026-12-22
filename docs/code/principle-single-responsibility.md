---
name: "principle-single-responsibility"
description: "Single Responsibility — give each unit one reason to change. Separate independently changing boundaries, disjoint state and pure decisions from effects. Keep ordering and recovery for one invariant under one owner. Load when designing services or modules, splitting a module, or reviewing code that mixes policy and I/O"
type: "principle"
scope: "global"
---

# Single Responsibility Principle (SRP)

## Rule

A module, service, hook or component owns one responsibility. Look for independent changes using
these signals.

1. **Multiple external systems**: the functions touch several distinct outside worlds (the network, the
   phone's storage, the clock, the navigation stack). Ask which policy would have to be rewritten
   if just one adapter changed. Separate that policy from the adapter.
2. **Disjoint state access**: the functions partition into groups that touch non-overlapping sets of state.
   List the state each operation reads and writes. Groups that share only a constructor and have
   independent lifetimes can move apart. Check for shared ordering constraints first.
3. **Mixed effects and transformation.** If testing a grouping rule or a retry deadline requires a
   server or clock, extract the decision as a plain function. Calling a decoder at the boundary or
   forwarding its result can stay with the read. The signal is an independently changing policy.

Name the decision each unit owns. Ask which code would change if the retry policy changed, then ask
the same question about the clock, the rendering and the transport. If those answers point to the
same function for independent reasons, separate the decisions. Start with a private function that
takes values and returns a decision. A new service needs a responsibility of its own.

A coordinator owns sequencing, cancellation and publication of a consistent result. Keep the lock,
commit order and recovery for one invariant under that owner. Delegate independent calculations and
operations without handing each collaborator a copy of the sequencing rules.

Use the smallest split that isolates the decision.

| Signal | First extraction | What stays together |
|---|---|---|
| Changing a deadline comparison requires rendering a screen | A pure decision taking the deadline and current time | The hook reads the clock on tap and updates the notice |
| Changing one input method requires editing another method's validation | The method's fields and submission logic | The parent selects the method and handles successful completion |
| Changing a storage key requires changing replacement policy | A private key or record operation | The coordinator orders writes, handles failure and publishes the result |

Check the result by tracing a failure at the boundary. If callers now have to remember which writes
to undo or in what order to call the extracted operations, return that sequence to a single owner.

## Examples

1. **One concern per service**
   An inbox feature needs the server's inbox, a copy kept on the phone, and the unread count shown on a tab.

```ts
// ❌ Bad — one service owns the HTTP calls, the storage, and the badge count. Signals 1 and 2 both
// fire: it touches the network and the phone's storage, and `fetch`/`markRead` never touch the state
// that `save`/`load` do. A change to the storage format redeploys the request code with it.
interface InboxService {
  readonly fetch: () => Effect.Effect<ReadonlyArray<InboxItem>, RequestFailed>
  readonly markRead: (id: InboxItemId) => Effect.Effect<void, RequestFailed>
  readonly save: (items: ReadonlyArray<InboxItem>) => Effect.Effect<void, StorageFailed>
  readonly load: () => Effect.Effect<ReadonlyArray<InboxItem>, StorageFailed>
  readonly unreadCount: (items: ReadonlyArray<InboxItem>) => number
}
```

```ts
// ✅ Good — each unit is describable in one sentence, and the caller composes them.

// "talk to the server's inbox"
interface InboxApi {
  readonly fetch: () => Effect.Effect<ReadonlyArray<InboxItem>, RequestFailed>
  readonly markRead: (id: InboxItemId) => Effect.Effect<void, RequestFailed>
}

// "keep the last inbox on the phone"
interface InboxStore {
  readonly save: (items: ReadonlyArray<InboxItem>) => Effect.Effect<void, StorageFailed>
  readonly load: () => Effect.Effect<ReadonlyArray<InboxItem>, StorageFailed>
}

// "count what the badge shows" — pure, so not a service at all
const unreadCount = (items: ReadonlyArray<InboxItem>): number => items.filter((item) => !item.read).length
```

2. **Separate the pure transformation from the effect**
   Showing a comment thread splits in two: one function fetches, another is a pure grouping function. Only
   the pure one holds the tricky invariant (a reply whose parent is missing becomes a root, and a reply to a
   reply stays in its thread; neither is dropped), and only the pure one can be tested with a literal.

```ts
// ❌ Bad — the grouping rule is trapped inside the request. Testing "an orphaned reply is still
// shown" now needs a stubbed server, and the first version of this skipped every reply whose
// parent was not on the page — replies to a comment on the previous page silently disappeared.
const loadThread = (api: CommentsApi, issue: IssueId) =>
  Effect.gen(function* () {
    const comments = yield* api.list(issue)
    const roots = comments.filter((comment) => comment.parentId === null)
    return roots.map((root) => ({
      root,
      replies: comments.filter((comment) => comment.parentId === root.id),
    }))
  })
```

```ts
// ✅ Good — the effect is a thin shell over a pure core.

// pure: array in, threads out — tested with an array literal, no server
const groupThreads = (comments: ReadonlyArray<Comment>): ReadonlyArray<Thread> => {
  const byId = new Map(comments.map((comment) => [comment.id, comment]))
  // a reply to a reply belongs to the thread of its top-most ancestor on the page
  const rootOf = (comment: Comment): Comment => {
    const parent = comment.parentId === null ? undefined : byId.get(comment.parentId)
    return parent === undefined ? comment : rootOf(parent)
  }
  return comments
    .filter((comment) => rootOf(comment) === comment)
    .map((root) => ({
      root,
      replies: comments.filter((comment) => comment !== root && rootOf(comment) === root),
    }))
}

const loadThread = (api: CommentsApi, issue: IssueId): Effect.Effect<ReadonlyArray<Thread>, RequestFailed> =>
  api.list(issue).pipe(Effect.map(groupThreads))
```

3. **Separate time from the decision**

A retry becomes available at its deadline. The caller reads the clock when the person taps.

```ts
// ❌ Bad — checking equality at the deadline requires controlling the global clock.
const retryAllowed = (deadline: number) => Date.now() >= deadline;
```

```ts
// ✅ Good — the caller supplies the time and a plain test can exercise the exact boundary.
const retryAllowed = (deadline: number, now: number) => now >= deadline;
```

## Why It Matters

A unit with one responsibility has one reason to change. A storage layer changing its format cannot break the
inbox request, because it does not contain any. An API gaining an endpoint cannot break the badge count.

The testability consequence is concrete: anything fused to an effect can only be exercised by stubbing a
server or the phone's storage — so the cases that are awkward to set up end up untested, and the ones that
are set up are slow enough to skip in the edit loop. Separable pure logic is tested with a literal and an
assertion, in milliseconds, at the point of the change.

## Pragmatism Caveat

Small units that touch two systems are not automatically wrong. A service that writes an issue to the
server and records the pending write on the phone is one concern when the point of the service is the
coupling between them (an action taken offline is never lost) — splitting them would put the invariant in
neither half.

When a signal fires and you keep the concerns together, say why in a comment at the declaration (a shared
invariant, an ordering guarantee, a lifetime that cannot be split). An undocumented violation is always
wrong.

## Checklist

Before committing code, verify:

- [ ] Two independent changes can be traced to separate decisions, even if they live in one file
- [ ] No unit both performs effects and holds a non-trivial pure algorithm — the algorithm is a plain function
- [ ] Operations over disjoint state have separate owners or share a named lifetime or invariant
- [ ] A policy change leaves unrelated adapters and presentation logic unchanged
- [ ] A failure between steps leaves one coordinator responsible for ordering, recovery and publication
- [ ] Deliberate co-location of concerns is explained in a comment at the declaration

## References

- [principle-law-of-demeter](principle-law-of-demeter.md) - Related: Overloaded units are the ones callers end
  up navigating through
- [principle-information-hiding](principle-information-hiding.md) - Related: A module can only own one
  responsibility if callers cannot reach past its surface

## External References

- [SOLID: The Single Responsibility Principle (Uncle Bob)](https://blog.cleancoder.com/uncle-bob/2014/05/08/SingleReponsibilityPrinciple.html)
