---
name: "principle-single-source-of-truth"
description: "Single source of truth — declare each fact once, derive other representations and check independent tables for coverage. Add a case at its origin and trace any silent omissions or stale copies. Load when adding a case, schema field, ordered list, lookup table, cached value or setter"
type: "principle"
scope: "global"
---

# Single Source of Truth (Derived Facts)

## Rule

Identify the declaration or write that settles a fact. Follow its readers and try one change there
alone. Look for two distinct ways the readers can fall behind.

- **A missing case.** Add a member to a closed set. Follow it through enumeration, lookup and display.
  Derive lists of the same members. Where a table adds new information, such as a label, require a
  decision for every key. An array of valid members can still omit or repeat one.
- **A stale value.** Change an input through each writer, including a reset or restore. If a reader
  can see yesterday's count beside today's items, calculate the count from the items. If the count
  includes items outside the loaded page, it is an independent fact and needs its own source.

## Examples

1. **Derive membership.** Each filter on an activity screen has a label. A separately typed list
   can omit a legal filter even when every entry in the list type-checks.

```ts
// ❌ Bad — the picker silently omits mentions.
type Filter = 'all' | 'mentions';
const filters: ReadonlyArray<Filter> = ['all'];
```

```ts
// ✅ Good — the labels define the available filters and the picker reads their keys.
import { Struct } from 'effect';

const labels = { all: 'All activity', mentions: 'Mentions' };
type Filter = keyof typeof labels;
const filters: ReadonlyArray<Filter> = Struct.keys(labels);
```

2. **Check independent decisions.** A draft stores the current step. The decoder defines the allowed
   steps in display order. A new step needs a label before the screen can display it.

```ts
// ❌ Bad — any string key is allowed and the missing review label goes unnoticed.
const labels: Record<string, string> = { compose: 'Write', send: 'Send' };
```

```ts
// ✅ Good — adding a step makes the missing label a type error.
import { Schema } from 'effect';

const Step = Schema.Literals(['compose', 'review', 'send']);
type Step = typeof Step.Type;
const labels = {
  compose: 'Write',
  review: 'Review',
  send: 'Send',
} satisfies Record<Step, string>;
const orderedLabels = Step.literals.map((step) => labels[step]);
```

The union of keys loses order and multiplicity. For example, repeating `review` between `compose`
and `send` still satisfies the label table. When a sequence is part of the contract, compare the
displayed sequence with the expected steps in order, including the number of occurrences. Deriving
the expected sequence from the same declaration would reproduce the mistake.

## Why It Matters

Two individually well-typed declarations can disagree. A new case then works in one place and disappears
in another. Derivation removes the second edit. A coverage check exposes missing independent decisions.

## Pragmatism Caveat

Equal values with independent meanings can diverge legitimately. Keep them separate. A dated snapshot
also has its own meaning. When a derived value must be cached, document who invalidates it and test
the update path. Undocumented violations are always wrong.

## Checklist

Before committing code, verify:

- [ ] Adding a member at its origin updates every enumeration of the same set automatically
- [ ] An omitted entry in a total table fails a check, and intentional subsets explain their selection
- [ ] Where order or uniqueness matters, a sequence check catches omissions, duplicates and misplaced entries
- [ ] Changing an input through any writer cannot leave a derived value stale
- [ ] A cached derivation names its invalidation owner and has an update check

## References

- [principle-open-closed](principle-open-closed.md) - Related: Locates the choice of implementation
