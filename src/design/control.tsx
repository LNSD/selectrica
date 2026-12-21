import { type ReactNode, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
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
// fill with a 2-unit inner outline that does not move the content, a focus ring on Android's hardware keyboard
// (adr-016 decision 11), and a busy state that ignores every trigger and speaks itself again when activated.

export interface ControlProps {
  readonly role: Role;
  /** The accessible name; it always contains the visible label. */
  readonly name: string;
  readonly hint?: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  /** What a busy control speaks when it is activated again: its name, busy, then its task text once shown. */
  readonly busyAnnouncement?: string;
  readonly selected?: boolean;
  /** The fill and outline shown while pressed; only the primary button differs from the defaults. */
  readonly pressedFill?: Member;
  readonly pressedOutline?: Member;
  readonly radius: number;
  /** Rows draw their focus ring inside their edge, so touching rows do not cover each other's ring. */
  readonly ringInset?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
  readonly children: ReactNode;
}

export const Control = ({
  role,
  name,
  hint,
  onPress,
  disabled = false,
  busy = false,
  busyAnnouncement,
  selected,
  pressedFill = 'pressed',
  pressedOutline = 'textPrimary',
  radius,
  ringInset = false,
  style,
  testID,
  children,
}: ControlProps) => {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const ring = Platform.OS === 'android' && focused;
  return (
    <Pressable
      testID={testID}
      role={role}
      accessibilityLabel={name}
      accessibilityHint={hint}
      accessibilityState={{
        disabled,
        busy,
        selected,
        checked: role === 'radio' ? selected : undefined,
      }}
      disabled={disabled}
      onPress={() => {
        if (!busy) onPress();
        else if (busyAnnouncement !== undefined)
          AccessibilityInfo.announceForAccessibility(busyAnnouncement);
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.target, { borderRadius: radius }, style]}
    >
      {({ pressed }) => (
        <>
          {pressed && !busy ? (
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: colors[pressedFill],
                  borderColor: colors[pressedOutline],
                  borderWidth: 2,
                  borderRadius: radius,
                },
              ]}
            />
          ) : null}
          {children}
          {ring ? (
            <View
              pointerEvents="none"
              style={[
                styles.ring,
                ringInset ? styles.ringInside : styles.ringOutside,
                { borderColor: colors.focus, borderRadius: ringInset ? radius : radius + 2 },
              ]}
            />
          ) : null}
        </>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  target: { minHeight: minimumTarget, minWidth: minimumTarget, justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 2 },
  ringOutside: { top: -4, right: -4, bottom: -4, left: -4 },
  ringInside: { top: 2, right: 2, bottom: 2, left: 2 },
});
