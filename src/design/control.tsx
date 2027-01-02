import type { ComponentRef, ReactNode, Ref } from 'react';
import {
  type Insets,
  Pressable,
  type Role,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import type { Member } from './palette';
import { minimumTarget } from './space';
import { useTheme } from './theme';

// What every control shares (adr-016 decision 6): a tap that runs when the finger lifts inside the target, a pressed
// fill with an inner outline that does not move the content, and a busy state that ignores every trigger.

export interface ControlProps {
  readonly role: Role;
  /**
   * What a screen reader says, and what tests and device journeys find it by: the visible label, or what it means where
   * read aloud it says little, as for a time left.
   */
  readonly name: string;
  readonly onPress: () => void;
  /** What touch and hold does instead, and what a screen reader calls it. */
  readonly hold?: { readonly label: string; readonly onHold: () => void } | undefined;
  /** What else a screen reader offers to do with it, where others do so by a gesture. */
  readonly actions?: ReadonlyArray<{
    readonly name: string;
    readonly label: string;
    readonly onAction: () => void;
  }>;
  /** Told when a keyboard's focus arrives and leaves, for a surface that draws the ring itself. */
  readonly onFocusChange?: (focused: boolean) => void;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  /** Draws it as it looks while pressed, for the catalogue. */
  readonly heldPressed?: boolean;
  /** Whether it is the one chosen, for a control the person picks one of. */
  readonly checked?: boolean;
  /** Whether it stands for what is shown now, for a control that opens one of several. */
  readonly selected?: boolean;
  /** Whether what it opens in place shows, for a control that opens and closes it. */
  readonly expanded?: boolean;
  /** The fill and outline shown while pressed; only the primary button differs from the defaults. */
  readonly pressedFill?: Member;
  readonly pressedOutline?: Member;
  /** How thick that outline is: 2 unless the control is as small as a word. */
  readonly pressedOutlineWidth?: number;
  readonly radius: number;
  /** How far the touch area reaches beyond a visible box smaller than 48 (adr-016 decision 5). */
  readonly hitSlop?: number | Insets;
  readonly style?: StyleProp<ViewStyle>;
  /** The box the person sees, for a control whose target is larger than it. Its pressed look keeps to that box. */
  readonly face?: StyleProp<ViewStyle>;
  readonly testID?: string;
  /** The control itself, for a screen that returns a screen reader's focus to it. */
  readonly ref?: Ref<ComponentRef<typeof Pressable>>;
  readonly children: ReactNode;
}

export const Control = ({
  role,
  name,
  onPress,
  hold,
  actions = [],
  onFocusChange,
  disabled = false,
  busy = false,
  heldPressed = false,
  checked,
  selected,
  expanded,
  pressedFill = 'pressed',
  pressedOutline = 'textPrimary',
  pressedOutlineWidth = 2,
  radius,
  hitSlop,
  style,
  face,
  testID,
  ref,
  children,
}: ControlProps) => {
  const { colors } = useTheme();
  const spoken = [
    ...(hold ? [{ name: 'longpress', label: hold.label, onAction: hold.onHold }] : []),
    ...actions,
  ];
  return (
    <Pressable
      ref={ref}
      testID={testID}
      role={role}
      accessibilityLabel={name}
      aria-checked={checked}
      aria-selected={selected}
      aria-expanded={expanded}
      disabled={disabled}
      hitSlop={hitSlop}
      onFocus={() => onFocusChange?.(true)}
      onBlur={() => onFocusChange?.(false)}
      onPress={() => {
        if (!busy) onPress();
      }}
      {...(hold && {
        onLongPress: () => {
          if (!busy) hold.onHold();
        },
      })}
      {...(spoken.length > 0 && {
        accessibilityActions: spoken.map(({ name, label }) => ({ name, label })),
        onAccessibilityAction: ({ nativeEvent }) => {
          if (!busy && !disabled)
            spoken.find((action) => action.name === nativeEvent.actionName)?.onAction();
        },
      })}
      style={[styles.target, { borderRadius: radius }, style]}
    >
      {({ pressed }) => {
        const drawn = (
          <>
            {(pressed || heldPressed) && !busy ? (
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  {
                    backgroundColor: colors[pressedFill],
                    borderColor: colors[pressedOutline],
                    borderWidth: pressedOutlineWidth,
                    borderRadius: radius,
                  },
                ]}
              />
            ) : null}
            {children}
          </>
        );
        return face === undefined ? (
          drawn
        ) : (
          <View style={[{ borderRadius: radius }, face]}>{drawn}</View>
        );
      }}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  target: { minHeight: minimumTarget, minWidth: minimumTarget, justifyContent: 'center' },
});
