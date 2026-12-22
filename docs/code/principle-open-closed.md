---
name: "principle-open-closed"
description: "Open–Closed Principle — add an implementation where the existing contract is supplied. Trace one more comparable addition and remove repeated selection from consumers whose behavior stays the same. Keep registration and exhaustive handling of new outcomes explicit. Load when adding an adapter, strategy, protocol or provider, or reviewing repeated branches"
type: "principle"
scope: "global"
---

# Open–Closed Principle (OCP)

## Rule

Start with the behavior a caller relies on. For a list reader this might include ordering, how it
signals the last page and whether a failed read leaves the current page available for retry.
Compare two implementations that make those promises. Identify the operation that varies.

Trace one more implementation through the same callers. Classify each required edit.

- **Implementation and selection.** Add the operation, its tests and the wiring that selects it.
  Supply a value when the caller only needs data. Use the existing operation or service when the
  caller controls when work happens.
- **Unchanged behavior.** If the same provider check must be added to the list renderer and its retry
  handler just to interpret a new cursor, move cursor interpretation to the reader. Both consumers
  already know how to use the result.
- **Changed behavior.** If the new reader can also report that the list is incomplete, the caller
  has a new decision. Extend the result and handle it everywhere it matters. A catch-all that
  displays an incomplete list as complete hides a broken promise.

## Examples

An activity list orders entries by time or by unread status. Adding a third ordering should leave
the code that selects the first visible entries unchanged.

```ts
// ❌ Bad — each new ordering changes the list even though the visible limit stays the same.
type Entry = { readonly time: number; readonly unread: boolean };
const firstEntries = (entries: readonly Entry[], order: 'recent' | 'unread') =>
  [...entries]
    .sort((a, b) => order === 'recent' ? b.time - a.time : Number(b.unread) - Number(a.unread))
    .slice(0, 5);
```

```ts
// ✅ Good — each ordering supplies the comparison the list already needs.
type Entry = { readonly time: number; readonly unread: boolean };
type Compare = (a: Entry, b: Entry) => number;
const recentFirst: Compare = (a, b) => b.time - a.time;
const unreadFirst: Compare = (a, b) => Number(b.unread) - Number(a.unread);
const firstEntries = (entries: readonly Entry[], compare: Compare) =>
  [...entries].sort(compare).slice(0, 5);
```

Adding oldest-first ordering changes the comparison and its selection. The limit and preservation of
the input list still belong to `firstEntries`. Check both promises for each ordering.

## Why It Matters

Repeated selection logic makes it possible to add support on one screen and silently omit another.
A narrow contract lets existing behavior keep its tests when a new implementation arrives.

## Pragmatism Caveat

Registration tables and exhaustive decisions about a closed set of outcomes are expected to change.
A new user action can require new handling in every affected view. Keep that compiler feedback.
Wait for evidence of variation before introducing an interface or registry. Document any necessary
provider-specific branch in a shared consumer and the constraint that requires it. Undocumented
violations are always wrong.

## Checklist

Before committing code, verify:

- [ ] The new implementation and a peer meet the same caller expectations, including failure behavior
- [ ] Tracing one comparable addition leaves consumers with unchanged behavior free of new branches
- [ ] Every required consumer edit handles a changed promise or an explicit selection decision
- [ ] A new outcome reaches each affected decision without being swallowed by an existing fallback
- [ ] A necessary provider branch in a shared consumer explains the constraint at the decision

## References

- [principle-single-responsibility](principle-single-responsibility.md) - Related: Identifies decisions that change independently
