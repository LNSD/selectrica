---
name: "adr-016-design-system"
description: "Rules the shared design system holds every screen to: colour roles and modes, contrast, type, space, controls and their states, and what it may import. Values live in the code. Load when changing the design system, its palette, text or controls."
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
held those promises and are withdrawn; their numbers are not reused.

Surveyed React Native and Expo apps converge on the same shape: a private palette under semantic roles,
the same keys in every mode, one pressable primitive that requires a name and a 48 target, one text
component, and an in-app catalogue. None of them enforces its contrast pairs with a test that blocks a merge.

## Decision

1. **Colour roles and modes.** Each semantic role is a member of one private palette, and each member is
   measured on the surfaces it is shown on. Two modes exist, light and dark, and they share the same keys. The app follows the phone's appearance and offers no choice of its own.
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

4. **The red accent beside the failure red.** The brand red is an accent and never marks a failure, a
   status, a step or a message. Failure is told apart from the accent by its word, and by the octagon symbol
   that only failure uses. The accent member appears only on the check of a selected row. The logo is artwork
   drawn as an asset, outside the palette; no rule measures it. Inside the app it appears on the welcome page only.
   The primary button is neutral, not red, so the field error's octagon and outline are the only red near a field.

5. **Type, icons, space and targets.** Text is set in one typeface in a fixed set of named styles. Icons come
   from one open-licence set and take a named member that meets the non-text target. Spacing comes from one scale. Paddings are
   fixed steps, and heights follow from content and padding. Every touch target is at least 48 units square,
   including where its visible box is smaller. Outlines are drawn inside the box edge.

6. **What every control guarantees.** Each control kind has a form for every state it can be in: default,
   pressed, disabled and busy. Every control has a name and a role, which tests find it by, and its visible
   label is contained in its name. A tap runs only when the finger lifts inside the target. A disabled control
   loses its fill, takes a dashed outline and keeps its label at the normal-text target.

7. **Busy controls.** A control bound to a running action shows its busy state at once. Its label stays and a
   busy indicator appears at its leading edge. From one second, the task text replaces the label.

8. **Busy indicators and progress.** A busy indicator is drawn at a fixed size for its place, and a known
   progress value shows a determinate bar. No task in the first release reports progress.

8b. **Display elements.** Each display element kind has its own form. A dated line gives the load time, and
   the task text, when present, joins that line only after the short delay. The load time is never moved or
   hidden. A step line says where the person is in a flow of a few pages: the steps by name and the count, on one
   line of small text under the app bar. The active step is bold, a finished one has a tick before it, and one to
   come has neither. It is an indicator, not navigation: nothing in it can be tapped. A flow's first question, asked
   before the steps are known, has no step line.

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
    error message. A change of appearance redraws in the new values without clearing any field or
    ending any busy state. After a return from the background, a busy state that ended shows its result or
    failure in its normal form.

16. **Withdrawn.** It held the phone setting that selected increased contrast.

17. **Module boundary.** `src/design/` imports nothing from another module in `src/` and nothing from Effect.
    Application code reaches it through its public components only. The agent and step status vocabulary in
    `status.tsx` stays in the design system until a second screen outside it needs it; then it moves out.

18. **Sources and what was not adopted.** Colour values were recorded from the two stylesheets that
    multica.ai links, read on 2026-12-20 and matched on 2026-12-21. Only colour values were taken, as
    [adr-006](adr-006-multica-compatibility.md) decision 5 allows. The typeface is Inter 4.1 and the icons
    are Lucide 1.94.0. The red is the logo's own. Not adopted, each with the condition that would reopen it:
    - A styling library: reopened when the app needs a style system that `StyleSheet` cannot express.
    - Design-token JSON with a build tool: reopened when a second tool must read the tokens.
    - A Storybook-style tool: reopened when a screen is reviewed outside the app and the catalogue cannot serve.
    - Component-tier tokens: reopened when a second brand or theme needs them.
    - An in-app theme choice: reopened when a requirement in a later PRD asks for one.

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
