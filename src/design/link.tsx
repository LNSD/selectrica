import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ExternalLink } from './icons';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** A link that opens outside the app: underlined Label and a trailing `external-link`, which its name says in words. */
export const Link = ({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) => (
  <Control
    role="link"
    name={`${label}, opens outside the app`}
    onPress={onPress}
    radius={radius.control}
    style={styles.box}
  >
    <View style={styles.line}>
      <Text variant="label" style={[styles.underline, styles.label]}>
        {label}
      </Text>
      <Icon icon={ExternalLink} size={16} color="textPrimary" />
    </View>
  </Control>
);

/**
 * An action as an underlined word, for one that is less than the screen's button, such as "Change" beside a value.
 * Disabled trades the underline for a dashed outline, drawn over the box so the word does not move.
 */
export const TextAction = ({
  label,
  name = label,
  onPress,
  disabled = false,
}: {
  readonly label: string;
  /** What a screen reader says for the label, when the two differ, as for a time left. */
  readonly name?: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="button"
      name={name}
      onPress={onPress}
      disabled={disabled}
      radius={radius.control}
      style={styles.box}
    >
      {disabled ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.disabled, { borderColor: colors.controlOutline }]}
        />
      ) : null}
      <Text
        variant="label"
        color={disabled ? 'textDisabled' : 'textPrimary'}
        style={[styles.digits, disabled ? undefined : styles.underline]}
        // TalkBack says a focused control again when a text in it changes, even with a name of its own.
        importantForAccessibility={name === label ? 'auto' : 'no-hide-descendants'}
      >
        {label}
      </Text>
    </Control>
  );
};

const styles = StyleSheet.create({
  // Never wider than the screen's column, so a long label wraps and leaves room for the icon after it.
  box: { alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: space[1] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  label: { flexShrink: 1 },
  // Digits of one width, so a label that counts down keeps its place.
  digits: { fontVariant: ['tabular-nums'] },
  disabled: { borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.control },
  underline: { textDecorationLine: 'underline' },
});
