---
name: "adr-016-design-system"
description: "Rules the shared design system holds every screen to: colour roles and modes, contrast, type, space, controls and their states, toasts, and what it may import. Values live in the code. Load when changing the design system, its palette, text, controls or toasts."
type: "adr"
status: "proposed"
---

# The Shared Design System

## Context

Every first-release screen draws its text, controls and colours from `src/design/`. The rules for that
module were first written in a long record that repeated what the code and its tests already prove, and
the code cited that record's decisions. This record keeps the rules a change must hold to and points at the
code for values. Its numbering is the one the code now cites. Number 015 belonged to the deleted record and
is not reused.

The record adds no requirement to [prd-007](prd-007-first-release-agents.md). It answers that PRD's
acceptance check "Use one hand" by fixing how the shared components meet it.

Accessibility is out of scope for 0.0.1, as prd-007 states. The design system makes no promise for a screen
reader, reduced motion, the phone's contrast setting or text sizes beyond the default. Decisions 10, 11 and 16
held those promises and are withdrawn; their numbers are not reused. The connection bar of decision 20 is the one
exception: it can appear at any time on every signed-in screen, so it keeps its own promises for them.

Surveyed React Native and Expo apps converge on the same shape: a private palette under semantic roles,
the same keys in every mode, one pressable primitive that requires a name and a 48 target, one text
component, and an in-app catalogue. None of them enforces its contrast pairs with a test that blocks a merge.

## Decision

1. **Colour roles and modes.** Each semantic role is a member of one private palette, and each member is
   measured on the surfaces it is shown on. Two modes exist, light and dark, and they share the same keys. A person prefers
   the phone's mode, which is the default and is followed live, or always light or always dark.
   Four themes exist: Selectric, which is the default, and three tinted ones, violet, teal and terracotta. Each gives
   every member a light and a dark value, and each is held to the same targets. A person chooses the theme for light
   and the theme for dark apart, so the two can differ. A component asks for a member and never for a theme,
   but for the two that picture the themes to choose from: the mode cards and the theme picker.
   The design system takes these choices as plain values and the app keeps them ([adr-014](adr-014-phone-storage.md) decision 6).
   The app tells Android the same preference, so that the text selection and its menu,
   which Android draws, are in that mode too. Its navigation buttons keep the mode the app's window opened in.
   A palette member that is not measured on at least one surface, or is not exempt with a reason, must fail
   the build. The rule holds now; a test that enforces it is still to be added.

2. **Derived values.** A value that is derived from another is computed by a named rule, and the rule is
   recorded beside the code that applies it. Derived values are checked against the contrast targets, and
   a value that misses a target is changed, not exempted.

3. **Contrast contract.** Each use takes the target below, measured against the surface it sits on. Translucent
   colours are measured blended over what lies beneath them. The test that enforces these targets is the
   one that blocks a merge. These are WCAG 2.x ratios.

   | Use | Target | Exemption and reason |
   |---|---|---|
   | Normal text | 4.5:1 | None |
   | Large text (Label large, Title) | 3:1 | None |
   | Non-text: controls, icons, status marks | 3:1 | None |
   | Separator | none | Decorative: it marks a boundary, not a state, and carries no meaning |
   | Scrim | none | Dims the content beneath it and marks nothing |
   | Surfaces (background, raised, field, pressed, selected) | none | They are what every other member is measured on |

4. **The accent beside the failure red.** Each theme has one accent. The brand red is Selectric's, and the brand
   mark's. Another theme uses its own colour for the same jobs, at the same contrast targets. An accent never marks a
   failure, a status, a step or a message. Failure is told apart from the accent by its word, and by a symbol that
   only failure uses: the octagon, or a crossed circle in the list of autopilots. The accent member appears only on
   the check of a selected row and in the small pictures of a mode or a theme on the Appearance page. The colours
   that tell a state are Selectric's in every theme, except a value that would miss its target there, and each looks
   different from the others and from a tinted theme's accent.
   The logo is artwork drawn as an asset, outside the palette; no rule measures it. Inside the app it appears on the
   welcome page only.
   The states are working, idle, failed, warning, offline and merged. Merged, a purple, marks a merged pull request and
   nothing else.
   A tinted theme's primary fill is its accent. Selectric's is neutral, not red, so there the field error's octagon and
   outline are the only red near a field.
   The one control in red is the exit, such as "Sign out". Its member is measured as text, and its icon and words say so
   too.

