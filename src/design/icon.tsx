import type { LucideIcon } from 'lucide-react-native';
import { useWindowDimensions, View } from 'react-native';
import type { Member } from './palette';
import { useTheme } from './theme';

// Icons from Lucide (ISC, with the MIT notice for its Feather-derived icons; adr-016 decision 5). They scale with the
// text beside them, and every stroke stays 2 units at 16, 20 and 24.

export type IconSize = 16 | 20 | 24;

/** An icon's drawn size for its nominal size and the phone's text scale, never below the nominal size. */
export const scaledIcon = (size: IconSize, fontScale: number) => size * Math.max(1, fontScale);

export const Icon = ({
  icon: Glyph,
  size,
  color,
  label,
}: {
  readonly icon: LucideIcon;
  readonly size: IconSize;
  readonly color: Member;
  /** The icon's name for a screen reader. Without one, it is decorative and hidden. */
  readonly label?: string;
}) => {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const drawn = scaledIcon(size, fontScale);
  return (
    <View
      accessible={label !== undefined}
      role={label === undefined ? undefined : 'img'}
      accessibilityLabel={label}
      importantForAccessibility={label === undefined ? 'no-hide-descendants' : 'yes'}
      accessibilityElementsHidden={label === undefined}
    >
      <Glyph size={drawn} color={colors[color]} strokeWidth={2} absoluteStrokeWidth />
    </View>
  );
};
