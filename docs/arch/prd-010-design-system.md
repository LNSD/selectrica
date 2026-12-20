---
name: "prd-010-design-system"
description: "The shared design system of the first release: the theme roles, touch targets, spacing, text scaling, focus, motion, contrast method, and the controls, display elements and states that every screen of the release is built from, so that each screen can be read and operated by one hand, at any text size, in light or dark, with a screen reader or with reduced motion."
type: "prd"
status: "draft"
---

# The Shared Design System

## Problem

Every screen of the first release is built from one shared design system, as prd-007 FR-080 requires. Those
screens are the welcome screen, sign-in, workspace selection, the agents screen, the settings entry, the about
screen, server change, diagnostics and the upgrade notice. The feature documents behind them each ask for the same
qualities in their own words: touch targets no smaller than the platform minimum, text kept whole at the largest
text size, the phone's light or dark appearance followed, and no state shown by colour or animation alone. Nothing
yet states those qualities once, for every control, with a method a tester can apply and a number that can fail.

The person using these screens is a member of a Multica workspace with a phone, a few spare seconds and one free
hand. Some of them read with the largest text size, listen through the phone's screen reader, turn on reduced
motion or increased contrast, or drive the phone with a hardware keyboard or switch access. Without a shared
definition, each screen would meet these needs differently or not at all, and a control fixed on one screen would
stay broken on the next. The design work for the first release is waiting on this document.

## Goals

- Every control on every screen of the first release is large enough, and far enough from its neighbours, to be
  hit with one thumb on the first try. Where a control sits on its screen is the screen's own document to state;
  this document sets size and spacing only.
- Every text on every screen stays whole and every control stays reachable at the phone's largest text size.
- Every state a control, a display element or a screen can be in is told in words or by shape, and can be told
  apart with colour removed.
- Every text meets one stated contrast method, in light and in dark, so that a palette can be checked before it
  ships.
- A person with reduced motion turned on still sees that work is under way, and sees no motion they did not ask
  for.
- The controls, display elements and states are defined once, so that each screen document names them instead of
  defining them again.

## Non-Goals

- **Assigning palette values to roles, the icon set and the spacing steps.** They come with the design. This
  document records the palette the owner decided (Key Entities), names the typeface (FR-009) and the accent's red
  (FR-005), defines the roles the colours fill, the rules every value must pass and, under FR-052, where each value
  is taken from; the design states which value fills each member and records its source.
- **Screens after the first release.** The control kinds and display elements under Key Entities cover every screen
  of the first release. A later feature that needs another kind adds it to this document when it is specified.
- **Where controls sit on a screen.** Placement within reach of a thumb depends on each screen's layout, and is
  that screen's document to state. No evidence behind this document sets a placement rule.
- **Which tasks can be cancelled.** Whether cancelling a task is safe depends on what the task does, so each
  feature document states it, as prd-005 FR-025 does for the server check. The design system supplies the
  secondary button that carries the cancel.
- **Screen copy.** What each screen says is its feature document's to state. This document sets only the rules
  copy follows where a control carries it, such as a task naming itself.
- **Drawing the screen reader's focus indicator.** The phone draws it, and the app does not change it. The order in
  which the screen reader reads a screen is still the app's, under FR-040.
- **Amending prd-003, adr-004, prd-005 or prd-007.** This document builds on their requirements and extends some of
  them to every control of the design system. It changes no requirement or decision of theirs.

## User Stories

### US-1: Read and operate every screen at my largest text size (P1)

As a member who reads with the phone's largest text size, I want every screen to keep its text whole and its
controls reachable, so that I can check my agents without turning large text off.

**Independent test:** Set the phone to its largest text size, accessibility sizes included, and go through every
control, display element and state in the design system's catalogue.

```gherkin
Scenario: A long status word at the largest text size
  Given the phone is set to its largest accessibility text size
  When the member opens a screen that lists agents with their status words
  Then every status word and the time the data was loaded show in full, with no text cut off
```

```gherkin
Scenario: Two controls no longer fit on one line
  Given two controls that sit side by side at the default text size
  When the member raises the text size until they no longer fit side by side
  Then the controls stack one above the other, and both stay whole and reachable
```

```gherkin
Scenario: A long address in a field at the largest text size
  Given the phone is set to its largest accessibility text size
  When the member types a server address longer than the field's width
  Then the field grows onto as many lines as it needs, and the whole address is visible without scrolling inside the field
```

```gherkin
Scenario: Changing the text size while the app is in the background
  Given a member who has typed into a field
  When the member leaves the app, changes the phone's text size, and returns to the app
  Then the field still holds what they typed, and any check that was under way is either still running or shows its result or failure
```

### US-2: Hit every control with one thumb (P1)

As a member holding the phone in one hand, I want every control to be large enough and far enough from its
neighbours, so that I tap what I meant to tap on the first try.

**Independent test:** Measure the touch target of every control in the catalogue and the gap between every pair of
adjacent targets, on iOS and on Android.

```gherkin
Scenario: A small icon button
  Given a control whose visible icon is smaller than the platform minimum
  When the member taps just outside the icon but inside the control's target
  Then the control responds as if the icon itself were tapped
```

```gherkin
Scenario: Lifting the finger off a control
  Given a member who has pressed a button
  When the member slides their finger off the button and lifts it
  Then the button's action does not run
```

```gherkin
Scenario: Refreshing without the pull gesture
  Given a member on a screen whose content can be refreshed by hand
  When the member taps the screen's refresh control once
  Then the screen refreshes, as it does with the phone's usual refresh action
```

### US-3: Know what every control and screen is doing with a screen reader (P1)

As a member who uses the phone's screen reader, I want every control to say what it is and what state it is in,
and every status message to be announced, so that I can follow the same journey as a sighted member.

**Independent test:** With the screen reader on, move through every control, display element and state in the
catalogue and listen to what is announced.

```gherkin
Scenario: A busy button
  Given the screen reader is on
  When the member activates a button whose action lasts beyond the short delay
  Then the screen reader announces the button's name, that it is busy, and the task it is doing
```

```gherkin
Scenario: A failure arrives while the member is elsewhere on the screen
  Given the screen reader is on and focus is on a list row
  When a refresh fails and its message appears beside the content
  Then the screen reader announces the message, and focus stays on the list row
```

```gherkin
Scenario: A field rejects what was typed
  Given the screen reader is on
  When the member submits a field whose content is rejected
  Then the field's error is announced in words with the field's label, and says how to fix it where that is known
```

```gherkin
Scenario: A confirmation prompt with the screen reader
  Given the screen reader is on
  When the member activates a control that opens a confirmation prompt, and then cancels the prompt
  Then the screen reader reads only the prompt while it is open, and focus returns to the control that opened it
```

```gherkin
Scenario: A quick reload is not announced
  Given the screen reader is on and agents are shown
  When the app reloads the agents by itself and the reply arrives within the short delay
  Then nothing is announced, and focus and the content stay where they were
```

```gherkin
Scenario: A long automatic reload
  Given the screen reader is on and agents are shown with the time they were loaded
  When the app reloads the agents by itself and the reply takes longer than the short delay
  Then the agents and their load time stay as they were, nothing is announced, and no refreshing state is shown until the reply replaces them
```

```gherkin
Scenario: A sign-in prompt that no control opened
  Given the screen reader is on and the server stops accepting the member's credential during a refresh
  When the sign-in prompt opens by itself, and the member dismisses it
  Then focus moves into the prompt while it is open, and returns to the first element of the screen when it closes
```

### US-4: Tell every state apart without relying on colour (P1)

As a member who cannot tell some colours apart, or who reads the phone in bright sun, I want every state shown by
words or shape as well as colour, so that I never misread an agent's status or a failure.

**Independent test:** View every control, display element and content state in the catalogue with the phone's
colour filter set to greyscale.

```gherkin
Scenario: Agent statuses in greyscale
  Given the phone shows colours in greyscale
  When the member reads a list of agents in each status
  Then each agent's status is readable from its word alone
```

```gherkin
Scenario: Check steps in greyscale
  Given the phone shows colours in greyscale
  When the member watches a server check in which one step fails
  Then each step's state, passed, failed, not run or any other, is readable from its word alone
```

```gherkin
Scenario: A disabled button
  Given a button that cannot be used yet
  When the member looks at it
  Then its label is still readable, and it looks unavailable by more than its colour
```