5. **Type, icons, space and targets.** Text is set in a fixed set of named styles, in one typeface that the person
   chooses: Inter, which is the default, or the phone's own font at the same four weights, for which no file ships. Code,
   file paths and files shown as written are the exception: they take the phone's own monospaced face, so none ships
   with the app. The person also chooses the app's text size, one of a few steps around the default. It scales the size
   and the line height of every style together, and multiplies the phone's own text size, never replacing it. A box
   sized by a line of text takes the scaled line, so a symbol stays centred on its words. Text in a box that does not
   grow, such as initials in a picture and the digits of the code field, ignores the app's text size.
   Icons come from one open-licence set and take a named member that meets the non-text target. One glyph is composed from two icons of
   that set: the mark of Team, Lucide's `copy` with the two eyes of its `bot` on the front tile. One
   more is outside the set and drawn for this app: the mark of Auto, a turning arrow around a bolt, on the set's grid
   and with its stroke. No icon of the set says that an agent starts by itself, and Multica's own is not copied. The
   marks of an issue's status are drawn for this app too: seven shapes on a grid of 14, since the set has no ring that
   fills as the work advances. Any
   other glyph of the app's own needs an exception recorded here. The logos of agent tools are an exception too: they
   keep their own colours, or take the text's when they have none, under the owner exception in
   [adr-006](adr-006-multica-compatibility.md). Spacing comes from
   one scale. Paddings are fixed steps, and heights follow from content and padding. Every touch target is at least 48
   units square, including where its visible box is smaller. One control is the exception: a reference to an issue or a
   pull request inside a text, whose target is as wide as its pill and 28 high, the height of its line. References on
   neighbouring lines are 28 apart, so larger targets would overlap. Outlines are drawn inside the box edge.

6. **What every control guarantees.** Each control kind has a form for every state it can be in: default,
   pressed, disabled and busy. Every control has a name and a role, which tests find it by, and its visible
   label is contained in its name. A tap runs only when the finger lifts inside the target. A disabled control
   loses its fill, takes a dashed outline and keeps its label at the normal-text target.

   Text is entered through three input elements: the text field, the reference field for a message, and the code field
   for a sign-in code. The reference field shows each agent, issue and pull request that its caller links in the message
   as a flat chip. It turns nothing that is typed into a chip, and a chip whose text was changed is sent as text, so a
   message never carries a link that differs from the text shown.

   A conversation has its message field at the bottom: a reference field with the Send button in a bar under the text,
   inside the same box. The field grows with the text to a limit, less on a low screen, and then scrolls inside. Send is
   off while there is nothing to send or the conversation takes no message, and the bar gives the reason when the field
   does not show it. An error between the text and the bar says why a message came back. While the agent works and the
   field is empty, Stop is in the place of Send, outlined where Send is filled, and off once the stop is on its way.

   "Add image" starts the bar, across from Send, until the message has an image, as it takes one. The image then stands over
   the text as a small picture with its name and the control that removes it. While it is uploaded, the text cannot be
   changed and the control cancels the upload.

   The code field draws one box per digit over a single input. Its digits have no holes, so the active box is always the
   first empty one. A paste or a suggested code replaces everything, and a selection covers every digit or none.
   It reports what was entered, and its caller checks a code once, with no further tap, as soon as the last digit is
   in, whether typed, pasted or suggested. Digits completed while a new code is being asked for are checked when that
   request ends. A refused code is not sent again until its digits change, and one that could not be checked is kept and
   sent again only when the person asks. While it is disabled by a running check it keeps its
   focus and the keyboard. Its error is told under the boxes, or beside them where there is room, as in
   landscape, where the keyboard leaves no height below. Where the screen is too
   short for the page's header and the code field's boxes above the keyboard, the header gives way while the keyboard is
   open, and the boxes stay whole.

7. **Busy controls.** A control bound to a running action shows its busy state at once. Its label stays and a
   busy indicator appears at its leading edge. From one second, the task text replaces the label.

8. **Busy indicators and progress.** A busy indicator is drawn at a fixed size for its place, and a known
   progress value shows a determinate bar. No task in the first release reports progress.

