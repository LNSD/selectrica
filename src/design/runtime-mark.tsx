import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { SquareTerminal } from './icons';
import { useTheme } from './theme';

/** The side of the circle before a row's title. */
const side = 40;

/**
 * Stands for the tool an agent runs on, the same for every tool, always beside the tool's name: `inline` before a word,
 * `row` in a circle before a title. No vendor's own logo is drawn: Anthropic (anthropic.com/legal/trademark-guidelines),
 * OpenAI (openai.com/brand) and GitHub (brand.github.com) ask for permission first, and the others' terms do not clearly
 * allow it.
 */
export const RuntimeMark = ({ size = 'inline' }: { readonly size?: 'inline' | 'row' }) => {
  const { colors } = useTheme();
  const inRow = size === 'row';
  return (
    <View
      testID="runtime-mark"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={inRow ? [styles.circle, { backgroundColor: colors.pressed }] : undefined}
    >
      <Icon icon={SquareTerminal} size={inRow ? 24 : 16} color="textSecondary" />
    </View>
  );
};

const styles = StyleSheet.create({
  circle: {
    width: side,
    height: side,
    borderRadius: side / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
