---
name: "principle-symmetry"
description: "Symmetry — compare equivalent operations side by side. Align argument order, result shapes, steps and failure handling. Keep branches at one level of abstraction and check real inverse operations together. Preserve meaningful differences and explain exceptions. Load when reviewing similar functions, paired operations, transitions or branches"
type: "principle"
scope: "global"
---

# Symmetry (Make Behavioral Differences Visible)

## Rule

Compare two operations from the caller's point of view. State what they promise in common and what
must differ. A reader should be able to locate the difference without tracing both implementations
from scratch.

1. **Compare the calls.** Substitute one operation for its peer. Keep corresponding arguments in
   the same order. For the same outcome, give the caller the same result shape and the same way
   to distinguish absence from failure.
2. **Compare the paths.** Walk a successful case and the same failure or cancellation through both
   bodies. Align the names and order of corresponding steps. If one path retries, clears a value
   or drops an error, identify the requirement behind the difference.
3. **Compare the branches.** Keep statements in one body at the same level of abstraction. In a
   dispatch, let comparable cases all describe the decision or all perform the simple operation.
   Extract a branch that hides a separate procedure among calls to named operations.
4. **Check both directions.** Where a real pair exists, keep the operations in the same module
   at the same level and in the same vocabulary. Trace the same identity and lifetime through both. Check
   what a save followed by a load must preserve, or what releases an acquired resource on failure.

Keep independent implementations separate when they only look alike. If both encode one policy,
identify its owner under [principle-single-source-of-truth](principle-single-source-of-truth.md).

## Examples

1. **Compare the missing case.** Two local lookups answer whether a reference is present in a
   cache. Neither performs I/O.

```ts
// ❌ Bad — a caller changing lookups must reorder arguments and rewrite the missing case.
const cachedTitle = (titles: ReadonlyMap<string, string>, key: string) => titles.get(key);
const cachedLabel = (key: string, labels: ReadonlyMap<string, string>) => labels.get(key) ?? '';
```

```ts
// ✅ Good — each lookup preserves the distinction between an empty string and a missing entry.
const cachedTitle = (titles: ReadonlyMap<string, string>, key: string) => titles.get(key);
const cachedLabel = (labels: ReadonlyMap<string, string>, key: string) => labels.get(key);
```

2. **Compare the branches.** A list hides an archived entry and clears its unread mark. Restoring
   an entry already has a named transition.

```ts
// ❌ Bad — one branch hides the cleanup policy inside the dispatch.
type List = { readonly visible: readonly string[]; readonly unread: readonly string[] };
declare function restore(list: List, id: string): List;

const update = (list: List, action: 'archive' | 'restore', id: string): List => {
  switch (action) {
    case 'archive':
      return {
        visible: list.visible.filter((entry) => entry !== id),
        unread: list.unread.filter((entry) => entry !== id),
      };
    case 'restore':
      return restore(list, id);
  }
};
```

```ts
// ✅ Good — both branches name the transition and the archive operation owns both changes.
type List = { readonly visible: readonly string[]; readonly unread: readonly string[] };
declare function restore(list: List, id: string): List;

const archive = (list: List, id: string): List => ({
  visible: list.visible.filter((entry) => entry !== id),
  unread: list.unread.filter((entry) => entry !== id),
});

const update = (list: List, action: 'archive' | 'restore', id: string): List => {
  switch (action) {
    case 'archive':
      return archive(list, id);
    case 'restore':
      return restore(list, id);
  }
};
```

## Why It Matters

A missing cache entry can trigger a read. An empty label can be a valid saved value. When one
lookup silently conflates the two, the caller can skip the read and leave the screen blank.
Comparing the same input across peers makes that defect visible.

## Pragmatism Caveat

Different promises justify different code. A read may retry when a write must run once. A one-way
projection has no inverse. A scoped resource may already have a finalizer. Avoid inventing an
inverse, a dummy failure or a forwarding helper just to make two bodies line up. Keep a required
library convention at its boundary. Explain a deliberate difference between apparent peers where
they diverge. Undocumented violations are always wrong.

## Checklist

Before committing code, verify:

- [ ] Equivalent calls take corresponding arguments in the same order and return compatible shapes
- [ ] The same missing, failed or interrupted input has the same meaning on both paths
- [ ] Corresponding steps share order and vocabulary, with a reason for each behavioral difference
- [ ] Comparable branches operate at one level without padding or a hidden procedure
- [ ] Each real pair lives in one module and preserves the required identity, data or cleanup guarantee
- [ ] A deliberate exception is explained at the point of divergence

## References

- [principle-homogeneity](principle-homogeneity.md) - Related: Compares how peers in a family are organized
- [principle-least-surprise](principle-least-surprise.md) - Related: Owns the names of paired operations
- [principle-single-source-of-truth](principle-single-source-of-truth.md) - Related: Identifies duplicated facts

## External References

- [Symmetry, in Kent Beck's Implementation Patterns](https://blog.iterate.no/2012/06/20/programming-like-kent-beck/)
- [Mastering Programming — Kent Beck](https://tidyfirst.substack.com/p/mastering-programming)
- [The Value of Symmetry — Scott Allen](https://odetocode.com/blogs/scott/archive/2011/02/07/the-value-of-symmetry.aspx)
- [Consistency creates cognitive leverage — A Philosophy of Software Design](https://danlebrero.com/2021/02/24/philosophy-of-software-design-summary/)
- [Single Level of Abstraction Principle](https://principles-wiki.net/principles:single_level_of_abstraction)
