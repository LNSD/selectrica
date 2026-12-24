---
name: "tests-screens"
description: "Screen integration tests: rendering routes through the shared render helper, test-only routes, querying by role and name, acting with userEvent, state matchers and a stub layer through client or wrapper and failure recovery. Load when writing or reviewing a screen test, rendering a screen of the app's navigator in a test or querying a rendered screen"
type: "core"
scope: "global"
---

# Screen Tests

**MANDATORY for ALL screen integration tests in the project**

A screen test renders the app's real routes, acts through the controls a user can reach and asserts what the
user sees. Where it lives and what only a device proves are in `tests-organization`.

## Render the routes through the shared helper

Render through the shared render helper in `test/mobile/`, and pass the initial URL the test starts from. The
helper renders the app's own stack from `src/app/navigator.tsx`, with its screen options and its links, and
loads every screen through Vite, so a module mock reaches what a screen imports. Never render a screen alone or in
a navigator the test declares: it skips the app bar and the links the person meets.

```tsx
vi.mock('./fixtures/clock', () => ({ now: () => new Date('2026-01-01T09:00:00Z') }));

// ✅ Good — the app's stack opens the agents screen from its link, and the mocked clock reaches it.
await renderApp({ initialUrl: '/agents' });

// ❌ Bad — the screen renders with no app bar and no link; a wrong title or a broken path still passes.
render(<AgentsScreen />);
```

A route used only by tests is passed to the helper with the test's routes, keyed by the path that
opens it. It is never registered in `src/app/navigator.tsx`, where it would ship in the app.

```tsx
// ✅ Good — the fixture route exists only in the test.
await renderApp({ initialUrl: '/fixtures/runs', routes: { 'fixtures/runs': RunListFixture } });
```

## Query by role and name

Query by role and name first, by text second, by test id last. A role and a name are what the person sees of a
control: what kind of control it is and what its label says. A query by them fails when either changes and
survives a change of layout or style. A test id is invisible to the person and still passes when the label is
gone. A control that cannot be found by role and name is fixed in the screen, given a role and a name, not
worked around in the test.

```tsx
// ✅ Good — fails if the button loses its name.
const retry = screen.getByRole('button', { name: 'Retry' });

// ❌ Bad — passes for an icon with no label, which the person cannot tell from any other button.
const retry = screen.getByTestId('retry-button');
```

## Act with userEvent and assert state with the matchers

Act with `userEvent`: `userEvent.press`, `userEvent.type`. It goes through the same press and focus events a
user produces, so a disabled or covered control does not respond. Assert state with the React Native Testing
Library matchers, such as `toBeOnTheScreen`, `toBeDisabled` and `toHaveTextContent`, not by reading props.
How to wait for what appears afterwards is in [tests-functions](tests-functions.md).

```tsx
// ✅ Good — presses as a user does, then checks the state the user sees.
await userEvent.press(screen.getByRole('button', { name: 'Cancel run' }));
expect(await screen.findByText('Run cancelled')).toBeOnTheScreen();
expect(screen.getByRole('button', { name: 'Cancel run' })).toBeDisabled();

// ❌ Bad — calls the handler directly and reads a prop, so a disabled button still "works".
screen.getByRole('button', { name: 'Cancel run' }).props.onPress();
expect(screen.getByRole('button', { name: 'Cancel run' }).props.disabled).toBe(true);
```

## Supply services through client and wrapper

The client's services over a stub transport go in the helper's `client` option. A screen that needs another
service gets a stub layer through the `wrapper` option, which wraps the rendered routes in the providers. How a
service is replaced is in `tests-organization`. No screen test touches the network: every service a screen
reaches is a stub.

```tsx
// ✅ Good — the screen reads runs from a stub layer, with no server.
const runsWith = (runs: ReadonlyArray<Run>) => Layer.succeed(Runs, { list: Effect.succeed(runs) });

const withRuns =
  (runs: ReadonlyArray<Run>) =>
  ({ children }: { readonly children: ReactNode }) => (
    <RunsProvider layer={runsWith(runs)}>{children}</RunsProvider>
  );

await renderApp({ initialUrl: '/runs', wrapper: withRuns([queuedRun]) });
```

## Exercise failure and late completion through the screen

For a screen that depends on phone storage, fail the relevant read or write through
its supplied layer. Check what remains visible, what action is available and what
happens when the user retries. A successful response from the server alone cannot
prove that the phone saved the result.

For an action that can overlap another interaction, hold the reply while the user
acts again. Check the visible progress and request count on a repeated tap, the
field value after delayed restoration or the active route after leaving the screen.
Release the reply before making the final assertion so a stale update has a chance to run.

## Checklist

- [ ] The test renders through the shared render helper with an initial URL, never a screen alone or a navigator of its own.
- [ ] A test-only route is passed to the helper and is not registered in `src/app/navigator.tsx`.
- [ ] Elements are queried by role and name, then text, then test id; a control with no role is fixed in the screen.
- [ ] The test acts with `userEvent` and asserts state with the testing library's matchers.
- [ ] A service reaches the screen as a stub layer through the helper's `client` or `wrapper` option.
- [ ] No screen test touches the network.
- [ ] A storage-dependent screen covers a failed operation and the recovery offered to the user.
- [ ] A late reply settles before the test checks the effect of the intervening interaction.

## References

- [tests-functions](tests-functions.md) - Related: Awaiting the outcome instead of a fixed wait
