import type { LucideIcon } from 'lucide-react-native';
import type { Member } from './palette';
import { useTheme } from './theme';

// Icons from Lucide (ISC, with the MIT notice for its Feather-derived icons; adr-016 decision 5). Every stroke stays
// 2 units at 16, 20 and 24.

export type IconSize = 16 | 20 | 24;

export const Icon = ({
  icon: Glyph,
  size,
  scale = 1,
  color,
}: {
  readonly icon: LucideIcon;
  readonly size: IconSize;
  /** The phone's text scale, for a mark that grows with the words it stands before. */
  readonly scale?: number;
  readonly color: Member;
}) => {
  const { colors } = useTheme();
  return <Glyph size={size * scale} color={colors[color]} strokeWidth={2} absoluteStrokeWidth />;
};
