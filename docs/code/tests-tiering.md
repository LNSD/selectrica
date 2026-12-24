---
name: "tests-tiering"
description: "Vitest scope tags, smoke and property selection, and cumulative offline, functional and acceptance tiers. Load when adding, moving or tagging tests or changing which tests a tier runs"
type: "arch"
scope: "global"
---

# Test Tags and Tiers

**Classify a test by the behavior it proves.** Its Vitest project supplies the
environment, its tags let a caller select a kind of test across projects, and its
tier determines when it runs. A rendered screen and a real server health check
are both integration tests. Only the screen can run offline.

## Give each test file one primary tag

Put a Vitest `@module-tag` before the imports. If cases need different primary tags,
split the file so each case inherits exactly one.

| What would a failure tell you? | Primary tag | Project |
|---|---|---|
| One function, schema or isolated service broke its own rule | `unit` | `logic` |
| Real collaborators disagree, a screen renders incorrectly or a server fails to start | `integration` | `logic`, `mobile`, `bounds` |
| The client disagrees with a recorded exchange or required compatibility evidence is missing | `contract` | `logic`, `claim` |
| A user cannot complete a journey in the installed app | `e2e` | `device` |

For example, rejecting a malformed value in isolation is a unit test. Decoding a
recorded server response to verify compatibility is a contract test, even when both
tests call the same decoder.

## Tag the smallest independently runnable group

Add `property` to an invariant checked over generated inputs. Add `smoke` to a small
check that establishes readiness, such as launch or sign-in. Both keep their primary
tag. Use another module tag only when every case qualifies.

```ts
// ✅ Good — every case checks an isolated invariant over generated inputs.
/** @module-tag unit */
/** @module-tag property */
```

For a subset, set `tags` on the enclosing `describe` or the individual test. A cold
launch sharing a file with visual checks can use `{ tags: ['functional', 'smoke'] }`
while the visual cases use `{ tags: 'catalogue' }`. A smoke case must arrange its own
starting state. If steps depend on the previous screen, select the whole journey together.

## Choose the earliest tier that can run the test

Each tier includes the preceding tier. Membership follows project discovery and the
device tags below. Adding an `offline` or `acceptance` tag is unnecessary.

| Tier | Coverage added | How a test joins |
|---|---|---|
| `offline` | Logic, recorded exchanges and rendered screens | Belongs to `logic` or `mobile` |
| `functional` | Android interactions, including self-hosted journeys | Belongs to `device` and carries `functional` |
| `acceptance` | Live server bounds and all remaining device cases | Belongs to `bounds` or `device`. Mark visual catalogue cases with `catalogue` |

Keep the release compatibility claim and fixture recording outside these tiers.
The contract selection replays existing exchanges. The release claim also requires
every owed exchange to exist. Mutation analysis measures how well the offline tests
detect changes and has no separate scope tag.

When introducing a tag, register it in Vitest. When a kind reaches another project,
include that project in the kind selector. An unfiltered run can pass even when a
filtered run silently omits the new case.

## Checklist

- [ ] Each test inherits one primary tag that describes its assertion.
- [ ] Additional tags select only eligible cases and include any required setup.
- [ ] The kind selector reaches the owning project and finds the intended cases.
- [ ] The earliest applicable tier includes the test and earlier tiers need no extra infrastructure.

## References

- [tests-organization](tests-organization.md) - Foundation: File placement and environment boundaries
- [tests-properties](tests-properties.md) - Related: Choosing invariants and generated inputs
