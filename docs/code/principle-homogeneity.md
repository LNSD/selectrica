---
name: "principle-homogeneity"
description: "Homogeneity — follow the established organization and conventions of peers in the same role. Compare where callers find the public contract, state, actions and wiring. Keep role-specific parts local and explain departures. Load when adding or reviewing a feature, service, adapter or another member of an existing family"
type: "principle"
scope: "global"
---

# Homogeneity (A Predictable Structure for Peers)

## Rule

A reader who knows one feature or service should be able to find the corresponding parts of another
in the same role. Start with the nearest working peer. Choose it by responsibility, lifetime and
callers. Two screens that both show a list may have different owners if one presents a temporary
search and the other follows a saved selection.

1. **Find the convention.** Follow the peer from a caller to its public contract, the code that owns
   the state and the place that supplies its dependencies. Check another peer if the first looks
   exceptional. A written boundary or layout rule takes precedence over a local example.
2. **Preserve the route through the code.** Put corresponding declarations in the same relative
   order, use the same vocabulary and expose equivalent capabilities through the same idiom.
   For example, if sibling services publish a stream and accept refresh commands, a screen should
   not need a separate subscription protocol to use the next one.
3. **Keep differences local.** Put a feature's extra actions beside the common actions. Omit parts
   that have no job. Keep the existing public surface when a private change is sufficient.

Compare the operations a maintainer performs. If adding a refresh button means finding the view
and binding one action in two features but rebuilding a service in a third, locate the first
difference and ask what requirement forces it.

## Examples

Two live lists keep their state after the screen closes. Both offer refresh. Only the second
list lets a person dismiss an invitation.

```ts
// ❌ Bad — the second list introduces a second way to subscribe and release a subscription.
import type { Effect, Stream } from 'effect';

interface Mentions {
  readonly view: Stream.Stream<readonly string[]>;
  readonly refresh: Effect.Effect<void>;
}

interface Invitations {
  readonly dismiss: (invitation: string) => Effect.Effect<void>;
  readonly listen: (show: (items: readonly string[]) => void) => () => void;
  readonly reload: Effect.Effect<void>;
}
```

```ts
// ✅ Good — both views have the same lifetime and binding pattern. Dismiss belongs only to invitations.
import type { Effect, Stream } from 'effect';

interface Mentions {
  readonly view: Stream.Stream<readonly string[]>;
  readonly refresh: Effect.Effect<void>;
}

interface Invitations {
  readonly view: Stream.Stream<readonly string[]>;
  readonly refresh: Effect.Effect<void>;
  readonly dismiss: (invitation: string) => Effect.Effect<void>;
}
```

The two interfaces can evolve separately. Neither needs a shared base interface or an optional
dismiss operation. The same reader can find the view, refresh it and see the extra action.

## Why It Matters

A second subscription convention makes each caller learn a different cleanup rule. A second layout
makes the next contributor search for the state owner before making a small change. Predictable
organization lets reviewers spot the part of an addition that needs closer attention.

## Pragmatism Caveat

A one-shot lookup needs no subscription. A feature with no independent state needs no service.
A family with no established convention starts with the simplest shape its callers need. Where
peers disagree, use the written rules and the closest matching lifetime. Leave unrelated peers
alone. Explain a necessary departure from an established convention at the declaration, including
the constraint it satisfies. Undocumented violations are always wrong.

## Checklist

Before committing code, verify:

- [ ] The comparison peer serves the same kind of caller and owns state for the same lifetime
- [ ] The contract, actions, state owner and wiring are found in corresponding places where present
- [ ] A caller can use the established subscription, refresh and cleanup conventions for shared capabilities
- [ ] Extra behavior stays local without placeholder members, empty files or a base type needed only for uniformity
- [ ] A deliberate departure explains the constraint and agrees with the written boundaries

## References

- [principle-symmetry](principle-symmetry.md) - Related: Compares operations and branches within a shared contract
- [principle-single-responsibility](principle-single-responsibility.md) - Related: Identifies which unit owns a decision
- [principle-information-hiding](principle-information-hiding.md) - Related: Keeps implementation details private
