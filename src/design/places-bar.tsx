import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { Auto, Chat, Menu, Team } from './icons';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

// The bar (adr-017 decision 1): the app's places, one of them current, and More, which opens the full menu. It is one
// component in two styles, which differ only in how it is drawn.

/** Floating over the page with round corners, or the standard Android bar, edge to edge. */
export type BarStyle = 'floating' | 'material';

const symbols = { Chats: Chat, Team, Autopilots: Auto, More: Menu } as const satisfies {
  readonly [symbol: string]: LucideIcon;
};

/** The height of the bar's items, at the default text size. */
export const barHeight = 64;

export interface BarItem {
  readonly symbol: keyof typeof symbols;
  readonly title: string;
  readonly current: boolean;
  /** How many of what it holds need a person, and the same in words; undefined with none. */
  readonly count?: { readonly number: number; readonly words: string } | undefined;
  readonly onPress: () => void;
}

const Item = ({
  symbol,
  title,
  current,
  count,
  onPress,
  material,
}: BarItem & { readonly material: boolean }) => {
  const { colors } = useTheme();
  const marked = current ? { backgroundColor: colors.selected } : undefined;
  return (
    <Control
      role="tab"
      name={count === undefined ? title : `${title}, ${count.words}`}
      selected={current}
      onPress={onPress}
      radius={material ? radius.control : radius.bar}
      style={[styles.item, material ? undefined : marked]}
    >
      <View style={styles.content}>
        {/* Kept as a view of its own: Android drew the fill of one it had left out until then with square corners. */}
        <View collapsable={false} style={material ? [styles.pill, marked] : undefined}>
          <View>
            <Icon icon={symbols[symbol]} size={24} color="textPrimary" />
            {count === undefined ? null : (
              <View style={[styles.count, { backgroundColor: colors.primaryFill }]}>
                <Text variant="caption" color="primaryLabel" allowFontScaling={false}>
                  {count.number > 99 ? '99+' : count.number}
                </Text>
              </View>
            )}
          </View>
        </View>
        <Text variant={material && current ? 'footnoteStrong' : 'caption'} numberOfLines={1}>
          {title}
        </Text>
      </View>
    </Control>
  );
};

/** What floats over a screen stands out by its outline and its shadow. */
export const useFloating = () => {
  const { colors } = useTheme();
  return {
    backgroundColor: colors.raised,
    boxShadow: `0px 0px 0px 1px ${colors.separator}, 0px 2px 12px ${colors.scrim}`,
  };
};

/** How far the phone's own bars and camera reach over the edges a Material bar runs to. */
interface Edges {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}
const noEdges: Edges = { bottom: 0, left: 0, right: 0 };

/**
 * The bar, with `cap` on it. It grows upwards, so its items stay where they are. Both styles draw the same views, so a
 * change of style builds nothing again, and a notice in the cap stays as it is.
 */
export const PlacesBar = ({
  look,
  items,
  cap,
  edges = noEdges,
  onHeight,
}: {
  readonly look: BarStyle;
  readonly items: ReadonlyArray<BarItem>;
  readonly cap?: ReactNode;
  /** What a Material bar fills beneath and beside its items. A floating one keeps clear of it by where it is placed. */
  readonly edges?: Edges;
  /** The height of the items, without the cap and the edges. */
  readonly onHeight?: (height: number) => void;
}) => {
  const { colors } = useTheme();
  const floating = useFloating();
  const material = look === 'material';
  const tab = [
    styles.tab,
    { marginLeft: edges.left + space[3], marginRight: edges.right + space[3] },
  ];
  const surface = {
    backgroundColor: colors.raised,
    boxShadow: `0px -1px 0px 0px ${colors.separator}`,
    paddingBottom: edges.bottom,
    paddingLeft: edges.left,
    paddingRight: edges.right,
  };
  return (
    <View
      testID="places-bar"
      pointerEvents="box-none"
      style={material ? undefined : [styles.bar, floating]}
    >
      <View style={material ? tab : undefined}>{cap}</View>
      <View style={material ? surface : undefined}>
        <View
          role="tablist"
          style={styles.items}
          onLayout={({ nativeEvent }) => onHeight?.(nativeEvent.layout.height)}
        >
          {items.map((item) => (
            <Item key={item.symbol} {...item} material={material} />
          ))}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  // Clips the cap to its corners.
  bar: { borderRadius: radius.bar, overflow: 'hidden' },
  tab: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
  },
  items: {
    minHeight: barHeight,
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: space[1],
    padding: space[1],
  },
  item: { flex: 1 },
  content: { alignItems: 'center' },
  pill: { width: 64, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  count: {
    position: 'absolute',
    top: -space[1],
    left: space[4],
    minWidth: space[4],
    paddingHorizontal: space[1],
    borderRadius: space[2],
    alignItems: 'center',
  },
});
