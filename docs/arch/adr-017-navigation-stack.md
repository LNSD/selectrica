---
name: "adr-017-navigation-stack"
description: "Replace expo-router with one React Navigation native stack declared in code, keeping every path listed in decision 3, in the build it exists in, with its screen and back step. Load when adding a screen, a route, a link or a sheet."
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

1. **One native stack, declared in one module.** Every screen is registered in a single React Navigation native
   stack, declared with the static configuration, which holds each screen with its options and its linking path
   in one place ([React Navigation, static configuration][rn-static]). No navigator is nested inside it. A
   second navigator needs a new record.
2. **A wrong route is a type error.** A navigation call to a route that does not exist, or with the wrong
   parameters, fails `tsc`. How the types are produced is the build's to choose.
3. **Links keep their paths.** A linking configuration for the `multica://` scheme states each path
   explicitly, rather than generating it. The paths today, from the files under `src/app/` at `6bbd4ad`, are
   `/`, which opens home, and the development paths `/dev/server`, `/dev/workspaces` and `/dev/catalogue`. The first two
   are gone since, with their screens. `/connection` opens the connection to the server in use,
   `/connection/diagnostics` the record of what the app did there, and `/connection/diagnostics/<entry>` one entry of it.
   `multica://` with no path opens home. A path that matches no screen opens home. The router's own screen
   for an unmatched route is not kept. Today expo-router answers an unknown path with that screen; this is
   reported in review and has not been observed on a device.
   Multica's own apps use the scheme too, and a link meant for one of them can open this app, with a sign-in token in
   it. Such a link opens home as any unmatched path does. Its path and query are not stored, logged or shown in
   diagnostics, and no link signs anyone in.
   First-run setup has two pages. `/setup` is the welcome page, which home shows in place on a fresh install, and
   `/setup/self-hosted` is the page for a self-hosted server's address. Back goes one page:

   | From | Back goes to |
   |---|---|
   | Welcome | Out of the app on a first run, or the screen that opened it |
   | Self-hosted server | Welcome |
   | Email or token, after Multica Cloud | Welcome |
   | Email or token, after a self-hosted server | The server page, with its passed check still shown |
   | Code | Email, with the address kept |
   | Home, after signing in | Out of the app |
   | Team home | Home |
   | Autopilots | Home |
   | Autopilot | Autopilots |
   | Runs of an autopilot | The autopilot, or Autopilots from a link |
   | Agents | Team home |
   | Runtimes | Team home |
   | Squads | Team home |
   | Skills | Team home |
   | Agent | The screen that opened it, or Team home from a link |
   | Runtime | The screen that opened it, or Team home from a link |
   | Squad | The screen that opened it, or Team home from a link |
   | Skill | The screen that opened it, or Team home from a link |
   | A skill's file | The skill or the file that opened it, or Team home from a link |

   Signed in, `/` is Home itself, the launcher, and there is only ever one. `/workspace/team` opens Team home and
   `/workspace/autopilots` the autopilots, each with Home under it. `/workspace/autopilots/<id>` opens one autopilot and
   `/workspace/autopilots/<id>/runs` its runs, each with the autopilots and Home under it. `/workspace` opens the agents,
   `/workspace/squads` the squads, `/workspace/runtimes` the runtimes and `/workspace/skills` the skills, each with Team
   home and Home under it, as a page of one agent, squad, computer or skill has when a link opens it over nothing. A link
   never adds a second Home or Team home. `/workspace/runtimes/<computer>` opens one computer of them, named by the key
   the app groups its tools under, and `/workspace/squads/<squad>` one squad and `/workspace/skills/<skill>` one skill,
   each named by its ID. `/workspace/skills/<skill>/file/<path>` opens one of a skill's files, whose path is one encoded
   segment.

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
   that matches no screen, and opens home. Today each development route exists in a release build and renders
   nothing there (`src/app/dev/`, at `6bbd4ad`); this decision removes the route itself.
7. **Screens and the navigator live in `src/app/`.** The navigator module sits there beside the screens, and the
   development screens stay in `src/app/dev/`. File names there carry no routing meaning.
8. **React Navigation is a direct dependency.** Its packages are added at the versions `npx expo install` selects
   for the Expo SDK, and upgraded with it.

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
- **A development link opens home in a release build**, where today it opens an empty screen with an app bar.
- **An unknown path opens home**, where today it opens the router's screen for an unmatched route (reported, not
  observed on a device).
- **Web is not a target.** The `web` script, `react-native-web` and the `web` setting in `app.json` are removed
  with the router. The owner decided this on 2026-12-21: no requirement names a browser, and this record's
  promises, `multica://` links and Android back, cannot be checked there.
- **Reason 4 is not built.** No wide layout ships with this change. It is one reason the stack is declared; it is
  not delivered by it.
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
