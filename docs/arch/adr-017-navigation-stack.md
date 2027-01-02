---
name: "adr-017-navigation-stack"
description: "Replace expo-router with one React Navigation native stack declared in code, whose first screen holds the app's places as tabs, keeping every path listed in decision 3, in the build it exists in, with its screen and back step. Load when adding a screen, a route, a link or a sheet."
type: "adr"
status: "proposed"
---

# One Navigation Stack Declared in Code

## Context

[AGENTS.md](../../AGENTS.md#tooling) names expo-router as the tool for routes and asks for a recorded reason
before a standard tool is replaced. The owner decided on 2026-12-21 to replace it with React Navigation, and to
record the reason in this record. It states that decision, its reasons and what the replacement must keep. It
adds no requirement to [prd-007](prd-007-first-release-agents.md); every screen that release builds is reached
through the navigator this record sets.

The app today is already one flat stack: `src/app/_layout.tsx` declares a single `Stack` with the app bar
options of [adr-016](adr-016-design-system.md), and no nested directory has a layout file of its own. The
person using the app sees one app bar, a title in the design system's Headline style, and Android's system back
returning through the screens they opened.

The reasons for the change, as the person using the app meets them:

1. **The shape of navigation is stated, not found.** With file-based routing, a layout file in a nested folder
   "would define another stack inside the first one" ([Expo, layouts][expo-layout]). Adding
   `src/app/dev/_layout.tsx` would put the development screens in a stack of their own, with its own app bar
   and back history, and no check would fail. Declared in code, a navigator exists only where someone writes it
   in the navigator module; adding a file changes nothing the person sees.
2. **One app bar.** Nested navigators each have their own options, and "you may see headers from both parent and
   child" ([React Navigation, nesting][rn-nesting]). That much is documented. It is also reported that a header
   transition needs a single native navigation bar, so that across nested stacks the whole screen slides instead
   of the title changing in place. That report concerns iOS 26. No documentation read states it, and it has not
   been reproduced on Android or in this app. It is recorded as reported, not verified.
3. **Sheets and prompts sit over a screen.** A sheet is shown over the screen that opened it and does not decide
   how that screen is laid out. Expo states that on Android "native stack headers and nested stack navigators are
   not supported inside form sheet screens" ([Expo, modals][expo-modals]). Whether the same holds outside
   expo-router has not been verified, so this record keeps sheets free of nested stacks either way.
4. **A wider layout stays possible.** A list beside its detail, on a tablet or an unfolded phone, needs the
   order of screens to be independent of how they are arranged on a wide screen. No wide layout is in the first
   release. A route table that is code can later place two screens side by side without moving files. That
   expo-router would block such a layout has not been shown.
5. **Screen tests without Jest.** The router's test library expects `jest-expo` ([Expo, testing][expo-testing])
   and calls `jest.mock` and `jest.useFakeTimers` itself. The project's tests run on Vitest, so
   `vitest.config.ts` carries a compatibility layer for it, and must stop the fake clock from faking
   `queueMicrotask`, which Effect's scheduler uses, or the run exhausts its memory. `test/mobile/render-app.tsx`
   imports from `expo-router/build/`, a path the package does not publish as stable. This is the one reason that
   costs the project something today.

### Could expo-router meet reasons 1 to 3

Mostly, yes. The Expo layout page says a layout file "defines how all the pages within that directory are
arranged", and advises: "While it is possible to nest navigators, be sure to only do so when it is truly
needed." ([Expo, layouts][expo-layout]) A single root `Stack` with no nested layout files gives one flat stack
and one app bar, which is what the app has today, and a sheet can be a screen of that stack. Both options keep
the flat shape by a rule; the difference left in reason 1 is that under expo-router adding a file can create a
navigator, and under a declared stack it cannot.

That leaves reasons 4 and 5. Reason 4 is a possible advantage, not shown to be blocked under expo-router.
Reason 5, with that part of reason 1, is what is shown to set the two options apart.

## Decision

1. **One native stack, declared in one module, with the places as its first screen.** Every screen is registered in a
   single React Navigation native stack, declared with the static configuration, which holds each screen with its options
   and its linking path in one place ([React Navigation, static configuration][rn-static]). Its first screen is the one
   navigator nested in it: the places, a tab navigator that has no title bar of its own. No other navigator is nested,
   and another needs a new record.
   - **A place** is a screen with the bar under it: Chats, where the app opens, Team and Autopilots. The bar is the app's
     own component and also holds More, which opens the full menu. New chat is a control of its own beside it, not a
     place. Exactly one item of the bar is current. The opening place is one
     named setting in the module that says which place each screen belongs to.
   - **A list** of agents, squads, skills or runtimes is a screen of the same navigator. It has the bar, New chat and a
     place's header, no Back arrow, and More is the current item. The full menu opens it, over the place the person is on.
   - **The full menu holds only what the bar does not**: the workspace, the four lists and Settings, in both styles. It
     marks none of them as current.
   - **The bar has two styles**, Floating, the default, and Material, chosen on the Appearance page. Both hold the same
     places in the same order and open the same menu. The style is only how the one component draws the navigator's state:
     it is no part of that state, and a change of it builds no screen again and moves the person nowhere.
   - **New chat stands beside a Floating bar while the titles fit**, and above a Material one. Where large text or a narrow
     screen leaves the titles too little room, a Floating bar takes the full width and New chat moves above it.
   - **There is one set of places, at the bottom of the stack**, however a screen was opened. Only the pages of a sign-in
     left unfinished may lie beneath, which the places hand over to again. The rule is kept by the stack's router, after
     every step, and by no screen.
   - **A detail or a sheet is a screen of the root stack**, over the places, so it cannot have the bar.
   - **Without an account or a workspace there is no bar.** The places then hold Welcome, hand over to setup or sign-in,
     or say that there is no workspace.
   - **A tap on a place** switches to it and adds nothing to Back, from a list too. A tap on the current one scrolls it to
     its top. A place or a list stays as it was left while another is current.
   - **Opening a list adds one step to Back**, which leads to the place the person was on. Another list opened from there
     takes the first one's step. The places' router keeps the rule, as the library's own Back would pass that place over.
2. **A wrong route is a type error.** A navigation call to a route that does not exist, or with the wrong
   parameters, fails `tsc`. How the types are produced is the build's to choose.
3. **Links keep their paths.** A linking configuration for the `multica://` scheme states each path
   explicitly, rather than generating it. The paths today, from the files under `src/app/` at `6bbd4ad`, are
   `/`, which opens the places, and the development paths `/dev/server`, `/dev/workspaces` and `/dev/catalogue`. The first two
   are gone since, with their screens. `/connection` opens the connection to the server in use,
   `/connection/diagnostics` the record of what the app did there, and `/connection/diagnostics/<entry>` one entry of it.
   `multica://` with no path opens the places, and so does a path that matches no screen. The router's own screen
   for an unmatched route is not kept. Today expo-router answers an unknown path with that screen; this is
   reported in review and has not been observed on a device.
   Multica's own apps use the scheme too, and a link meant for one of them can open this app, with a sign-in token in
   it. Such a link opens the places as any unmatched path does. Its path and query are not stored, logged or shown in
   diagnostics, and no link signs anyone in.
   First-run setup has two pages. `/setup` is the welcome page, which the places show in place on a fresh install, and
   `/setup/self-hosted` is the page for a self-hosted server's address. The top arrow, Android's Back button and the Back
   gesture do the same thing:

   | From | Back goes to |
   |---|---|
   | Welcome | Out of the app on a first run, or the screen that opened it |
   | Self-hosted server | Welcome |
   | Email or token, after Multica Cloud | Welcome |
   | Email or token, after a self-hosted server | The server page, with its passed check still shown |
   | Code | Email, with the address kept |
   | A sheet: the full menu, New chat, what can be done to a chat, its new title, the filter of Chats, the workspace switcher, the sign-in prompt | Closes it. What is beneath is untouched |
   | A conversation, an agent, a runtime, a squad, a skill, an autopilot, a Settings page | The screen that opened it, as it was left |
   | Search in Chats | Chats, as it was left |
   | A skill's file, the runs of an autopilot | The screen that opened it |
   | The lists of agents, runtimes, squads and skills | The place the person was on, then the opening place |
   | A place other than the opening one | The opening place |
   | The opening place | Out of the app |
   | A detail opened by a cold link | Its own place, then as above |
   | A place opened by a cold link | The opening place, though the person has not visited it |
   | A list opened by a cold link | Team, then the opening place |

   The full menu closes as a screen opens over it, so Back never returns to it. A conversation started from New chat takes
   that sheet's place, so Back from it leads to the screen New chat was opened on.

   Signed in, `/` is the opening place. `/workspace/chats`, `/workspace/team` and `/workspace/autopilots` open a place,
   and `/workspace/chats/archived` opens Chats with its archived chats unfolded.
   `/workspace` opens the list of agents, `/workspace/squads` the squads, `/workspace/runtimes` the runtimes and
   `/workspace/skills` the skills. The
   rest open a screen over its own place: `/workspace/chats/<id>` one conversation, over Chats,
   `/workspace/autopilots/<id>` one autopilot and `/workspace/autopilots/<id>/runs` its runs, over
   Autopilots, and over Team the page of an agent, a squad, a runtime or a skill. `/workspace/runtimes/<computer>` names a computer by the
   key the app groups its tools under. `/workspace/squads/<squad>` and `/workspace/skills/<skill>` name theirs by ID.
   `/workspace/skills/<skill>/file/<path>` opens one of a skill's files, whose path is one encoded segment. The workspace
   switcher and the pages of Settings belong to no place's subject, so they open over the opening place.

   With the app open, a link to a place or a list switches to it and closes what is over the places. Back from the list
   leads to the place the person was on. A link to any other screen opens over what the person sees. No link adds a second
   set of places. While a sign-in page is in front, a link to a place or a list changes nothing, as it would close the
   page and lose what was typed.

   Signing in has two pages. `/sign-in` takes an email or a personal access token, which are two sides of one
   page, and `/sign-in/code` takes the emailed code. Signing in to a server chosen while another is in use has
   the same two pages at `/setup/sign-in` and `/setup/sign-in/code`.

   A start before the first sign-in opens the page the person left, over the pages Back leads to: the server page
   with a self-hosted address kept, the email page with an email kept, or the code page while a code asked for is
   being entered. A cold link to the server page shows it over nothing, and Back leaves the app. A link to the
   code page with no code asked for opens the email page.
4. **Back is unchanged where the screen is.** Android's system back and the app bar's back button take the
   person to the same screen from every screen as they do today. After a cold start from a link, back does what
   it does today for each path that opens the same screen before and after the change: `/` in a release build,
   and the `/dev/*` paths in a development build. That behaviour has not been observed yet: the build records it
   before the change, for `/` on a release build of `main` and for each `/dev/*` path on a development build of
   `main`, naming the build it was observed on, and the replacement matches it. No such claim is made for a path
   whose screen changes under decisions 3 and 6: an unknown path, and a development path in a release build.
5. **Sheets and prompts are screens of the same stack by default.** A sheet is presented by the root stack,
   never as a nested stack, so it has a path and Android back closes it. A sheet that needs several steps shows
   them inside itself. What shows under a sheet opened from a cold link is decided by the change that adds the
   sheet. A prompt that needs no path may be a component over the screen; the change that adds it says why.
6. **Development-only routes stay out of release builds.** A release build registers no development screen: no
   route and no screen, so neither a tap nor a link reaches one. In a release build a development path is a path
   that matches no screen, and opens the places. Today each development route exists in a release build and renders
   nothing there (`src/app/dev/`, at `6bbd4ad`); this decision removes the route itself.
7. **Screens and the navigator live in `src/app/`.** The navigator module sits there beside the screens, and the
   development screens stay in `src/app/dev/`. File names there carry no routing meaning.
8. **React Navigation is a direct dependency.** Its packages are added at the versions `npx expo install` selects
   for the Expo SDK, and upgraded with it.

## How the places work

The drawings show the design as first accepted. The bar holds Chats, Team, Autopilots and More, with New chat beside a
Floating bar and above a Material one. Three things have changed since: the lists have the bar and no Back arrow, the full
menu has no row for a place, and Team has no tiles that lead to the lists. Decision 1 holds where a drawing differs.

![Navigation map, as first accepted. The places carry the bar, a tap moves between them, and Back from any but the opening one leads to the opening one, from which it leaves the app. The lists, and below them the details, have a Back arrow and no bar. Sheets open over any place.](../assets/navigation/map.png)

![Frames F1 to F5. F1: Team with its groups and tiles, the floating bar under it. F2: the full menu as a card over the dimmed place, above the bar, with the workspace, Switch and a row for each view. F3: Chats. F4: the New chat sheet. F5: a conversation with Back and no bar.](../assets/navigation/frames-f1-f5.png)

![Storyboards A and B. A: from Chats to Team, a new chat sent from there, and Back to Team. B: from Chats to Team to Autopilots, then Back to Chats in one step, then out of the app.](../assets/navigation/storyboards-a-b.png)

![Storyboards C and D. C: from Team to the full menu, Settings and Appearance, and Back to Team. D: a conversation left with an unsent message, found again under Chats.](../assets/navigation/storyboards-c-d.png)

### Interaction sequence

1. **The app opens** on the opening place (F3). Conversations are never stored on the phone (adr-014 decision 15), so a start
   says that they load until the server has answered.
2. **A place is tapped** in the bar (storyboard B, frames 1 to 3). It takes the current one's place, as it was left.
3. **Back** from it shows the opening place in one step, whatever was tapped before (B, frame 4). Back again leaves the
   app (B, frame 5).
4. **A row is tapped** on a place or a list. The detail covers the place and its bar (F5 has the shape). Back uncovers
   the screen where the person left it (A, frame 5).
5. **More is tapped** (C, frame 1). The full menu opens over the place and dims it; the bar stays in reach (F2).
6. **A row of the menu is tapped.** A list becomes current, with the bar under it and More marked. Settings and the
   switcher take the menu's place. Back from any of them leads to the place (C, frames 2 to 5). A tap outside, More again or Back closes the menu.
7. **The other style is tapped** on Appearance (C, frames 3 and 4). The check moves at once. Back leads through the same
   screens to the same place, whose bar now has that style (C, frame 5). Over a Material bar the full menu is a sheet that
   covers the bar, so there a drag of its handle closes it in place of More.

### Walkthrough

- **Switching place.** Ada is on Team, scrolled to the offline computers. She taps Autopilots, reads that a run failed,
  and taps Team. Team is where she left it. She taps Team again and it scrolls to its top.
- **Opening and leaving a detail.** She taps an agent on Team. The agent's page has a Back arrow and no bar. Back returns
  to the same row. Had she opened the list of agents first, Back would lead to the list and then to Team.
- **Opening a list.** On Autopilots she taps More, then Agents. The list has the bar, with More marked. One tap on Team
  takes her there, and Back then shows Chats. Had she pressed Back on the list, she would be on Autopilots again.
- **Opening and closing a sheet.** On Autopilots she taps More, then Switch. The switcher takes the menu's place. She
  presses Back and is on Autopilots, with the same workspace.
- **Changing the bar's style.** On Autopilots, with a filter chosen, she opens Settings and then Appearance, and taps
  Material. Back twice returns to Autopilots with its filter, over the Material bar. The choice is there after a restart
  and after a sign-out.
- **A cold link to a detail.** A link to an agent starts the app on that agent. Back shows Team, then Chats, then
  leaves the app. A link to an autopilot has Autopilots under it, then Chats.
- **A cold link to a place.** A link to Autopilots starts the app there, with the bar. Back shows Chats, then leaves the
  app.
- **A link with no account or no workspace.** With no account the link ends on the page a start opens: Welcome, or the
  step of sign-in the person left. Nothing of the workspace and no bar is shown, and Back does not lead to the screen
  the link named. With an account and no workspace the places say so, with a way to check again and to Settings. Once a
  workspace exists the opening place and the bar take that page's place.

## Alternatives

- **Keep expo-router with one flat `Stack` and no nested layouts.** The person sees what they see today: one app
  bar, the same links and back. It keeps routes found by file name and generated typed routes, at no migration
  cost. It keeps the test compatibility layer and the internal import, and a new layout file can still add a
  navigator unnoticed.
- **Keep expo-router and accept nested stacks.** Folders could group screens, at the price of "headers from both
  parent and child" ([React Navigation, nesting][rn-nesting]) and of sheets that cannot hold a nested stack on
  Android. That header transitions across stacks move the whole screen is reported, not verified.
- **React Navigation with the dynamic configuration.** The person sees the same as with the chosen option. The
  screens, their options and their linking paths are declared in separate places. What it costs in keeping
  route types in step has not been verified against its documentation.
- **React Navigation with the static configuration**, chosen. The same screens as today, declared once.

## Consequences

- **What is given up.** Routes found by file name are replaced by the declared stack. Generated typed routes,
  `experiments.typedRoutes` in `app.json`, are replaced by the type check of decision 2. Links that needed no
  code are replaced by the linking configuration. The project leaves the path the Expo documentation presents
  first, so Expo's router guides no longer apply as written.
- **A new direct dependency.** expo-router carries its own copy of React Navigation under its build directory and
  depends on no `@react-navigation` package, so none is installed today. After the change the project adds React
  Navigation and upgrades it itself, where the router's copy came with each Expo SDK.
- **Screen tests can drop the Jest compatibility layer** once nothing imports the router's test library. Whether
  something else still needs it is checked when it is removed.
- **A new build.** The entry point and an Expo config plugin change, so the change reaches a phone through a new
  build, not an over-the-air update. No build has been published yet; landing it before the first one means no
  installed app is affected.
- **A development link opens the places in a release build**, where today it opens an empty screen with an app bar.
- **An unknown path opens the places**, where today it opens the router's screen for an unmatched route (reported, not
  observed on a device).
