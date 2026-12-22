---
name: "principle-representable-states"
description: "Make invalid states unrepresentable — try to construct a contradictory value, group dependent facts into variants, publish them together and handle closed choices exhaustively. Preserve independent facts such as readable content during refresh failure. Load when modelling state, optional fields, flags, transitions or actions"
type: "principle"
scope: "global"
---

# Make Invalid States Unrepresentable (State Invariants)

## Rule

Start with an operation that needs a fact. State the implication in the caller's terms, such as
“if a comment is accepted, I can open its server copy.” Then try to break it.

1. **Construct the smallest contradiction.** Try a fresh value and an update to a valid value.
   Omit a required payload, retain a forbidden one or call an action in the wrong phase. Encode
   stable relationships in the type. For a fact that can expire, such as ownership of the current
   view, identify the transition that checks it before publication.
2. **Trace the writers.** Check initial construction, restoration, success, failure and cancellation
   where present. If a reader can observe a new phase with an old payload between writes, publish
   one replacement value. Derive flags that repeat the phase.
3. **Keep a legal combination.** For instance, refreshing a cached list can fail while the last
   successful list remains readable. Keep the snapshot independent of the refresh outcome.
4. **Add a case on paper.** A decision that needs to distinguish every internal case must fail
   type-checking when one is added. An explicit return type excluding undefined on an exhaustive
   switch or a complete keyed table makes omissions visible. Resolve unknown wire values at the edge.

## Examples

A comment waiting to send must carry no server reference. Once accepted, it needs the reference
to open the server copy.

```ts
// ❌ Bad — an accepted comment can lack the reference needed to open it.
type Delivery = { readonly accepted: boolean; readonly reference?: string };
```

```ts
// ✅ Good — accepting a comment requires its reference in the same update.
type Accepted = { readonly state: 'accepted'; readonly reference: string };
type Delivery = { readonly state: 'queued'; readonly reference?: never } | Accepted;

const commentPath = (delivery: Accepted) => `/comments/${encodeURIComponent(delivery.reference)}`;

const actionLabel = (delivery: Delivery): string => {
  switch (delivery.state) {
    case 'queued':
      return 'Send';
    case 'accepted':
      return 'Open';
  }
};
```

The new shape rejects `{ state: 'accepted' }` and a queued value cannot be passed to `commentPath`.
Try assigning `{ ...accepted, state: 'queued' }` to `Delivery` too. Simply omitting `reference` from
the queued type would let the spread retain a server reference. The optional `never` field rejects
that string. Use it where carrying the value would violate the contract. Adding a rejected case
makes `actionLabel` incomplete.

## Why It Matters

A caller that can construct an impossible combination forces every reader to invent a recovery.
The type can catch that mistake at construction and point to decisions affected by a new state.

## Pragmatism Caveat

Membership in a changing collection and ownership by the active account need runtime evidence.
Check these facts at the transition that depends on them. Keep a permissive external shape local
to its decoder. Document any internal representation that admits invalid combinations and name the
operation that enforces the invariant. Undocumented violations are always wrong.

## Checklist

Before committing code, verify:

- [ ] Fresh values and updates both reject violations of stable relationships, including forbidden payloads
- [ ] Every writer, including restoration and failure paths, publishes dependent fields together
- [ ] Independent facts can still coexist, including cached content and refresh failure
- [ ] A new case makes every decision requiring full coverage fail type-checking until handled
- [ ] Remaining runtime invariants have an identified check and any exception is explained

## References

- [principle-validate-at-edge](principle-validate-at-edge.md) - Related: Establishes facts from external input