8b. **Display elements.** Each display element kind has its own form. A dated line gives the load time, and the task
   text, when present, joins that line only after the short delay. The load time is never moved or hidden. A step line
   says where the person is in a flow of a few pages: the steps by name, on one line of small text under the app bar,
   read out as one item with the number of the active step. The active step is bold, a finished one has a tick before
   it, and one to come has neither. It is an indicator, not navigation: nothing in it can be tapped. A flow's first
   question, asked before the steps are known, has no step line. A status card says one verdict in a symbol and words,
   with why and the one next step under it, and at most one quieter action below that, for when the next step does not
   help. Its leading edge and symbol take the state's colour, its text never does, and a screen reader reads the
   verdict as one element. A stepper says of each step in order whether it ran and what it found, with a solid line to
   a step that ran and a dotted one to a step that did not. A fact tile holds one fact. Tiles stand side by side while
   each has room for its words, and one under another where it has not. A menu tile is one button that opens a view:
   its icon, its name and a line of its state, with no chevron. Tiles stand in two columns while each has at least 132
   units of width, multiplied by the text scale, with 12 between them; under that in one, and never in three. A last
   tile alone on its row takes all of it, and no placeholder is drawn. The tile of a group, which opens more than one
   view, always takes a full row, before the others. Tiles of one row are equally tall. A tile of at least 280 units,
   multiplied by the text scale, has its icon beside its words, a narrower one above them. A state wraps between its
   parts, then between words, and is never cut. Of two tiles side by side with the icon above, each keeps room for two
   lines of state, so neither grows when a state that long arrives. For a saved copy that is not current, the tile of
   a group says when it loaded: the time of a copy from today, and the day alone of an older one, whose time is in the
   view it opens. The other tiles keep their counts, and the view they stand on says once when the lists were saved.
   The Auto tile keeps its counts too, since a run that failed stays failed, and drops what speaks of now: what runs,
   what is late and what is next. A state that asks for a person has a warning, failure or offline symbol before its
   first part, and the Auto tile has a symbol for each state its words name. The summary of a group is a heading with
   its count over a few rows, each one button; a group that lists only some of its items has a button for all of them
   in place of the count. The summary and the menu under it stand side by side where each has 280 units, multiplied by
   the text scale. An outcome strip draws one block for each outcome, the oldest first; a failure differs in height as
   well as colour. A duration bar shows the part of a limit something took, with the value in words beside it. A
   screen reader skips both, since the words say the same. A timeline row is one button and one spoken sentence, and
   something that only happened has a smaller mark.

9. **Disabled is shown by shape.** A disabled state is distinguishable without colour, and its text stays
   readable under the normal-text target.

10. **Withdrawn.** It held the large-text layout rules.

11. **Withdrawn.** It held the focus indicators.

12. **Motion.** Motion is short and never blocks a tap. Nothing flashes, and no motion lasts over five seconds,
    except a task indicator that stops when its task ends.

13. **Waiting is told in words after one second.** Before one second a busy control shows its indicator with
    its original label, and a loading area shows its indicator with no text. From one second the task text
    is shown. A reload that the app starts by itself shows nothing until it ends. The one-second delay is the one set for loading states in [adr-004](adr-004-multica-client.md).

14. **Content areas, lists, messages and prompts.** Each state of a screen has its own form: loading with
    nothing to show, refreshing with content, failed with and without content, empty, and dated. A message
    stays until it is dismissed or resolved. Only a message that the feature marks as dismissable has a
    dismiss control. A list's end has its own states for loading more,
    failure and reaching the end. A confirmation prompt is dismissed by Cancel, by the back gesture or button,
    by escape, and by a tap on its scrim, because cancelling changes nothing. The sign-in prompt is never a
    system dialog.

15. **Input survives failures and the app's end.** A field whose step fails keeps its content and gains an
    error message. A change of appearance, by the phone or by the person's choice of mode, theme, text size or font,
    redraws in the new values without clearing any field, ending any busy state or moving what is scrolled. After a
    return from the background, a busy state that ended shows its result or failure in its normal form.

16. **Withdrawn.** It held the phone setting that selected increased contrast.

17. **Module boundary.** `src/design/` imports nothing from another module in `src/` and nothing from Effect.
    Application code reaches it through its public components only. The agent and step status vocabulary in
    `status.tsx` stays in the design system until a second screen outside it needs it; then it moves out.