### US-5: Read comfortably in light, in dark and with increased contrast (P1)

As a member who switches the phone between light and dark, or who turns on increased contrast, I want every screen
to follow the phone and stay legible, so that I do not have to change my phone's settings to use the app.

**Independent test:** Check every text, control boundary and state indicator against the contrast method, in
light, in dark, and with increased contrast on. On Android, increased contrast is the colour contrast setting above
its default, on Android 14 or later (FR-006).

```gherkin
Scenario: The phone switches to dark while the app is open
  Given the app is open in light appearance and the member has typed into a field
  When the phone switches to dark appearance
  Then every screen switches to its dark values, and what the member typed is kept
```

```gherkin
Scenario: Text on the accent
  Given a primary button that carries text on the accent colour
  When its contrast is measured in light and in dark
  Then the text meets the contrast the method requires for its size
```

### US-6: See that work is under way with reduced motion on (P2)

As a member who has turned on the phone's reduced-motion setting, I want the app to stop moving things around
without hiding that it is working, so that I can use it without discomfort and still know when to wait.

**Independent test:** Turn on reduced motion on iOS and remove animations on Android, then trigger every
transition and every busy, loading and refreshing state in the catalogue.

```gherkin
Scenario: Moving between screens
  Given reduced motion is on
  When the member moves from one screen to the next
  Then the new screen appears by a cross-fade or at once, with no slide or zoom
```

```gherkin
Scenario: A long check with reduced motion on
  Given reduced motion is on
  When the member starts a check that takes several seconds
  Then text naming the check stays on screen until it ends, whether or not its indicator moves
```

```gherkin
Scenario: Acting during a transition
  Given reduced motion is off
  When the member taps a control on a screen that is still animating into view
  Then the control responds without waiting for the animation to end
```

### US-7: Move through the app with a keyboard or switch access (P3)

As a member who drives the phone with a hardware keyboard or switch access, I want to see which control has focus
and move through controls in reading order, so that I can complete the journey without touching the screen.

**Independent test:** Connect a hardware keyboard, and separately turn on switch access, then move through every
screen of the first release.

```gherkin
Scenario: Moving focus with a keyboard
  Given a hardware keyboard is connected
  When the member moves focus from control to control
  Then each focused control shows a visible focus indicator, and focus follows the order the screen is read in
```

```gherkin
Scenario: A prompt opens and closes
  Given a hardware keyboard is connected
  When a confirmation prompt opens, and the member cancels it
  Then focus moves into the prompt while it is open, and returns to the control that opened it when it closes
```

## Requirements

Each requirement states its basis: a WCAG 2.2 success criterion (normative), WCAG2ICT (a W3C note on applying
WCAG outside the web), Apple or Android platform guidance (advisory), a requirement of a document this one builds
on, an owner decision, or a proposal. A proposal has no authority behind it until the owner settles this document.
"Extended" marks a baseline requirement applied beyond the screens or the controls it names.

**Theme and appearance**

- **FR-001:** THE SYSTEM SHALL take every colour it draws from a member of a theme role, as Key Entities lists the
  roles and their members. Colours the platform draws and the app does not change are exempt: the platform's focus
  indicator (FR-015), the status bar, the keyboard, system dialogs and sheets, and the project's logo artwork.
  *(Basis: proposal, following the role-based colours of Apple's Dark Mode guidance and of Android's dark theme and
  Material 3 guidance.)*
- **FR-002:** THE SYSTEM SHALL give every member of every theme role a light value and a dark value, each taken from
  the palette under Key Entities, from the accent's red of FR-005, or derived from one of them under FR-052.
  *(Basis: Apple Dark Mode guidance; prd-005 NFR-006; owner decision, 2026-12-20, for colours mostly aligned with
  Multica's web and for the palette's values. Which palette value fills which member is the design's to state.
  Proposal: "mostly" is met by palette values and by values derived from them under FR-052.)*
- **FR-052:** THE SYSTEM SHALL take every colour value, the typeface and every icon from a source the design
  records for it, one of these: the HTML and CSS that Multica's public website delivers, for a colour value, the
  name of a typeface or the name of an icon set, recorded with the page's address, the date it was read and the CSS
  rule set the value came from, such as `:root` or `.landing-light`; a source published under an open licence,
  recorded with its name and licence, for the typeface file and the icons only (proposal); the project's own logo,
  for the accent's red; or a value derived from a recorded source value, with the derivation recorded, such as the accent text member, the accent's dark and
  higher-contrast values, accent pressed, or a value adjusted to meet NFR-002 to NFR-004. Where the site declares a
  value both as a hex value and as a `lab()` value, the hex declaration is recorded. Colour values from the website
  are limited to those the palette under Key Entities records, the values the owner decided. The typeface file
  and every icon come from a source published under an open licence, so an icon set the site names is used only
  where it is published under an open licence. No Multica logo, screenshot, copy text, translation string or other
  asset is used. *(Basis: owner decision, 2026-12-20, admitting the HTML and CSS of Multica's public
  website as a source of colours, typeface and icons; adr-006 decision 5 for the assets excluded; proposal for
  limiting open-licence sources to the typeface file and the icons, so that colours come only from the owner's
  palette and red.)*
- **FR-003:** WHILE the phone is set to light or to dark appearance, THE SYSTEM SHALL show every screen with the
  matching values, changing them when the phone's appearance changes. *(Basis: prd-005 NFR-006, extended to every
  screen of the first release.)*
- **FR-004:** THE SYSTEM SHALL offer no appearance setting of its own, and follow the phone's appearance only.
  *(Basis: prd-005 NFR-006, extended to every screen of the first release, which resolves the conflict on an
  in-app appearance setting, under Edge Cases.)*
- **FR-005:** THE SYSTEM SHALL use the selectrica red of the project's own logo, `#f43c29`, as the light value of the accent
  member, and, in light appearance, use that member only for fills, icons, control boundaries, state indicators
  and large text, never for normal-size text. *(Basis: owner decision, 2026-12-20, for the red and its value;
  proposal for the rule. The red
  measures below 4.5:1 against white under NFR-002's method, so it cannot carry normal-size text there; 3:1 is
  enough for large text, icons and boundaries. The dark and higher-contrast values come with the design under
  FR-002. NFR-002, NFR-003 and NFR-004 take precedence over this requirement: the on-accent text member is chosen
  to pass NFR-002, and FR-043 covers a boundary or indicator that fails NFR-004.)*
- **FR-053:** WHERE normal-size text is drawn in the accent's colour, THE SYSTEM SHALL draw it in the accent text
  member: in light appearance, a darker member of the accent's hue that meets NFR-002 against every light surface
  member it is shown on; in dark appearance, the shade of the accent's hue that meets NFR-002 against every dark
  surface member it is shown on. *(Basis: proposal, so that FR-005's rule does not take accent-coloured text away; WCAG 2.2
  SC 1.4.3.)*
- **FR-006:** WHERE the phone's increased-contrast setting is on, THE SYSTEM SHALL show every member of every theme
  role with a higher-contrast value, in light and in dark. On iOS the setting is Increase Contrast. On Android it is
  the phone's colour contrast setting, set above its default, on Android 14 or later; below Android 14, FR-006 does
  not apply on Android. Android's high-contrast text and outline text are drawn by the system and stay with it;
  FR-006 does not cover them. *(Basis: proposal. Apple requires a higher-contrast scheme only
  when the default fails the platform minimum; this requirement asks for one in every case.)*
- **FR-043:** IF the accent fails NFR-004 against a surface member it is shown on, THEN THE SYSTEM SHALL give
  every control boundary or state indicator drawn in the accent on that surface an outline in a divider member
  that meets NFR-004, leaving the accent value unchanged. *(Basis: proposal, keeping the owner's red while meeting
  WCAG 2.2 SC 1.4.11.)*
- **FR-054:** THE SYSTEM SHALL tell every failed or error member of the status role, the agent's failed, the
  step's failed and the message error, apart from the accent by more than colour, through its word and a shape or
  symbol the accent does not use, and the design SHALL record the contrast ratio between each of them and the
  accent. *(Basis: proposal. A red accent and a red failure can be
  close enough in colour to be taken for each other, so a control in the accent must never read as a failure;
  NFR-006 and WCAG 2.2 SC 1.4.1.)*

