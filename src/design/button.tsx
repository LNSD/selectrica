import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAnnounce } from './announce';
import { BusyIndicator, busyAnnouncement, useBusyPhase } from './busy';
import { Control } from './control';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * The primary and secondary buttons of adr-016 decisions 4 and 6. Primary is the neutral primary fill with Label
 * large; secondary is the background with a control outline. Disabled loses its fill for a dashed outline. Busy keeps
 * the fill and the label with an indicator before it, then after the short delay the label and the accessible name
 * become the task text, and one announcement is spoken: the original name, busy, the task text.
 */
export const Button = ({
  kind,
  label,
  onPress,
  disabled = false,
  busy = false,
  taskText,
  hint,
}: {
  readonly kind: 'primary' | 'secondary';
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  /** The words shown and spoken from the short delay until the task ends, such as "Sending code". */
  readonly taskText?: string;
  readonly hint?: string;
}) => {
  const { colors } = useTheme();
  const phase = useBusyPhase(busy);
  const late = phase === 'late' && taskText !== undefined;
  const shown = late ? taskText : label;
  // Only the control the person used speaks its task text (adr-016 decision 7).
  const [used, setUsed] = useState(false);
  useEffect(() => {
    if (!busy) setUsed(false);
  }, [busy]);
  const spoken = busyAnnouncement(label, late ? taskText : undefined);
  useAnnounce(late && used ? spoken : undefined);
  const primary = kind === 'primary';
  const fill = disabled ? undefined : primary ? colors.primaryFill : colors.background;
  const ink = disabled ? 'textDisabled' : primary ? 'primaryLabel' : 'textPrimary';
  return (
    <Control
      role="button"
      name={shown}
      hint={hint}
      onPress={() => {
        setUsed(true);
        onPress();
      }}
      disabled={disabled}
      busy={busy}
      busyAnnouncement={spoken}
      pressedFill={primary ? 'primaryPressed' : undefined}
      pressedOutline={primary ? 'primaryLabel' : undefined}
      radius={radius.control}
      style={[
        styles.box,
        {
          backgroundColor: fill,
          borderColor: colors.controlOutline,
          borderWidth: disabled || !primary ? 1 : 0,
          borderStyle: disabled ? 'dashed' : 'solid',
        },
      ]}
    >
      <View style={styles.content}>
        {busy ? <BusyIndicator size={20} color={ink} /> : null}
        <Text
          variant={primary ? 'labelLarge' : 'label'}
          color={ink}
          style={styles.label}
          aria-hidden
        >
          {shown}
        </Text>
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  box: { paddingVertical: space[3], paddingHorizontal: space[4], alignSelf: 'stretch' },
  // Indicator and label stay on one line while they fit and stack, centred, once they do not (adr-016 decision 10).
  content: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: space[1],
  },
  label: { textAlign: 'center', flexShrink: 1 },
});