18. **Sources and what was not adopted.** Colour values were recorded from the two stylesheets that
    multica.ai links, read on 2026-12-20 and matched on 2026-12-21. Only colour values were taken, as
    [adr-006](adr-006-multica-compatibility.md) decision 5 allows. Those are Selectric's values. The values of the violet,
    teal and terracotta themes are the app's own: they come from its Appearance design of 2026-12-25, and one that missed a
    target was changed. The typeface is Inter 4.1 and the icons
    are Lucide 1.94.0. The red is the logo's own. Not adopted, each with the condition that would reopen it:
    - A styling library: reopened when the app needs a style system that `StyleSheet` cannot express.
    - Design-token JSON with a build tool: reopened when a second tool must read the tokens.
    - A Storybook-style tool: reopened when a screen is reviewed outside the app and the catalogue cannot serve.
    - Component-tier tokens: reopened when a theme needs a component to use another member than the other themes do.

19. **Toasts.** A toast is a short notice drawn over the screen that confirms something the person just did. A
    message of decision 14 is laid out in the screen, moves what is under it, and holds what a person must read
    before acting. A toast moves nothing, takes no focus, leaves by itself unless told to stay, and says only what a
    person can miss without loss. A failure tied to a field is told at the field, and a lost connection is never
    told in a toast.
    - **Options.** The words, then a value for each option that is not the default. The defaults are set in one place.

      | Option | Values, default first |
      |---|---|
      | Kind | done, notice, warning, error |
      | Tone | contrast, surface |
      | Place | bottom, top |
      | Size | regular, compact |
      | Width | its words, full |
      | Symbol | shown, hidden |
      | Stays | 4 seconds, 8 seconds, until closed |
      | Close mark | off, on |
      | Time line | off, on |
      | Action | none, one |

    - **Colour comes from the kind and the tone.** The contrast tone is the primary fill with everything on it in the
      primary label, because the status colours miss their target there in dark mode. The surface tone is the raised
      surface, with the symbol in its status colour and a leading bar on a warning or an error. The symbol and the
      words tell the kind in both.
    - **What cannot be written.** The types refuse a warning or an error that leaves by itself or lacks its symbol or
      close mark, a toast that stays with no close mark or with a time line, an action on one that stays, and a colour
      given by the screen.
    - **An action takes back what the toast confirms**, as Undo does after a chat is archived. The same can always be
      done elsewhere, as the toast leaves by itself. Such a toast stays 8 seconds and shows its time line.
    - **One host, above the navigator.** It shows at most one timed toast and one that stays. A new one replaces the
      one of its sort, and the timed one sits beyond the one that stays. A toast outlives the screen that raised it.
      The host is told where the title bar ends and how high whatever holds the bottom edge reaches, as one
      value each. With no toast it lays nothing over the screen.
    - **Leaving.** The time counts from the end of the entrance and stops while a finger holds the toast. A tap
      dismisses a timed toast, the close mark any that has one, and a slide toward its edge any toast. A timed toast
      is dropped when the app goes to the background, so none comes back after its time.

20. **Connection notice.** One notice says that the connection is down, why, and holds the one action. It caps
    whatever owns the bottom edge, the bar of the places or the message field of a conversation
    or of New chat, and where nothing does it stands alone there as a pill. It never replaces or covers the bar. It is a display element of decision 8b, and beside the Connection
    screen the only place that announces a lost connection and offers to try again: a screen that shows it adds
    neither a message about the problem nor an action of its own. A standing label of the connection, the full menu's
    Settings line and the Connection row on Settings, still names the current state. It uses the notice's words, reads
    the same shared status and holds no action.
    - **Forms.** Phone offline, server unreachable, server problem and signed out stay until the state ends and
      cannot be closed. "Connected" follows a problem that was told, once, and leaves by itself after about four
      seconds or by a slide down past half the notice's height.
    - **The way to more.** While the problem is one a check can look into, the symbol and the title are one control
      that opens the Connection screen. It is separate from the action. The Connection screen tells the same status
      itself and has no notice, nor have the diagnostics opened from it.
    - **The sign-in on Account.** Account is about the sign-in, so it says beside the notice that it ended and offers
      to sign in again. It tells nothing of any other lost connection.
    - **The words.** One line: the symbol, the title and the action. The detail, such as "Check VPN or server", is in the
      name a screen reader speaks and on the Connection screen, and is not drawn.
    - **Its own space.** It floats with its host, clear of the bottom inset and the sides. The page keeps room for it under
      its last row. With the full menu open the cap stays on the bar, undimmed, and the menu rises from its top. While
      the keyboard is up the bar gives way, and the notice is the pill above the keyboard. A message field rises with the
      keyboard and keeps its cap.
    - **On a Material bar.** That bar runs from edge to edge and fills the bottom inset, so the cap is a tab on its top
      edge, clear of the sides. The full menu is then a sheet that covers the bar, and the notice is a pill at the end of
      the sheet, in sight while the rest scrolls. A change of the bar's style keeps the notice as it is.
    - **Colour.** The primary fill, with the symbol and the words in the primary label, in both modes. That pairing is measured
      as normal text, the stricter target of decision 3. The symbol's shape and the words tell the form, never a
      colour, and the action is a secondary button, whose own surface sets it off from the fill.
    - **Large text and narrow screens.** The words are never cut. When they and the action do not fit on one line, the
      action moves under them.
    - **Motion.** A cap grows its host upwards and a pill slides in from the edge, in about 200 ms, so what is in
      the bar does not move. Both leave the same way, and at once when the phone asks for reduced motion. From one
      form to another only the words change.
    - **Screen reader and keyboard.** Each form is announced once, and again when a try the person asked for ends in
      the same one. Focus never moves to the notice. It is read before the places: its words, then its action.
      "Connected" offers a dismiss action in place of the slide, and the action and the words, when they are a
      control, show a ring in the primary label while they have the keyboard's focus.
    - **Toasts.** A toast at the bottom sits just above the notice. A timed one is dropped when a problem appears.