- **Web is not a target.** The `web` script, `react-native-web` and the `web` setting in `app.json` are removed
  with the router. The owner decided this on 2026-12-21: no requirement names a browser, and this record's
  promises, `multica://` links and Android back, cannot be checked there.
- **Reason 4 is not built.** No wide layout ships with this change. It is one reason the stack is declared; it is
  not delivered by it.
- **The launcher is gone.** What it reached is in the bar or in the full menu, with the same line of state. A
  screen needs no code of its own to have the right screens beneath.
- **A list has no page under it to return to.** A control on a detail that opens a list, such as the one for the runtimes on
  an autopilot's page, closes that detail. Back from the list leads to the place.
- **A second navigator to keep in step.** The tab navigator and the stack share one version of React Navigation's core,
  and the rules of one set of places and of the place under a list rely on a hook of both routers that the library marks as
  unstable. The screen
  tests hold it over random taps, links and Back.
- **What stays true.** The same screens, titles and app bar look. Every path listed in decision 3, in the build
  it exists in, opens the same screen with the same back behaviour.

## References

- [prd-007](prd-007-first-release-agents.md) - Source: The release whose screens this navigator carries
- [adr-016](adr-016-design-system.md) - Related: The app bar options
- [AGENTS.md](../../AGENTS.md#tooling) - Source: The rule that an alternative to a standard tool needs a reason
- [React Navigation, nesting navigators][rn-nesting] - Evidence: Each navigator's own options and headers
- [React Navigation, static configuration][rn-static] - Evidence: One declaration with options and linking paths
- [Expo, layouts][expo-layout] - Evidence: Nested layouts define nested stacks
- [Expo, modals][expo-modals] - Evidence: Form sheet limits on Android
- [Expo, testing][expo-testing] - Evidence: The router's test library expects Jest

[rn-nesting]: https://reactnavigation.org/docs/nesting-navigators
[rn-static]: https://reactnavigation.org/docs/static-configuration
[expo-layout]: https://docs.expo.dev/router/basics/layout/
[expo-modals]: https://docs.expo.dev/router/advanced/modals/
[expo-testing]: https://docs.expo.dev/router/reference/testing/
