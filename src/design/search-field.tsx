import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Icon } from './icon';
import { RemoveButton } from './icon-button';
import { Search } from './icons';
import { minimumTarget, radius, space } from './space';
import { useTextStyles } from './text';
import { useTheme } from './theme';

/**
 * Where a person types what to look for, at the top of a page of its own: one line with its symbol, and while there is
 * something to clear the control that does. It keeps its own text and only tells of it.
 */
export const SearchField = ({
  label,
  clearLabel,
  onChangeText,
  onClear,
  autoFocus = true,
}: {
  /** What a screen reader calls it. It also stands in the empty field. */
  readonly label: string;
  readonly clearLabel: string;
  readonly onChangeText: (text: string) => void;
  /** Undefined while there is nothing to clear. */
  readonly onClear: (() => void) | undefined;
  /** Whether it opens with the keyboard. */
  readonly autoFocus?: boolean;
}) => {
  const { colors } = useTheme();
  const { body } = useTextStyles();
  const [editing, setEditing] = useState(false);
  return (
    <View
      style={[styles.box, { backgroundColor: colors.field, borderColor: colors.controlOutline }]}
    >
      {editing ? (
        // Over the outline, so that the thicker one moves nothing.
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.ring, { borderColor: colors.controlOutline }]}
        />
      ) : null}
      <Icon icon={Search} size={20} color="textSecondary" />
      <TextInput
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={colors.textSecondary}
        onChangeText={onChangeText}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        disableFullscreenUI
        style={[body, styles.input, { color: colors.textPrimary }]}
      />
      {onClear === undefined ? null : <RemoveButton name={clearLabel} onPress={onClear} />}
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: minimumTarget + 2,
    paddingLeft: space[3],
    borderWidth: 1,
    borderRadius: radius.control,
  },
  ring: { margin: -1, borderWidth: 2, borderRadius: radius.control },
  input: {
    flex: 1,
    minHeight: minimumTarget,
    paddingHorizontal: space[2],
    paddingVertical: space[2],
  },
});
