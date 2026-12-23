import { StyleSheet, View } from 'react-native';
import { BusyIndicator, useBusyPhase } from './busy';
import { Control } from './control';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * The primary and secondary buttons of adr-016 decisions 4 and 6. Primary is the neutral primary fill with Label
 * large; secondary is the background with a control outline. Disabled loses its fill for a dashed outline. Busy keeps
 * the fill and the label with an indicator before it, then after the short delay the label becomes the task text.
 */
export const Button = ({
  kind,
  label,
  name = label,
  onPress,
  onFocusChange,
  disabled = false,
  busy = false,
  taskText,
}: {
  readonly kind: 'primary' | 'secondary';
  readonly label: string;
  /** What a screen reader says for the label, when the two differ, as for a time left. */
  readonly name?: string;
  readonly onPress: () => void;
  readonly onFocusChange?: (focused: boolean) => void;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  /** The words shown from the short delay until the task ends, such as "Sending code". */
  readonly taskText?: string;
}) => {
  const { colors } = useTheme();
  const phase = useBusyPhase(busy);
  const late = phase === 'late' && taskText !== undefined;
  const shown = late ? taskText : label;
  const primary = kind === 'primary';
  const fill = disabled ? undefined : primary ? colors.primaryFill : colors.background;
  const ink = disabled ? 'textDisabled' : primary ? 'primaryLabel' : 'textPrimary';
  return (
    <Control
      role="button"
      name={late ? taskText : name}
      onPress={onPress}
      onFocusChange={onFocusChange}
      disabled={disabled}
      busy={busy}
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
          // TalkBack says a focused control again when a text in it changes, even with a name of its own.
          importantForAccessibility={name === label ? 'auto' : 'no-hide-descendants'}
        >
          {shown}
        </Text>
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  box: { paddingVertical: space[3], paddingHorizontal: space[4], alignSelf: 'stretch' },
  // Indicator and label stay on one line while they fit and stack, centred, once they do not.
  content: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: space[1],
  },
  // Digits of one width, so a label that counts down keeps its place.
  label: { textAlign: 'center', flexShrink: 1, fontVariant: ['tabular-nums'] },
});