FR-039 was withdrawn while drafting: its condition could never hold, because every opaque colour reaches at least
4.5:1 against white or against black. Its number is not reused.

**Contrast method**

NFR-001 was withdrawn while drafting, because it stated a definition rather than a behaviour; the contrast ratio is
defined under Key Entities, and its number is not reused.

- **NFR-002:** THE SYSTEM SHALL show every text at a contrast ratio, as Key Entities defines it, of at least 4.5:1
  against what is behind it, and large text at least 3:1, where large text is at least 24 pt on iOS or 24 dp on
  Android, or at least 19 pt or 19 dp in bold, at the phone's default text size. *(Basis: WCAG 2.2 SC 1.4.3, with
  its 18 pt and 14 pt bold read in device-independent units under WCAG2ICT's "Applying CSS pixel". Understanding
  1.4.3 gives them as approximately 24 px and 18.5 px; 18.67 is 14 × 1.333, from its 1 pt = 1.333 px. The bold threshold is rounded up to 19 so that the reading is never looser than
  WCAG's. Proposal taking WCAG's thresholds over the platforms', under Edge Cases.)*
- **NFR-003:** THE SYSTEM SHALL meet NFR-002 for every pair of a text role member and a surface role member it is
  shown on, for text on the accent and for text on a status colour, in light, in dark and, where FR-006 applies,
  with increased contrast. *(Basis: proposal; Apple asks for light and dark to be checked separately, and for testing with
  increased contrast and reduced transparency.)*
- **NFR-004:** THE SYSTEM SHALL show every boundary that identifies an interactive control, every state indicator and every icon
  that carries meaning at a contrast of at least 3:1 against the colours next to it. *(Basis: WCAG 2.2 SC 1.4.11.)*
- **NFR-005:** THE SYSTEM SHALL show the label of a disabled control at a contrast that meets NFR-002. *(Basis:
  proposal. WCAG 2.2 exempts inactive components; this requirement keeps their labels readable.)*
- **NFR-006:** THE SYSTEM SHALL convey every state of every control, display element and content area by words or
  by shape as well as by colour, and never by colour or animation alone. *(Basis: WCAG 2.2 SC 1.4.1; Apple and
  Android accessibility guidance; prd-003 NFR-004, extended to every state of the design system.)*

**Touch targets and spacing**

- **NFR-007:** THE SYSTEM SHALL give every interactive control a touch target of at least 44 × 44 pt on iOS and
  48 × 48 dp on Android, whatever the size of its visible part. Display elements have no touch target. *(Basis:
  Apple's 44 pt hit region, Android's 48 dp target and WCAG 2.2 SC 2.5.5; proposal resolving the conflict on
  minimum target size, under Edge Cases. Meets prd-005 NFR-004, prd-007 NFR-002 and prd-003 NFR-005.)*
- **NFR-008:** THE SYSTEM SHALL leave at least 8 pt on iOS and 8 dp on Android between the touch targets of any two
  adjacent interactive controls, except between rows of one list whose targets each meet NFR-007 and do not
  overlap. *(Basis: Android touch target guidance; proposal applying it to iOS, and proposal for the list-row
  exception, both under Edge Cases.)*
- **FR-007:** THE SYSTEM SHALL take every space between and around elements from one scale of steps, each a
  multiple of one base unit; the design states the base unit and the steps. *(Basis: proposal, leaving the base unit and
  the steps to the design.)*
- **FR-008:** THE SYSTEM SHALL keep every interactive control and every display element inside the phone's safe
  areas. *(Basis: Apple
  layout guidance, guides and safe areas; proposal applying it to Android.)*

**Text and text scaling**

