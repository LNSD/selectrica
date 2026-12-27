import { Image, StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { SquareTerminal } from './icons';
import { useTheme } from './theme';
import { toolLogos } from './tool-logos';

/** The side of the circle before a row's title. */
const side = 40;

/**
 * Stands for the tool an agent runs on, always beside the tool's name: `inline` before a word, `row` in a circle before a
 * title. It is the tool's logo when the app has one for its `kind`, and one neutral symbol for every other tool.
 */
export const RuntimeMark = ({
  kind,
  size = 'inline',
}: {
  /** The server's word for the kind of tool, when it gave one. */
  readonly kind: string | undefined;
  readonly size?: 'inline' | 'row';
}) => {
  const { colors } = useTheme();
  const inRow = size === 'row';
  const across = inRow ? 24 : 16;
  const logo = kind === undefined ? undefined : toolLogos.get(kind);
  return (
    <View
      testID="runtime-mark"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={inRow ? [styles.circle, { backgroundColor: colors.pressed }] : undefined}
    >
      {logo === undefined ? (
        <Icon icon={SquareTerminal} size={across} color="textSecondary" />
      ) : (
        <Image
          source={logo.source}
          resizeMode="contain"
          fadeDuration={0}
          style={[
            { width: across, height: across },
            logo.tinted ? { tintColor: colors.textPrimary } : undefined,
          ]}
        />
      )}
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
