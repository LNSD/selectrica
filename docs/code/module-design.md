---
name: "module-design"
description: "A screen draws text, controls, fields and colours only through the components and tokens of src/design/, takes every gap from space, and a change to src/design/ keeps its checks whole: a new palette member gets a shownOn entry, a new component a catalogue entry and a contract case. Load when writing or changing a screen under src/app/, when adding a colour, a spacing value or a component to src/design/, or when a lint finding names a design-system component"
type: "module"
scope: "module:design"
---

# Draw Through the Design System

## Rule

A screen draws through `src/design/`, so the 48 target, the name and role, the themed text and the measured
colours come with every control without anyone asking for them:

- Text is the design system's `Text`, a control is one of its controls, a field is its `TextField`, its
  `ReferenceField` for a message, or its `CodeField` for a sign-in code. A screen never imports `Text`, `Pressable`,
  `TextInput` or a `Touchable*` from `react-native`, or anything from `react-native-enriched-html`; the lint refuses it
  and names the component to use.
- A colour is a palette member read from the theme. A screen writes no colour literal, in a style or in a
  constant.
- Every padding, gap and margin is a step of `space`.

A change to `src/design/` keeps its checks whole:

- A new palette member gets a `shownOn` entry, so the contrast test measures it and the catalogue shows it.
- A new component gets an entry in the catalogue, or an exemption with its reason in the catalogue's coverage
  test.
- A new control gets a contract case: a role, a non-empty name and its disabled state, and its own state, such as
  checked or in error, asserted directly.

```tsx
// ✅ Good — the control carries its name and target; the colour and the gap come from the system.
<View style={{ gap: space[3] }}>
  <Text variant="headline" color="textSecondary">Runs</Text>
  <Button kind="secondary" label="Show all runs" onPress={showRuns} />
</View>

// ❌ Bad — no role or name, no 48 target, a text that ignores the theme and a gap off the scale.
<View style={{ gap: 10 }}>
  <Text style={{ color: '#666' }}>Runs</Text>
  <Pressable onPress={showRuns}><Text>Show all runs</Text></Pressable>
</View>
```

## Checklist

Before committing, verify:

- [ ] No file outside `src/design/` imports `Text`, `Pressable`, `TextInput` or a `Touchable*` from `react-native`, or
  anything from `react-native-enriched-html`
- [ ] No colour literal outside `src/design/palette.ts`, in a style or a constant
- [ ] Every padding, gap and margin is a step of `space`
- [ ] A new palette member has a `shownOn` entry
- [ ] A new component is shown in the catalogue or exempt with a reason
- [ ] A new control has a contract case for its role, name, disabled state and own state

## References

- [adr-016-design-system](../arch/adr-016-design-system.md) - Foundation: the colour roles, the contrast contract
  and the controls this rule keeps every screen on
- [tests-screens](tests-screens.md) - Related: how a contract case queries a control by role and name