- **FR-009:** THE SYSTEM SHALL set every text it sets itself in one of a fixed set of named text styles, each with
  a size at the default text size and a weight, in Inter, with its font file taken from Inter's own project under the SIL Open
  Font License 1.1, as FR-052 requires. Exempt are the logo artwork and the text the platform draws: the focus
  indicator, the status bar, the keyboard, system dialogs and sheets, the paste menu and the one-time-code
  suggestion bar. *(Basis: owner decision, 2026-12-20, for Inter, the same typeface as Multica's public website
  names; proposal for the styles. The sizes and weights
  come with the design. No monospace or serif typeface is named: the website's home page uses neither. Inter is
  the public website's typeface; the signed-in web app was not read.)*
- **FR-055:** WHEN a text contains characters Inter does not cover, such as a workspace or agent name in another
  script, THE SYSTEM SHALL show those characters in the phone's system font, and never as missing-character boxes.
  *(Basis: proposal; the public website likewise falls back to system fonts for CJK text.)*
- **FR-056:** THE SYSTEM SHALL never redraw characters already shown in a different typeface while those characters
  do not change. A change of content, such as a renamed agent whose new name falls back under FR-055, is not a
  change of typeface. *(Basis: proposal, following the goal in AGENTS.md that the app shows what it has at once.)*
- **FR-010:** THE SYSTEM SHALL scale every text style, except a logotype, with the phone's text-size setting, up
  to the largest size the phone offers. *(Basis: WCAG 2.2 SC 1.4.4 with WCAG2ICT; Apple Dynamic Type guidance;
  Android's non-linear font scaling to 200%; proposal for "no text fixed".)*
- **NFR-009:** THE SYSTEM SHALL show no text style smaller than 11 pt on iOS and 11 sp on Android at the default
  text size. *(Basis: Apple accessibility guidance, minimum text size, for iOS. For Android, proposal: the evidence
  found no Android minimum text size, so 11 sp is selectrica's own floor, not a platform rule, by analogy with
  Apple's 11 pt and with the smallest style of Material 3's default type scale, 11 sp.)*
- **NFR-010:** WHILE the phone is at its largest text size, accessibility sizes included, THE SYSTEM SHALL keep
  every text of every interactive control, display element, prompt and state of the design system whole, with no
  truncation, except as FR-045 allows inside a field, and every interactive control reachable. A string with no break opportunity, such as an address or a token, may break at any character
  and still counts as whole. *(Basis: prd-005 NFR-005 and prd-007 NFR-005, extended to every control and state;
  Apple Dynamic Type guidance; proposal for breaking unbreakable strings.)*
- **FR-041:** WHILE the content of a text field does not fit on one line, THE SYSTEM SHALL grow the field onto as
  many lines as the content needs, so that all of it is visible without scrolling inside the field, except as
  FR-045 states. *(Basis:
  proposal. Scrolling inside a single-line field hides part of what was typed, which NFR-010 forbids; growing the
  field keeps the whole address or token in view for checking.)*
- **FR-045:** WHILE the keyboard is open on a small phone, THE SYSTEM SHALL cap a growing field's height so that
  the field, its label, the screen's primary action and any message about the entry stay visible, and let the rest of the content
  scroll inside the field. *(Basis: prd-005 NFR-008, which takes precedence over FR-041, extended to every screen
  with a text field, where prd-005's "Continue" is read as the screen's primary action; proposal for the cap. This document amends no baseline requirement, so the baseline wins
  where the two meet.)*
- **FR-011:** WHEN text grows until elements set side by side no longer fit, THE SYSTEM SHALL stack them one above
  the other. *(Basis: Apple Dynamic Type guidance; proposal applying it to Android.)*
- **FR-012:** THE SYSTEM SHALL scale every icon that carries meaning with the phone's text-size setting: an icon
  beside text in step with that text, and an icon-only control in step with the body text style. *(Basis: Apple
  Dynamic Type guidance for icons beside text; proposal for icon-only controls and for applying both to
  Android.)*
- **NFR-011:** THE SYSTEM SHALL show every screen at a width of 320 pt on iOS and 320 dp on Android with no
  scrolling in two directions. *(Basis: WCAG 2.2 SC 1.4.10 with WCAG2ICT.)*
- **NFR-014:** THE SYSTEM SHALL meet every requirement of this document with the phone held in portrait. *(Basis:
  prd-005 NFR-007, extended to every screen of the first release.)*
- **NFR-015:** THE SYSTEM SHALL not lock any screen to one orientation, and SHALL let the person complete the
  journey of prd-007 FR-001 with the phone held in landscape. *(Basis: owner decision, 2026-12-20; WCAG 2.2 SC 1.3.4, under
  which portrait is not essential to any screen of the first release.)*
- **FR-013:** WHEN the person changes the text size or the appearance while the app is in the foreground, THE
  SYSTEM SHALL keep what they typed and keep any check in progress running. *(Basis: prd-005 NFR-009, extended to
  every screen of the first release.)*
- **FR-044:** WHEN the person returns to the app after changing the text size or the appearance while it was in the
  background, and the phone did not end the app, THE SYSTEM SHALL show what they typed, and show any check that was in progress either still running
  or ended in a result or a failure, with the input kept. *(Basis: proposal; prd-003 NFR-001 for a result or a
  failure the user sees, and NFR-002 for saying whether input was kept. The phone may suspend an app in the
  background, so a running check cannot be promised.)*
- **FR-049:** IF the phone ended the app while it was in the background, THEN THE SYSTEM SHALL, when the app is
  opened again, show the text prd-007 FR-053 keeps on its screen, show no check as running, and let the person
  start the check again. *(Basis: prd-007 FR-052 and FR-053, checked by prd-007 SC-013 and SC-014, for the text
  kept; adr-004 decision 13, which records that what the user entered on the screen is lost when the system ends
  the app while the user signs in elsewhere, until the feature for the data kept on the phone lands; proposal for the check.)*

**Focus**

FR-014 to FR-017 govern the focus a hardware keyboard or switch access moves; operation with either is in scope for
the first release. FR-018 and FR-040 also govern the screen reader, which moves through the app too, and FR-051
covers the phone's own shortcuts while a hardware keyboard is connected.

- **FR-014:** WHERE a hardware keyboard or switch access drives the app, THE SYSTEM SHALL show a visible focus
  indicator on the focused control. *(Basis: WCAG 2.2 SC 2.4.7, which WCAG2ICT applies to software as written;
  Apple's support for Full Keyboard Access and Switch Control; owner decision that operation with a hardware
  keyboard and with switch access is in scope for the first release.)*
- **FR-015:** WHERE the design system draws its own focus indicator instead of the platform's, THE SYSTEM SHALL
  draw it in the focus role, with an area at least that of a 2 pt or 2 dp perimeter of the control and a contrast
  of at least 3:1 between its focused and unfocused pixels. *(Basis: WCAG 2.2 SC 2.4.13, which exempts an
  indicator the platform draws and the app leaves unchanged; proposal to prefer the platform's indicator, under
  Key Entities.)*
- **FR-016:** WHERE a hardware keyboard or switch access drives the app, THE SYSTEM SHALL never let its own content
  hide the focused control entirely. *(Basis: WCAG 2.2 SC 2.4.11.)*
- **FR-017:** WHERE a hardware keyboard or switch access drives the app, THE SYSTEM SHALL move focus through the
  controls of a screen in the order that preserves its meaning. *(Basis: WCAG 2.2 SC 2.4.3.)*
- **FR-040:** THE SYSTEM SHALL have the screen reader move through the controls and display elements of a screen in
  the order that preserves its meaning. *(Basis: WCAG 2.2 SC 2.4.3, for the sequential navigation the screen
  reader performs.)*
- **FR-051:** WHERE a hardware keyboard is connected, THE SYSTEM SHALL leave the phone's system keyboard shortcuts
  working as the phone defines them. *(Basis: Apple accessibility guidance on Full Keyboard Access; proposal
  applying it to Android.)*
- **FR-018:** THE SYSTEM SHALL give every prompt of the design system the focus behaviour adr-004 decision 13 sets
  for the sign-in prompt, with focus returning, when the prompt closes, to the control that opened it, or, where
  no control opened it or that control is gone, to the first element of the screen then shown. Only a control whose
  own action is to open the prompt counts as having opened it: a refresh that leads to the sign-in prompt does
  not. *(Basis: adr-004
  decision 13, "Constraint on the sign-in feature", extended to every prompt; proposal for both return targets,
  which narrow adr-004's "returns to the screen".)*

**Motion**

- **FR-019:** WHILE the phone's reduced-motion setting is on, or its animations are removed, THE SYSTEM SHALL
  replace every motion that is not essential with a cross-fade or an instant change. *(Basis: Apple Reduce Motion
  guidance; Android's animator duration scale; WCAG 2.2 SC 2.3.3; proposal for the replacement.)*
- **FR-020:** WHILE a task, as Key Entities defines it, is under way, THE SYSTEM SHALL show text naming the task in
  the user's terms, whether or not its indicator moves. *(Basis: Apple progress indicator guidance; prd-003
  NFR-003's short delay, extended from screen-reader announcements to visible text; proposal resolving the conflict between a moving indicator and reduced motion,
  under Edge Cases.)*
- **NFR-012:** THE SYSTEM SHALL show no content that flashes more than three times in any one second. *(Basis:
  WCAG 2.2 SC 2.3.1; proposal dropping its alternative of staying below the flash thresholds, which a tester cannot
  check by eye.)*
- **NFR-013:** THE SYSTEM SHALL let the person pause, stop or hide any motion that starts by itself and lasts more
  than 5 seconds, except an indicator that shows a task under way and stops when the task ends. *(Basis: WCAG 2.2
  SC 2.2.2; proposal reading such an indicator as essential under that criterion.)*
- **FR-021:** THE SYSTEM SHALL let the person act without waiting for an animation to finish. *(Basis: Apple motion
  guidance; proposal applying it to Android.)*

**Controls, display elements and their states**

- **FR-022:** THE SYSTEM SHALL build every interactive control, display element and prompt of every screen of the
  first release from the one the design system provides for its kind, as Key Entities lists the kinds. *(Basis: prd-007 FR-080;
  proposal for one provided control per kind.)*
- **FR-023:** THE SYSTEM SHALL give every interactive control each state the state matrix under Key Entities marks
  for its kind. *(Basis: proposal; Apple button guidance for the pressed state.)*
- **FR-024:** THE SYSTEM SHALL define, for every area that shows content loaded from the server, these states:
  loading, refreshing with content, failed with content, failed without content, empty, and dated. *(Basis:
  proposal, gathering the states prd-003 and prd-007 require of a screen; prd-003 FR-079 for refreshing with
  content.)*
- **FR-050:** THE SYSTEM SHALL define, for every list loaded from the server in parts, these states at the end of
  the list, each shown by the list end display element: more loading, more failed with an offer to try again, and
  end reached. While more may be loaded, reaching the end of the list starts loading the next part, as FR-034
  states. After a failure, only the "try again" button starts the load, and once the end is reached, nothing more
  is loaded. *(Basis: prd-003
  FR-038, FR-039 and FR-040, which prd-007 FR-002 keeps for this release, FR-039 for loading again only on a tap
  and FR-040 for asking for no more; proposal for one display element that
  shows all three, and for what starts the loading, which prd-003 does not state.)*
- **FR-025:** THE SYSTEM SHALL give every interactive control a name, a role and a state the phone's screen reader
  announces, with any visible label contained in the name, and have the screen reader read every display element's
  text and any state it shows. *(Basis: WCAG 2.2 SC 4.1.2 and SC 2.5.3; Android accessibility
  guidance.)*
- **FR-026:** WHEN a status message, as Key Entities defines it, appears, THE SYSTEM SHALL have the screen reader
  announce it without moving focus. *(Basis: WCAG 2.2 SC 4.1.3, and the user need WCAG2ICT records for native
  software; prd-003 NFR-003, whose short delay the definition keeps; proposal for making it binding on every status
  message.)*
- **FR-027:** THE SYSTEM SHALL show a visible label with every text field, whether the field is empty or filled.
  *(Basis: WCAG 2.2 SC 3.3.2; proposal for a label that stays visible.)*
- **FR-028:** IF the content of a field is rejected, THEN THE SYSTEM SHALL say in words, beside the field, what is
  wrong, and how to fix it where that is known. *(Basis: WCAG 2.2 SC 3.3.1 and SC 3.3.3; proposal for placing the
  message beside the field.)*
- **FR-029:** IF a step of a process fails, THEN THE SYSTEM SHALL keep what the person entered earlier in that
  process, except the sign-in code and a pasted token, which the sign-in feature decides on. *(Basis: WCAG 2.2 SC 3.3.7; prd-003 NFR-002, which has the failure say whether input was kept; adr-004
  decision 13, which keeps the screen's input while the person signs in; proposal for naming the two exempt
  fields as the security exception.)*
- **FR-047:** WHILE a reload the app started by itself runs with content on screen, THE SYSTEM SHALL keep the
  content and the time it was loaded unchanged, and show no refreshing state and announce nothing, however long the
  reload lasts, until its reply replaces the content or its failure is shown. *(Basis: prd-007 FR-023, which keeps
  what is on screen until the reply replaces it; prd-003 NFR-003, which announces only a refresh the person
  started and a loading state, which prd-003 FR-004 limits to a screen with nothing to show yet; prd-003 NFR-001, which ends the reload within the time limit; proposal for showing no state. The
  unchanged load time already says, in words, how old the content is.)*
- **FR-046:** WHERE a confirmation prompt is shown as a system dialog, THE SYSTEM SHALL still meet FR-018, FR-025
  and FR-032 for it, and the rest of this document's requirements for it are the platform's. The sign-in prompt is
  never a system dialog. *(Basis: proposal. A system dialog takes its colours, sizes and text scaling from the
  phone, which FR-001 exempts. The sign-in prompt holds a field, and a system dialog would hand FR-027, FR-028,
  FR-036 and FR-041 to the platform, so only the confirmation prompt, which holds none, may be one.)*
- **FR-048:** THE SYSTEM SHALL give every image that carries meaning, the logo included, a name the screen reader
  announces, and hide every image that only decorates from the screen reader. *(Basis: WCAG 2.2 SC 1.1.1;
  proposal for reading the logo as the app's name.)*
- **FR-030:** WHEN a control's action does not finish at once, THE SYSTEM SHALL show the control's busy state, with
  an indicator inside the control. *(Basis: Apple button guidance; proposal applying it to Android.)*
- **FR-031:** WHERE the progress of a task is known, THE SYSTEM SHALL show it with an indicator of how much is
  done. *(Basis: Apple progress indicator guidance; proposal applying it to Android.)*
- **FR-032:** THE SYSTEM SHALL keep every message on screen until the person dismisses it or what it reports is
  resolved, never removing it on a timer. *(Basis: proposal; Apple accessibility guidance against views that
  dismiss themselves; WCAG 2.2 SC 2.2.1.)*
- **FR-033:** THE SYSTEM SHALL run a tap's action only when the finger lifts inside the interactive control. *(Basis: WCAG 2.2
  SC 2.5.2, which this meets one way of several; proposal for the single way.)*
- **FR-034:** THE SYSTEM SHALL offer, for every action that a gesture other than a single tap can start, an
  interactive control that starts it with a single tap. Scrolling a list is not such a gesture: reaching the end of
  a list by any means the platform offers, its scroll gesture, the screen reader or a keyboard, starts loading the
  next part while more may be loaded (FR-050), so the list end in its "more loading" state needs no control of its
  own. After a failure, the list end's "try again" button is the single-tap control. *(Basis: WCAG 2.2
  SC 2.5.1 and SC 2.5.7; Apple and Android guidance to offer an on-screen alternative; proposal for the single tap
  and for the reading of scrolling.)*
- **FR-035:** WHERE a screen can be refreshed by hand, THE SYSTEM SHALL show a refresh control that refreshes it
  with one tap, beside the phone platform's usual refresh action that prd-003 FR-078 requires. *(Basis: prd-003
  FR-078, which prd-007 FR-002 keeps for this release, for the platform's action; prd-007 US-2 and SC-009 for a
  refresh by hand; WCAG 2.2 SC 2.5.7 and FR-034 where the platform's action is a drag; proposal for showing the
  control in every case.)*
- **FR-036:** THE SYSTEM SHALL mark the sign-in code field to the phone as a one-time-code field, on iOS and on
  Android, and SHALL always let the person paste into it. WHERE the phone offers a one-time-code suggestion and the
  person accepts it, THE SYSTEM SHALL fill the field with the whole code. *(Basis: proposal, as one way of meeting WCAG 2.2 SC 3.3.8. The evidence does
  not show that either platform offers a code that arrives by email, so no suggestion is required; both platforms
  let a field be marked as one for one-time codes.)*
- **FR-037:** THE SYSTEM SHALL show an agent's status with its word and in its member of the status role, as Key
  Entities lists the agent status members. *(Basis: prd-007 FR-030 and prd-003 FR-034 for the words; NFR-006;
  proposal for the members.)*
- **FR-042:** THE SYSTEM SHALL show each state of a check step with its word and in its member of the status role,
  as Key Entities lists the step members. *(Basis: prd-005 FR-024 for the states; NFR-006; proposal for members of
  their own, so that a failed step and a failed agent do not share a meaning.)*
- **FR-038:** THE SYSTEM SHALL take every icon from one icon set published under an open licence, which the design
  names and records with its licence under FR-052. Multica's own icon set is not used: it is covered, if at all,
  by the Multica License, which adds use and branding conditions beyond the Apache License 2.0 and so is not an open
  licence, or by a licence the evidence did not read, which is not shown to be one. *(Basis: owner decision for the open licence; owner decision, 2026-12-20, for the same
  icons only if they are open licence, and so for an open-licence set; the owner named no set, so the design names
  it; the Multica License, `LICENSE` blob
  `23b26093cdd4`, read on 2026-12-20, for its conditions.)*

## Edge Cases

- **Large-text threshold: the platforms and WCAG disagree.** Apple and Android call text large from 18 pt or
  18 sp, and Apple also gives bold text at any size the lower 3:1 minimum, while Android does so from 14 sp. WCAG's
  18 pt and 14 pt bold, read in device-independent units, are 24 and 18.67. Text between those sizes passes at 3:1
  on the platforms but needs 4.5:1 under WCAG. *Resolution (proposal, NFR-002):* the WCAG thresholds apply on both
  platforms, with the bold one rounded up to 19. Any text that meets them also meets both platforms' minimums.
- **Minimum target size: three numbers.** WCAG 2.2 asks for 24 × 24 at level AA and 44 × 44 at level AAA. Apple's
  default is 44 × 44 pt, with 28 × 28 pt as an absolute minimum, which fails WCAG's level AAA. Android asks for
  48 × 48 dp. *Resolution (proposal, NFR-007):* 44 × 44 pt on iOS and 48 × 48 dp on Android, which meets WCAG's
  level AAA on both and each platform's own recommendation.
- **Spacing on iOS: Android's gap and Apple's padding.** Android asks for at least 8 dp between touch targets.
  The evidence found no Apple minimum gap; Apple suggests about 12 pt of padding around a bezelled element and
  about 24 pt around one without a bezel, which is more than 8 pt. *Resolution (proposal, NFR-008):* 8 pt is the
  minimum gap on iOS too, because Apple's figures are approximate padding suggestions that a tester cannot fail,
  while a minimum can. As guidance for the design, not a requirement, the spacing scale of FR-007 can offer steps
  close to Apple's padding for use on iOS where the layout allows.
- **Rows of one list.** Full-width rows that touch, such as a list of workspaces, would fail an 8-point gap between
  every pair of targets. *Resolution (proposal, NFR-008):* rows of one list may touch when each row's target meets
  NFR-007 and no two overlap. Each row already exceeds the minimum, and a gap between rows would lengthen the list
  without making a row easier to hit.
- **An in-app appearance setting.** Apple advises against offering one. Android permits one without recommending
  it, and recommends light, dark and the system default, with the system default first, if one is offered.
  prd-005 NFR-006 asks only that the app follow the phone. *Resolution (prd-005 NFR-006, extended to every screen
  of the first release, FR-004):* the app follows the phone and offers no setting of its own, which both platforms
  allow.
- **A moving indicator against reduced motion.** Apple asks that a progress indicator keep moving, because a still
  one reads as stalled, and also asks that reduced motion cut repetitive animation. *Resolution (proposal, FR-019
  and FR-020):* a task under way always shows text naming it, and under reduced motion its indicator may stop. The
  text, not the motion, shows that work continues.
- **An automatic reload.** prd-003 NFR-003 announces a loading state or a refresh the person started only once it
  lasts beyond the short delay the design sets, and prd-007 FR-023 and FR-026 reload a screen by themselves while
  keeping what is on it. *Resolution (proposal, FR-047):* an automatic reload with content on screen shows no
  refreshing state and is not announced, however long it lasts; the unchanged load time says how old the content
  is, and a failure is shown and announced when it appears.
- **A growing field and the keyboard.** At the largest text size, a long address can grow a field to many lines,
  while prd-005 NFR-008 keeps the field, its label, Continue and any message visible with the keyboard open on a
  small phone. *Resolution (proposal, FR-045):* the baseline wins; while the keyboard is open the field's height is
  capped and its content scrolls inside it, and it shows whole again once the keyboard closes.
- **The accent and its text.** Two cases differ. Text on a red fill: under the contrast ratio's definition, every
  opaque colour reaches at least 4.5:1 against white or against black, so some text colour always passes on the
  selectrica red; the passing colour may be black, or the one the design prefers may fail, so the on-accent text
  member is whichever colour passes. Text in red: the selectrica red measures below 4.5:1 against white.
  *Resolution (proposal, FR-005 and FR-053):* in light appearance the red is used for fills, icons, boundaries and
  large text only, and normal-size accent-coloured text takes the darker accent text member. The red itself is not
  changed.
- **The accent beside a failure.** A red accent and the red a failure usually takes can be hard to tell apart by
  colour. *Resolution (proposal, FR-054):* every failed or error member differs from the accent by its word and a
  shape or symbol, and its contrast ratio to the accent is recorded. *Guidance:* the design chooses the hue of each
  failed or error member with the accent beside it.
- **The accent as a boundary.** The red may fall below 3:1 against a surface, as a control boundary or a state
  indicator must not (NFR-004). NFR-004 also takes precedence over FR-005: FR-043 adds an outline that meets 3:1,
  and the red is not changed.
- **The word "loading".** Apple advises against vague words such as "loading" in a progress indicator's text. This
  document uses "loading" only as the name of a state; the text a person sees names the task, as FR-020 requires.
- **Text spacing.** WCAG 2.2 SC 1.4.12 asks that content survive larger line, paragraph, letter and word spacing.
  WCAG2ICT limits it to software whose markup lets the person change text spacing, so it is likely not applicable
  to a native app with no such mechanism. This document states no requirement for it.
- **A disabled control.** WCAG 2.2 exempts an inactive control from the contrast minimums. A person still needs
  to read what the control would do, so NFR-005 keeps its label readable, and NFR-006 shows it unavailable by more
  than colour.
- **Text sizes beyond 200%.** At Apple's largest accessibility size, body text is 53 pt against 17 pt at the
  default size, about 312%. NFR-010 applies at that size, not only at WCAG's 200%.
- **Landscape.** prd-005 NFR-007 asks that the welcome screen work in portrait, and says nothing about landscape.
  WCAG 2.2 SC 1.3.4 forbids locking the app to one orientation unless that is essential, and no screen of the
  first release needs one orientation. *Resolution (owner decision, NFR-014 and NFR-015):* no screen is locked;
  every requirement is checked in portrait, and the journey of prd-007 FR-001 is also checked in landscape.

## Key Entities

- **Contrast ratio:** The WCAG 2.2 contrast ratio between two colours as shown, computed from their relative
  luminance in sRGB. It is the method every contrast requirement of this document applies. *(Basis: WCAG 2.2,
  definitions of contrast ratio and relative luminance.)*
- **Theme role:** A named purpose a colour serves, filled with a light, a dark and, under FR-006, a
  higher-contrast value. The roles and their members are proposals:
  - **Surface:** background, raised surface, field fill, scrim.
  - **Text:** primary, secondary, disabled, on-accent, on-status.
  - **Divider:** separator, control outline. A separator that only decorates has no contrast minimum; an outline
    that identifies a control meets NFR-004.
  - **Accent:** accent, accent pressed, accent text, focus. The accent is the selectrica red (FR-005); accent text
    is its darker member for normal-size text (FR-053). The platform's own focus indicator is preferred, and the
    focus member is used only where the design system draws its own (FR-015).
  - **Status, agent members:** working, idle, failed, offline, blocked, and unknown. Unknown is the neutral label
    of prd-003 FR-034 for a value the app does not know. A value the app knows that is none of these, which
    prd-007 FR-030 shows in words as its own state, uses the unknown member with its own word until this document
    gives it a member.
  - **Status, step members:** waiting, running, passed, failed, not run, and not encrypted, the states of prd-005
    FR-024.
  - **Status, message members:** message error, and message warning, the warning used for a dated copy.
- **Palette:** The colour values the owner decided on 2026-12-20, read on that date from the two stylesheets that
  Multica's home page, `https://multica.ai/`, links:
  `https://multica.ai/_next/static/immutable/chunks/1ij0i-kko448m.css` and
  `https://multica.ai/_next/static/immutable/chunks/3-dd4sf3mjqpv.css`. Their names change with each deployment.
  The palette fixes the values read on 2026-12-20, whatever later deployments serve. Each value is the hex declaration, as FR-052 requires. Light
  values are from the rule set `:root`, with the home page's `.landing-light` values where they differ; dark values
  are from `.dark`, as declared and not seen on screen. The names are the website's own; its `--accent` is a
  neutral, and selectrica's accent is the red of FR-005. Which value fills which theme-role member is the design's
  to state (FR-002). Among the pairs the evidence measured, three fail this document's rules in light where they
  carry text or identify a control: `--warning` and `--ring` against `--surface`, and `--input` as a control
  outline. Other pairings can fail too, such as `--success` on `--page-canvas`. Once the design assigns values to
  roles, every pair is measured under NFR-003 and SC-002, and each value that fails is adjusted, with its derivation
  recorded under FR-052. `--brand-foreground`, `--sidebar` and `--sidebar-accent` have no dark value
  recorded, so a member that takes one of them in light takes a dark value derived under FR-052.

| Website variable | Light, `:root` | Light, `.landing-light`, where different | Dark, `.dark` |
|---|---|---|---|
| `--page-canvas` | `#fbfbfb` | | `#101013` |
| `--surface` | `#ffffff` | | `#17171a` |
| `--surface-raised` | `#ffffff` | | `#212124` |
| `--surface-hover` | `#f4f4f5` | | `#2a2a2d` |
| `--surface-selected` | `#eeeef0` | | `#2f2f33` |
| `--surface-border` | `#e4e4e7` | | `#ffffff17` (white at 9%) |
| `--background`, `--card`, `--popover` | not recorded | `#ffffff` | not recorded |
| `--foreground` | `#09090b` | | `#fafafa` |
| `--muted-foreground` | `#64636e` | | `#9f9fa9` |
| `--primary` | `#18181b` | | `#e4e4e7` |
| `--primary-foreground` | `#fafafa` | | `#18181b` |
| `--secondary`, `--muted`, `--accent` | `#f4f4f5` | | `#2a2a2d` |
| `--border` | `#ececef` | `#e4e4e7` | `#ffffff0f` (white at 6%) |
| `--input` | `#e4e4e7` | | `#ffffff26` (white at 15%) |
| `--ring` | `#9f9fa9` | | `#71717b` |
| `--destructive` | `#e40014` | | `#ff6568` |
| `--success` | `#1c882d` | | `#4aa651` |
| `--warning` | `#dba400` | | `#c99500` |
| `--info` | `#0074c9` | | `#0f92f7` |
| `--brand` | `#0070e3` | `#2171cc` | `#4390ee` |
| `--brand-foreground` | `#fafafa` | | not recorded |
| `--sidebar` | `#f3f3f4` | | not recorded |
| `--sidebar-accent` | `#e9e9eb` | | not recorded |
| `--backdrop-scrim` | `#0000002e` (black at 18%) | | `#0000008c` (black at 55%) |

- **Interactive control:** A part of a screen the person acts on. It has a touch target (NFR-007) and the states
  the matrix below marks. The kinds the first release's screens use are: a text field with its label, for an
  address, an email, a code or a token; a primary button; a secondary button; a list row that can be selected, as
  for a workspace; a navigation row that opens another screen, as for the settings entry; a back control; a link
  that opens a page outside the app, as for a release's page; and a refresh control.
- **Display element:** A part of a screen the person reads and does not act on. It has no touch target. The kinds
  are: a step indicator, for the named steps of prd-005 FR-024; a status label, for an agent; a line giving when a
  dated copy was loaded; a message, persistent under FR-032, for a failure, a warning or a notice such as an
  upgrade, whose actions are buttons or links; a detail row giving a label and its value, as on the about screen
  and in diagnostics; a busy indicator; text, as a heading or body text in a text style (FR-009), such as a
  screen's title, an empty-state sentence or the about screen's statement of prd-007 SC-015; an image, such as
  the logo, under FR-048; and a list end, which shows at the end of a list that more is loading, that loading more
  failed, with a "try again" button, or that the end is reached (FR-050).
- **Prompt:** A view that opens over a screen and holds focus until it closes (FR-018). Its actions are buttons.
  The kinds are: a confirmation prompt, which asks the person to confirm or cancel an action, as for signing out;
  and the sign-in prompt of adr-004 decision 13, whose content the sign-in feature owns. Only the confirmation
  prompt may be a system dialog, under FR-046.
- **"Control" in this document:** Alone, it means an interactive control. A requirement or success criterion
  covers display elements where it names them or one of their kinds.
- **State matrix:** The states FR-023 requires of each kind of interactive control. "Focused" is the focus of a
  hardware keyboard or switch access, and waits with FR-014.

  | Kind | Default | Pressed | Disabled | Focused | Selected | Busy | Error |
  |---|---|---|---|---|---|---|---|
  | Text field | yes | – | yes | yes | – | – | yes |
  | Primary button | yes | yes | yes | yes | – | yes | – |
  | Secondary button | yes | yes | yes | yes | – | yes | – |
  | Selectable list row | yes | yes | – | yes | yes | – | – |
  | Navigation row | yes | yes | – | yes | – | – | – |
  | Back control | yes | yes | – | yes | – | – | – |
  | Link | yes | yes | – | yes | – | – | – |
  | Refresh control | yes | yes | – | yes | – | yes | – |

- **Content state:** What an area of content loaded from the server shows while loading with nothing to show yet,
  while refreshing with its content still shown, after a failure with or without content to show, when empty, and
  when dated (FR-024). Refreshing with content is the state of a refresh the person started (prd-003 FR-079); a
  reload the app starts by itself shows no state of its own (FR-047). A list loaded in parts also has the list
  states of FR-050 at its end.
- **Task:** An action the person started, or a loading state or a refresh the person started, that lasts beyond the
  short delay prd-003 NFR-003 leaves to the design. A reload the app starts by itself while the content stays on
  screen, as under prd-007 FR-023 and FR-026, is not a task at any length (FR-047).
- **Status message:** A message the screen reader announces under FR-026. Each item gives its source:
  - a failure (prd-003 NFR-003);
  - the end of a list (prd-003 NFR-003);
  - a loading state or a refresh the person started, once it lasts beyond the short delay (prd-003 NFR-003);
  - a change of a check step's state, and the further announcements of the welcome screen (prd-005 FR-024 and
    NFR-002);
  - the result of an action the person started (proposal).

  prd-003 NFR-003 also announces a change of live-connection state. It is left out because prd-007 FR-003 keeps no
  live connection in this release; it returns with the first feature that brings live updates.