21. **Day bars.** A display element of decision 8b that shows, at a glance, how busy each of the last days was and on
    which of them something failed. It is drawn with plain views, so the app carries no charting library.
    - **What it takes.** The days in order, oldest first, each with a total and a failed count, and one sentence that
      stands for the whole chart. What the bars count is said above them, so the chart has no caption. The number of
      days is the list's.
    - **What it refuses.** A colour, a date, a label or an action for one bar, and any knowledge of what is counted. It
      has no axis and no motion.
    - **Heights.** A bar's height is in proportion to the highest total of the list. A part that counts something is
      never drawn below a least height, so a day with one run shows beside a day with a hundred; there the least height
      wins over the proportion. A day with nothing is a stub lower than that, and keeps its place.
    - **Failure.** The failed part is at the top of its bar in the failure colour, over a gap. A day on which everything
      failed keeps the gap by standing on a stub, so shape and position tell a failure without the colour.
    - **Colour.** The bars, the stubs and the failed part are palette members measured as non-text on every surface, so
      any card can hold the chart.
    - **Loading and empty.** The loading form is as tall as the chart it stands for, so nothing moves when the numbers
      arrive, and its task text stands in its place. An empty list draws nothing and takes no room.

22. **History.** A few things that are over, read from top to bottom: a column of entries, each with a mark for how it
    ended, and a line that joins the marks. It is a display element of decision 8b. The stepper there tells how far a
    check got, and the timeline row there is a button that opens a detail. A history is only read.
    - **What it takes.** An ordered list of entries, each with a kind and a short line, and optionally a title, a few
      words at the right of the short line and a detail under the title. One optional action stands under the last
      entry. Its loading form takes a number of rows.
    - **What it refuses.** A colour or a symbol from the screen, and any knowledge of what an entry is about. An entry is
      not a control and opens nothing. An empty list draws nothing, the action included, because the screen says what
      an empty history means. The words of a wait (decision 13) are the screen's too.
    - **Kinds.** Done, notice, warning and error, with the symbols and colours they have in a message and a toast, and
      neutral for an entry that is neither good nor bad. The symbol's shape tells the kind without its colour.
    - **The line.** It takes the control outline, which is measured on every surface, and not the separator, which has
      no contrast target and fades in dark mode. It runs from each mark to the next whatever the height of the
      row. Nothing hangs above the first mark or below the last.
    - **Long words.** A title wraps and is never cut. When the short line and the words at its right do not both fit, the
      short line is cut.

## Consequences

- Every citation of this record in `src/` and `test/` names adr-016. The citations that pointed at a deleted
  document now resolve, and the dangling labels from the old record are replaced with plain words.
- The rules are checked by tests and lint, not by this record. A value change is a code change; this record
  changes only when a rule changes.
- Components that are shared across screens keep one name, one role and one state model, so a screen cannot
  drop them without a failing check.

## References

- [prd-007](prd-007-first-release-agents.md) - Source: the "Use one hand" acceptance check
- [adr-004](adr-004-multica-client.md) - Source: the one-second delay before a loading state shows its text
- [adr-006](adr-006-multica-compatibility.md) - Source: colour values may follow Multica's, under its decision 5
- [adr-014](adr-014-phone-storage.md) - Leads to: the phone's stored data, which the design system displays without storing
