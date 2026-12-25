import { StyleSheet, View } from 'react-native';
import { Text } from './text';
import { useTheme } from './theme';

/** The letter of a tool whose own initial another common tool has. */
const letters: { readonly [kind: string]: string } = { codex: 'X' };

/** The letter that stands for a kind of tool, such as "C" for `claude`; empty for a kind with no name. */
export const letterOf = (kind: string) =>
  letters[kind.trim().toLowerCase()] ?? ([...kind.trim()][0] ?? '').toLocaleUpperCase().slice(0, 1);

/**
 * The tool an agent runs on, as its letter in a small outlined tile. It is the app's own drawing: no vendor's terms let
 * the app show its mark here without asking. It is hidden from a screen reader as decoration, and keeps its size at every
 * text size.
 */
export const RuntimeMark = ({ kind }: { readonly kind: string }) => {
  const { colors } = useTheme();
  return (
    <View
      testID={`runtime ${kind}`}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.tile,
        { backgroundColor: colors.background, borderColor: colors.controlOutline },
      ]}
    >
      <Text variant="caption" allowFontScaling={false}>
        {letterOf(kind)}
      </Text>
    </View>
  );
};

const side = 20;

const styles = StyleSheet.create({
  tile: {
    width: side,
    height: side,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 6,
  },
});