- **Text style:** A named size and weight at the default text size, scaled with the phone's setting (FR-009,
  FR-010).
- **Spacing step:** One step of the spacing scale, a multiple of the base unit (FR-007).

## Success Criteria

- **SC-001:** Every interactive control in the catalogue measures at least 44 × 44 pt on an iOS phone and
  48 × 48 dp on an Android phone, and every pair of adjacent touch targets is at least 8 pt or 8 dp apart, except
  touching rows of one list that each meet the minimum and do not overlap.
- **SC-002:** Once the palette is set, every pair NFR-003 lists measures at least the ratio NFR-002 requires for
  its text size, every control boundary, state indicator and meaningful icon measures at least 3:1, and no pair
  fails, in light and in dark on iOS and on Android, and with increased contrast on iOS and on Android 14 or later.
- **SC-003:** With an iOS phone at its largest accessibility text size and an Android phone at 200%, every control,
  display element and state in the catalogue, and every screen of the first release, shows every text whole and
  every control reachable, with no scrolling in two directions at a width of 320 pt or dp; every meaningful icon,
  icon-only controls included, is larger than at the default text size; and no control or text lies under the
  phone's system areas.
- **SC-004:** In a pass with the screen reader on, on iOS and on Android, every interactive control in the catalogue
  announces its name, role and state, every display element is read with any state it shows, the logo and every
  other meaningful image is read by name and no decorative image is read, every text field's label stays visible whether the field is empty or filled, every
  status message is announced while focus stays where it was, and the screen reader moves through each screen in
  reading order. This document's part of prd-007 NFR-001 is checked here; the journey itself is checked by prd-007
  SC-009.
