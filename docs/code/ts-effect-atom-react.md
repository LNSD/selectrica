---
name: "ts-effect-atom-react"
description: "Render every AsyncResult outcome and define the lifetime of each action. Load when reading atoms in a screen, restoring input, handling a second tap or navigating after an await"
type: "core"
scope: "pkg:npm/%40effect/atom-react"
---

# React Atom Lifetimes

**A screen owns what the user sees and does while an atom settles.**
The lifetime of shared work is owned by [ts-effect-concurrency](ts-effect-concurrency.md).

## 1. Render Every Reachable `AsyncResult` Outcome

Handle `Initial`, `Failure` and `Success` with `AsyncResult.match` or exhaustive branches. A failed
runtime can prevent every dependent atom from succeeding. Handle that failure once above the
dependent screens and offer a retry that rebuilds the failed dependency.

```ts
// ✅ Good — a failed first read leaves a visible action even when there is no previous value.
import * as AsyncResult from 'effect/reactivity/AsyncResult';

export const firstReadLabel = (result: AsyncResult.AsyncResult<number, Error>) =>
  AsyncResult.match(result, {
    onInitial: () => 'Counting unread issues…',
    onFailure: () => 'Count unavailable. Try again.',
    onSuccess: ({ value }) => `${value} unread`,
  });
```

Show refresh progress independently of the last result. Keep a readable copy visible during a
refresh and after a failed attempt. With no copy, a retry gives immediate feedback even while the
previous failure remains in state.

## 2. Decide What a Second Tap Does

Choose whether a repeated action replaces the first, joins it or is refused while busy. A new
invocation of a default `Atom.fn` interrupts its previous run. Replacement suits a changed search
term. It can start a second request when the user meant to retry a load already in progress.

For a shared refresh, join the service's running load. For a submission that must run once, guard
the action across all entry points and show the busy state until it settles.

## 3. Check That a Completion Still Belongs to the Screen

Decide whether an action may finish after the screen closes. A setter in `promiseExit` mode can
keep work alive after unmount. After waiting, check the operation is still current and the route
still focused before navigating or showing a prompt. Otherwise a late reply can take the user away
from the screen they just opened. Keep required service cleanup independent of navigation.

## 4. Restore Input Without Overwriting Edits

Read a saved draft before mounting the editable form and pass it as initial state, or apply a late
draft only while the field remains untouched. Clearing a field is an edit too. Checking whether
the value is empty would restore text the user just removed. A failed restore leaves the user a
way to enter new text.

## Checklist

Before committing code, verify:

- [ ] Initial load, failed startup, refresh with a copy and retry without a copy each render a usable state
- [ ] A second tap has a defined effect on the running action and the number of requests
- [ ] A completion after leaving the route cannot redirect the user or show a stale prompt
- [ ] Typing or clearing a field before a delayed restore preserves the edit

## References

- [ts-effect-concurrency](ts-effect-concurrency.md) - Related: Owns the service scope of shared work
- [principle-representable-states](principle-representable-states.md) - Foundation: Preserve independent facts during refresh
