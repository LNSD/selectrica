# Screen integration tests

These tests render the app's real React Navigation stack from `src/app/navigator.tsx` through [`render-app.tsx`](render-app.tsx), in the
`mobile` Vitest project with `vitest-native`. How to write one: the
[tests-screens](../../docs/code/tests-screens.md) code rule; what it cannot prove:
[tests-organization](../../docs/code/tests-organization.md).

Run them through the `/code-test` skill: `just test-mobile`, or `just test-mobile <file>` for one screen.

## What the environment replaces

`vitest-native` renders the real `react-native` for Android and replaces reanimated, worklets,
`react-native-safe-area-context` and `react-native-screens` by default; it prints the list when a run starts.
The phone's private files are an in-memory tree in [`file-system.setup.ts`](file-system.setup.ts), under the app's own image store.
React Navigation is not replaced: `vitest.config.ts` turns vitest-native's navigation preset off, so a test
renders the real stack. `renderApp` turns fake timers on; move them with `vi.advanceTimersByTimeAsync`. A test
goes where no control leads with the `navigation` that `render-app.tsx` exports.

## Current coverage

- [Setup](setup.test.tsx): first-run setup over a stub transport: nothing sent before a choice, Cloud opening sign-in unchecked, a typed address checked after the pause or at once and kept on Continue, each failed step, a check that dies with a defect and the record it leaves, a refused downgrade, cancel and retry, a late reply ignored, the server step reopened after a restart, and About.
- [Launch screen](launch-screen.test.tsx): what is drawn when a start takes the launch screen away, with a server that
  never answers: the kept workspace, welcome, an unfinished sign-in, a failed start, a screen that throws and a link that
  draws nothing. The fade itself is a device check.
- [Change of server](change-server.test.tsx): choosing another server on a phone left signed out on one, over a
  stub transport that tells the two apart: what the phone holds for the old one before and after the choice, Back, a
  failed or cancelled check, a refused sign-in, a restart and the switch.
- [Hand-over](hand-over.test.tsx): each signed-in screen and sign-in opened by its link in each state of the session,
  showing its content or that state's home; "Sign in again" opened by a cold link, through a refused token to the
  workspace; a sign-out that ends on Welcome, also after a restart; a refusal under an open screen; and what Back finds
  after.
- [Sign-in messages](sign-in-messages.test.tsx): what sign-in says while a code is sent and a sign-in is saved again, and of
  a refused email, an empty token field and a token of too narrow a scope.
- [Number pad](number-pad.test.tsx): the first sign-in and the sign-in to another server with the number pad open:
  the page ending above it and scrolling to the line about a refused code or a rejected paste. The test supplies the
  measurements, so the real height of the pad is a device check.
- [Inbox fixture](inbox.test.tsx): a test-only route showing a stub service, a press and a `vi.mock`.
- [Server check](server-check.test.tsx): a test-only route that reads the server over a stub transport: loading, content,
  each failure kind in place of loading, failure beside content, refreshing, the stated wait of a 429, leaving
  while the read runs, and a missing declaration.
- [Workspaces](workspaces.test.tsx): the workspace a start opens over a stub transport: none, one and several, the
  first readable one until the person switches, names told apart by slug, the choice kept across a restart and
  offline, and a lost workspace named once, with an incomplete or failed list establishing nothing.
- [Account](account.test.tsx): who is signed in and how, by code and by token, offline and with a sign-in the phone cannot
  read; a sign-in that ended, and the same screen after signing in again.
- [Connection screen](connection-screen.test.tsx): the screen over a controlled phone, opened from Settings: a check that
  passes, fails, is asked for twice or is left, a refused or unreadable sign-in, no network, plain HTTP when a later
  step fails, a system bar at the side, signing out from its card, when the server was last reached from what the phone holds, and what the lists
  underneath then show.
- [Start](start.test.tsx): the place a start opens on from what the phone holds, with a slow or silent server and offline,
  and the tiles of Team.
- [Places](places.test.tsx): one set of places under everything, over random taps, links and Back; each row of the Back
  table; each link with the place under it, cold and with the app open; no bar without an account or a workspace; the
  counts and the full menu; a change of the bar's style, which leaves every screen as it was; and each connection notice on
  a place and on a detail.
- [Connection notice](connection-bar.test.tsx): the notice on the signed-in screens over a controlled phone: each form with
  its words and action, one try from any screen, the network lost and back without a tap, which reloads both lists,
  the slide that takes only "Connected" away, "Connected" told once, the screens repeating nothing, the notice under a
  screen that fails to render, on the pages of Settings, its way to the Connection screen and back, its absence before the first
  sign-in, and what is announced. Its place, its wrap at large text and what a screen reader
  speaks are device checks.