- **SC-005:** With the phone's colour filter set to greyscale, a tester names the state of every control, display
  element and content state in the catalogue, the status of an agent in each status, and each state of a check
  step, with no error.
- **SC-006:** With reduced motion on iOS and animations removed on Android, a recording of every transition and
  busy state in the catalogue shows no slide, zoom or scale, and every task shows text naming it until it ends.
- **SC-007:** On iOS and on Android, changing the phone's appearance and its text size while a field holds typed
  text and a check is under way leaves, with the app in the foreground, the text in the field and the check
  running; with the app in the background and not ended, on return, the text in the field and the check either
  running or ended in a result or a failure that says the input was kept; and with the app ended by the phone, on
  opening, the text prd-007 FR-053 keeps on its screen, no check running, and the check startable again.
- **SC-008:** Every message shown in the catalogue is still on screen after 60 seconds with no action from the
  tester, and goes only when dismissed or resolved.
- **SC-009:** Pasting a sign-in code fills the code field on iOS and on Android; that is the pass condition. If a
  suggestion is offered, accepting it fills the field with the whole code. Whether the phone offers a one-time-code
  suggestion for a code sent by email is recorded from the device, and is never a pass or a fail.
- **SC-010:** A tester completes the journey of prd-007 FR-001 with a hardware keyboard and with switch access, sees a focus indicator on every focused control, never
  finds the focused control hidden, and finds that any indicator the design system draws itself covers at least a
  2 pt or 2 dp perimeter of its control at 3:1 or more between its focused and unfocused pixels.
