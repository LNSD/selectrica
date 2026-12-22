---
name: "ts-effect-branded-identifiers"
description: "Use Effect Schema.brand for identifiers that could target the wrong resource when swapped, retain the brand across calls and check ownership separately. Load when reviewing ID fields, positional or named IDs, composite keys, resource lookups or destructive operations"
type: "core"
scope: "pkg:npm/effect"
---

# Branded Identifiers with Effect Schema

**Give distinct identities distinct types when exchanging them could target the wrong resource.**
Boundary decoding is owned by [ts-effect-schema-decode](ts-effect-schema-decode.md).

## 1. Establish the Brand Where the ID Enters the Domain

Start at a lookup, write or deletion. Identify which values select the resource and its owner. If
substituting one kind of ID for another would target the wrong record, give each kind a distinct brand.
Two aliases of `string` remain interchangeable. Establish each brand when decoding the corresponding
field or generating the identifier. Keep one definition per identity across representations.

Apply `Schema.brand` to the schema for the underlying value and derive the type from that schema.
Reuse the branded field in network and stored records. For an ID created locally, call the branded
schema’s `make` only when the generator guarantees its constraints. Decode outside input at the
boundary. A brand on `Schema.String` alone accepts any string, including the empty string.

```ts
// ❌ Bad — even named fields accept a draft ID in the team position.
type TeamId = string;
type DraftId = string;
const draftKey = (owner: { team: TeamId; draft: DraftId }) =>
  JSON.stringify([owner.team, owner.draft]);
```

```ts
// ✅ Good — the two decoded fields carry distinct identities even though both encode as strings.
import { Schema } from 'effect';

const TeamId = Schema.String.pipe(Schema.brand('TeamId'));
type TeamId = typeof TeamId.Type;
const DraftId = Schema.String.pipe(Schema.brand('DraftId'));
type DraftId = typeof DraftId.Type;

const DraftOwner = Schema.Struct({ team: TeamId, draft: DraftId });
```

## 2. Preserve Identity Through the Last Domain Operation

Trace the decoded IDs through state, selection, service parameters and storage keys until encoding.
At each signature, substitute a wrong-kind ID in **one position at a time**. Keep the other values
valid. Swapping both at once can miss a partially widened signature. A helper taking `team: string`
and `draft: DraftId` rejects a team in the draft position but accepts a draft in both positions.
Narrow the first parameter that accepts a wrong ID. Preserve the brand through its callers.

```ts
// ✅ Good — a caller must supply both identities in their proper roles before key construction.
const draftKey = (owner: typeof DraftOwner.Type) => JSON.stringify([owner.team, owner.draft]);
```

Given a decoded `owner`, both `draftKey({ ...owner, team: owner.draft })` and
`draftKey({ ...owner, draft: owner.team })` must fail type-checking at the changed field.
The valid call `draftKey(owner)` must still produce the same key.

## 3. Check Ownership When Applying a Result

Two IDs of the same kind remain interchangeable. A valid draft ID can still belong to another team.
When the active team can change during a request, compare the captured owner to the current owner
before publishing. Exercise a late result after a change of team, including equal local draft IDs.
Keep format validation at the boundary. Plain display text needs no identity brand.

## Checklist

Before committing code, verify:

- [ ] Each confusable ID uses a distinct `Schema.brand` at decoding or trusted generation without a cast
- [ ] Each position rejects a wrong-kind ID with the others held valid, and valid IDs keep the original encoding
- [ ] A late result for another owner cannot update the current owner's state

## References

- [principle-validate-at-edge](principle-validate-at-edge.md) - Foundation: Establishes trust at the boundary
- [ts-effect-schema-declare](ts-effect-schema-declare.md) - Related: Owns schema declarations and their derived types