- [Settings](settings.test.tsx): the page opened from the full menu: what each row says and opens, the connection's word in the
  menu and in its row through a drop, a return and a sign-in that ended, signing out still within reach then, and what leads a
  row where width is short. The renderer lays nothing out, so what fits is a device check.
- [Appearance](appearance.test.tsx): the mode, the themes, the text size, the font and the bar chosen on Settings →
  Appearance: applied at once, the phone followed or ignored, each side's theme kept apart, every theme drawn in both
  modes there and in the catalogue, kept over a restart offline and a sign-out, reset together or alone, and one the phone
  cannot store; the scroll that keeps the size buttons in place; a start whose read of the choice is slow, fails, never
  ends or gives something unknown; and a change of the phone or of the choice under a sign-in being sent. What Android
  draws itself, and where the buttons end up, are device checks.
- [Reference field](reference-field.test.tsx): a test-only route with the message field: the message it gives while text is
  typed after a chip, after a letter of the chip is removed, and after its screen empties it; and the reference a tap on
  a chip opens. The test says what the native input holds and where its caret is, so typing and the caret a tap moves are
  device checks.
- [Reference](reference.test.tsx): an issue, a pull request and an agent named in a text, on the catalogue: each state shown,
  an agent's emoji, image or robot, the one tap told of an item and none of an agent, of a reference with no item or of a
  finger that slides off, the outline under a finger, a title left out where it has no room and back after a turn, and the
  number after a cut repository. The test says how wide each text is, so where an ellipsis falls and how a sentence wraps
  are device checks.
- [Text size](text-size.test.tsx): the height of the box that centres each symbol on the line beside it, at the default size
  and the largest. Nothing is laid out, so how it looks is a device check.
- [Diagnostics](diagnostics.test.tsx): the record of what the app did, opened from Connection: the copied text after
  requests sent with a token, failed ones too, without any private value; the notice after copying on each system; rows
  that stay put until pulled down; the filter; the features; and a failed request's tries. The clipboard is a stand-in
  ([`clipboard.setup.ts`](clipboard.setup.ts)), so the real one and the system's own notice are device checks.
- [Client identity](client-identity.test.tsx): the installed build's version in a request sent through the app's own
  identity.
- [Workspace switching](workspace-switching.test.tsx): the picker opened from the full menu: its select-then-switch, with
  only the shown workspace's agents, offline too, and its "Not loaded yet" mark.
- [Workspace logos](workspace-logos.test.tsx): a logo in the full menu and in its picker row in place of the initial, the
  initial until it is drawn and after each failed load, a restart offline, a changed logo, what its requests carry, a
  screen reader's view of the avatar, and the phone's files after signing out and after losing the workspace. The test
  says when an image was drawn, so only a device shows the drawing.
- [Agent detail](agent-detail.test.tsx): an agent's row as one button, its picture, emoji or placeholder, offline too, and
  what a picture's request carries; the detail opened with no request, its text for a guest and for empty values, an
  agent that leaves the list while open, a screen reader's focus back on the row, lists saved by an earlier build, and the
  phone's stores after signing out. The test says when a transition ended, so only a device shows the focus move.
- [Autopilots](autopilots.test.tsx): the menu's word on whether an autopilot needs you, and the place that lists them, over a
  controlled phone.
- [Autopilot page](autopilot-page.test.tsx): one autopilot opened from its row: how it stands and its one way on, skipped
  runs folded, all its runs by twenty, each part that fails alone, the issue handed to the browser or left as words, and
  offline after a restart. The browser is a stand-in and nothing is laid out, so the real browser and what fits are device
  checks.
- [Recovery](recovery.test.tsx): the agents through a held, late and failed reply, an offline restart the next day, a
  lost saved copy and a new phone, and both lists catching up by themselves after a lost connection, over the controls of [`controlled-phone.tsx`](controlled-phone.tsx).
- [Trying again](retry.test.tsx): the workspace list and the agents, never loaded, tried again twice while the reply is
  held: one request, and the workspace once it is answered. Two taps on one spot of the glass, the clipboard and the
  real number pad are in `test/device/native-input.test.ts`.
- [Screen failure](screen-failure.test.tsx): a test-only screen that throws while rendering: the message, Back, trying
  again, coming back to it, a failure under another open screen, and the record it leaves, without the error's words.
- [Request states](request-states.test.tsx): the shared states given a result directly, for the empty state.
- [Paged lists](paged-lists.test.tsx): two test-only paging styles scrolled to their ends with one failed part,
  items shifted between parts, and a refresh three parts down.
- [Toast](toast.test.tsx): the app's toasts over a test-only route: leaving by itself, by a tap and after being held, one replacing
  another, one that stays beside one that is timed, a pinned button and the keyboard lifting it, a change of screen, the background, and the options the types refuse.