- **SC-011:** In a review of the catalogue and of every screen of the first release, every interactive control,
  display element and prompt is one of the kinds under Key Entities, every interactive control shows each state the state matrix marks
  for its kind, every content area shows each content state, every list loaded in parts shows each list state of
  FR-050, and every indicator of a task whose progress is known
  shows how much is done.
- **SC-012:** At the default text size, every text style measures at least 11 pt on iOS and 11 sp on Android.
- **SC-013:** A recording of every transition, busy state and message in the catalogue shows no content flashing
  more than three times in any one second; every motion that starts by itself and runs more than 5 seconds is
  either a task's indicator that stops when the task ends or can be paused, stopped or hidden; and a tap during any
  animation takes effect without waiting for it to end.
- **SC-014:** After a self-hosted address fails its check, the address is still in its field; after a sign-in code
  is rejected, the email is still in its field.
- **SC-015:** On every screen of the first release that can be refreshed by hand, a single tap on a visible control
  refreshes it, and every other action a gesture can start also has a single-tap control.
- **SC-016:** Every success criterion of this document passes with the phone held in portrait. In one added pass
  with the phone held in landscape, on iOS and on Android, no screen stays in portrait or turns itself back, and a
  tester completes the journey of prd-007 FR-001.
- **SC-017:** The app offers no appearance setting of its own, and its appearance changes only when the phone's
  does.
