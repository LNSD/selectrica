---
name: "tests-functions"
description: "Vitest and Effect test titles, Given–When–Then (GWT) markers, independent cases, fixture scope and deterministic time and concurrency. Load when writing, naming or reviewing a test case, sharing setup or testing scheduled work"
type: "core"
scope: "global"
---

# Test Function Naming and Structure

**One case describes one observable behavior.** A reader should be able to predict the assertion
from the title and find the action that produced the result at a glance.

## Name the behavior in the test report

Read the suite and case titles together as **subject + expected outcome + condition**.
Put the subject in `describe` and start the case with a present-tense verb. Include the subject
in a standalone `test` title. Name the condition that distinguishes the case from its siblings.

For example, “Inbox shows the last loaded issues when refresh fails” tells the reader what
must remain on screen. “Inbox handles errors” leaves both the failure and the outcome open.
Keep fixture names, mock setup and assertion methods out of the title.

Give each distinct scenario a name that Vitest can report and run on its own. A loop
over an empty inbox and an inaccessible inbox hides which behavior failed and can skip
the second case when the first fails. Write two cases. A property test has one name
because every generated input exercises the same claim.

## Arrange the body as Given, When, Then

Label the phases with `//* Given`, `//* When` and `//* Then` on their own lines. Separate the phases
with blank lines. Omit `//* Given` when the action needs no setup.

- **Given** sets up the inputs and state that make the named condition true.
- **When** performs one action and captures its result. In an Effect test, run the effect here.
- **Then** checks the promised outcome. Several assertions can describe the same outcome.
  Split independent actions and outcomes into separate cases.

An Effect test imports `describe`, `it` and `expect` from `@effect/vitest`, which adds
`it.effect`, `it.layer` and `it.live` to Vitest's. A case that runs an effect returns its
body as an `Effect`, written with `Effect.gen`, and `yield*` what it needs.

```ts
// ✅ Good — the title names the tie and the assertion shows which issue comes first.
import { describe, expect, it } from 'vitest';

type Issue = { key: string; priority: number };

const sortByPriority = (issues: readonly Issue[]) =>
  [...issues].sort((a, b) => a.priority - b.priority);

describe('issue list', () => {
  it('preserves the original order when priorities tie', () => {
    //* Given
    const issues = [
      { key: 'SEL-8', priority: 2 },
      { key: 'SEL-3', priority: 2 },
    ];

    //* When
    const sorted = sortByPriority(issues);

    //* Then
    expect(sorted.map((issue) => issue.key)).toEqual(['SEL-8', 'SEL-3']);
  });
});
```

## Keep fixtures as local as their state

Make each case pass in isolation and in any order. Create mutable state in `//* Given`
and release resources when the case ends, including on failure. Give each retry test its
own attempt counter. A counter left by a previous test can make the first request
succeed and skip every retry.

Share an immutable input or a stateless layer only among the cases that need it.
Use `it.layer` for a shared service and `Effect.provide` for a service specific to one
case. Keep the values that distinguish the case visible in its body or enclosing suite.

## Wait for the outcome

For a retry, timeout or debounce, use the test clock provided by `it.effect`. Fork the
waiting effect, advance `TestClock` by the interval under test and join the fiber to
observe the result. A real sleep makes the test depend on machine load.

Control ordering with `Deferred` when testing a race. Have the substitute signal when
it reaches the contested step and wait on a second signal. Perform the competing
action, release the waiting step and join the fiber before checking the final state.
A clock advance alone cannot prove which write ran first.

For a screen update, await the element that should appear.

Use Effect's `it.live` only when the real service itself matters, such as a check of the
wall clock. Explain why in a comment. Keep the result independent of public services
and the availability of a live Multica server.

## Checklist

- [ ] The full title identifies the subject, expected outcome and distinguishing condition.
- [ ] An Effect test imports from `@effect/vitest`, and a case that runs an effect returns it.
- [ ] Given, When and Then appear in order, with no empty phase.
- [ ] One action produces the result, and every assertion checks the behavior in the title.
- [ ] Each scenario runs independently, with fresh mutable state and cleanup on failure.
- [ ] Scheduled work uses the test clock, and waits end on an observable outcome.
- [ ] A race test establishes the contested ordering and observes both operations settling.

## References

- [tests-assertions](tests-assertions.md) - Related: Choosing what to compare in Then