- **SC-018:** With a hardware keyboard connected, no key combination the app assigns appears in the phone's
  reference list of system keyboard shortcuts, on Android and on iPhone. *(Proposal, for the owner's review.)*
  - **The app's list.** No requirement of this document, nor of prd-003, prd-005, prd-007 or adr-004, assigns a
    key combination to the app. The submit from the keyboard that prd-005 FR-065 counts as Continue is a field's
    own Return, not an assigned combination. That empty list holds for the documents only, so it is not enough to
    pass. SC-018 passes without comparing lists when the design and the build list no key combination and, on
    Android, the screen Meta+/ opens on a phone shows no group the app adds. That screen shows an app's group only
    for combinations the app publishes to it, so the device check detects published combinations only; the build's
    own list is the required condition for any combination it does not publish. Otherwise, every combination the
    design or the build assigns is checked against the reference lists below.
  - **Android reference:** the system groups of the screen that Meta+/ opens. The groups the app adds to that
    screen are not part of the reference. If the phone shows no such screen, the run records SC-018 as not
    checkable on that device.
  - **iPhone reference:** Command-Space, and the published defaults of the Full Keyboard Access command list. A
    command list on the test device that differs from those defaults is recorded as context and is not used for
    the pass.
  - **Each run records** what the test device shows, with the OS version and, on Android, the manufacturer. If an
    iPhone shows no Full Keyboard Access command list, the run says so and uses the published defaults, with
    their version.
  - **Limits.** The evidence found no fuller published list of iPhone's system shortcuts, so SC-018 covers this
    bounded set only, and claims no completeness there. The shortcuts TalkBack and VoiceOver add are outside
    SC-018: FR-051 covers the phone's system keyboard shortcuts, a screen reader's commands exist only while that
    screen reader is on, and their sets change with its keymap and version.
- **SC-019:** At the default text size, every space the app draws between and around elements in the catalogue
  equals one of the steps the design states for FR-007, and every step is a multiple of the base unit the design
  states. Spaces inside system dialogs and the safe-area insets are not measured.
- **SC-020:** For every colour value, the typeface and every icon set in the catalogue, the design records a source
  FR-052 allows; no Multica logo, screenshot, copy text or other asset appears; the selectrica red is not used for
  normal-size text in light appearance; and every failed or error member shows a word and a shape or symbol the
  accent does not use, with its contrast ratio to the accent recorded.
- **SC-021:** In the catalogue and on every screen of the first release, every text the app sets is set in Inter,
  leaving out text the platform draws, as FR-009 lists it, and except characters Inter does not cover, which show in the phone's system font with no missing-character box; a
  workspace or agent name in a script Inter does not cover is shown readable; and a recording of each screen from
  launch shows no character redrawn in a different typeface while it does not change.

## Assumptions

- This document builds on prd-003, prd-005 and prd-007, whose status on the main branch is `draft`, and on
  adr-004, whose status there is `proposed`, as the owner merged them. It uses them as they stand and amends none
  of them.
- A catalogue that shows every control and display element in every state, in light and in dark, exists for the
  success criteria to be checked against; the design work produces it.
- Android's setting that removes animations sets the system's animator duration scale to zero. The name of that
  setting as a person sees it has not been checked on a device.
- No person has tried these screens. That the people who check agents on a phone use large text, the screen reader
  or reduced motion is assumed from the platforms' guidance, not observed; whether they use a hardware keyboard or
  switch access is unknown. A screen-reader pass and a largest-text pass on a device are the first observations to
  collect.
- The reference lists of SC-018 come from published guidance only; no one has opened them on a device. The first
  device check for them is the screen Meta+/ opens, on an Android phone rather than a tablet. The only documented
  settings path to that list is for a tablet.
- No value from the Material 3 website is used: its pages could not be read when the evidence for this document
  was gathered. NFR-009 cites the smallest style of Material 3's default type scale in Compose only as an analogy.
- The evidence found no user-facing name for the Android setting that moves the colour contrast value of FR-006,
  and none has been checked on a device. The first check, independent of the app, finds the setting that moves the
  value on an Android 14 or later phone, and records the setting's path and the Android version.
- The palette's values, and Inter as Multica's typeface, have been observed only on its public marketing website,
  and the palette's dark values only as declared in its stylesheets, not on screen. The signed-in web app has not been compared, so whether the design system matches the Multica
  web app is unknown.

## References

- [AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone) - Source: The goal for the experience on a
  phone that the design system serves
- [prd-003](prd-003-server-connection.md) - Source: prd-003 NFR-003, NFR-004, FR-034, FR-078 and FR-079, which this
  document's FR-026 and FR-020, NFR-006, FR-037, FR-035 and FR-024 build on or extend
- [adr-004](adr-004-multica-client.md) - Source: The focus behaviour of a prompt in decision 13, which FR-018
  extends to every prompt
- [adr-006](adr-006-clean-room-compatibility.md) - Related: The sources a document may come from, and decision 5,
  which excludes upstream assets from selectrica's design
- [prd-005](prd-005-welcome-screen.md) - Source: The welcome screen's touch target, text size, appearance and
  portrait requirements, extended here to every screen, and the check steps of FR-024
- [prd-007](prd-007-first-release-agents.md) - Source: The first release's journey and screens, its requirement
  that every screen is built from the shared design system, its agent status words, and NFR-001, NFR-002 and
  NFR-005, which it assigns to this document
- [WCAG 2.2](https://www.w3.org/TR/2024/REC-WCAG22-20241212/) - Source: The success criteria and the contrast
  ratio this document applies, W3C Recommendation of 12 December 2024
- [WCAG2ICT for WCAG 2.2](https://www.w3.org/TR/wcag2ict-22/) - Source: How WCAG applies to native software,
  W3C Group Note of 11 December 2025
- [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/accessibility) -
  Source: Accessibility, typography, motion, dark mode, buttons, progress indicators and layout guidance for iOS
- [Android accessibility guidance](https://developer.android.com/guide/topics/ui/accessibility/apps) - Source:
  Touch target, text scaling, contrast, dark theme and animation guidance for Android
- [Android Keyboard Shortcuts Helper](https://developer.android.com/develop/ui/compose/touch-input/keyboard-input/keyboard-shortcuts-helper) -
  Source: The screen Meta+/ opens, and the app's own groups on it, for SC-018
- [iPhone User Guide, Use shortcuts on Magic Keyboard with iPhone](https://support.apple.com/guide/iphone/use-shortcuts-iph3da414515/27/ios/27) -
  Source: Command-Space as the systemwide shortcut, iOS 27 edition, for SC-018
- [iPhone User Guide, Control iPhone with an external keyboard](https://support.apple.com/guide/iphone/control-iphone-with-an-external-keyboard-ipha4375873f/27/ios/27) -
  Source: The Full Keyboard Access command list and its defaults, iOS 27 edition, for SC-018
- [Use TalkBack keyboard shortcuts](https://support.google.com/accessibility/android/answer/6110948) - Source:
  TalkBack's keymaps, which change with its version, for the limits of SC-018
- [Multica website](https://multica.ai/) and [its changelog](https://multica.ai/changelog) - Source: The palette's
  values from the stylesheets the home page links, Inter as the website's interface typeface, its system-font
  fallback, and Multica's own icon set, read on 2026-12-20, for the palette, FR-002, FR-009, FR-055 and FR-038
- [GitHub repository metadata for multica-ai/multica](https://api.github.com/repos/multica-ai/multica) - Source:
  The licence field, which reads "Other" with SPDX `NOASSERTION` and so names no open licence, read on 2026-12-20 without opening any file, for FR-038's reason
- [npm registry search for Multica icons](https://www.npmjs.com/search?q=multica%20icons) - Source: No separately
  published Multica icon package, searched on 2026-12-20, for FR-038's reason
- [Multica License](https://raw.githubusercontent.com/multica-ai/multica/e39df4d/LICENSE) - Source: The upstream `LICENSE`
  file, blob `23b26093cdd4`, last changed in commit `e39df4d`, read on 2026-12-20; its use and branding conditions
  beyond the Apache License 2.0, for FR-038's reason
- [Inter](https://github.com/rsms/inter) - Source: The typeface's own project and its SIL Open Font License 1.1, for
  FR-009
- [Android UiModeManager](https://developer.android.com/reference/android/app/UiModeManager) - Source: The colour
  contrast value, added in Android 14, for FR-006
- [Android Accessibility Help, Change text and display settings](https://support.google.com/accessibility/android/answer/11183305) -
  Source: High-contrast text and outline text, which FR-006 leaves to the system
- [Material Design 3 in Compose](https://developer.android.com/develop/ui/compose/designsystems/material3) -
  Source: The smallest style of the default type scale, for NFR-009's analogy
- [Apple Developer, One-time codes](https://developer.apple.com/documentation/security/one-time-codes) - Source:
  Marking a field for one-time codes on iOS, for FR-036
- [AndroidX HintConstants](https://developer.android.com/reference/androidx/autofill/HintConstants) - Source:
  Marking a field for one-time codes on Android, for FR-036
- The design of the shared design system - Leads to: Which palette value fills each theme-role member, the
  adjusted values, the icon set, the spacing scale and the catalogue
  of controls, display elements and states that meet this document
