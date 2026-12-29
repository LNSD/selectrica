import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { Auto, Menu, Team } from './icons';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

// The Floating bar (adr-017 decision 1): the app's places, one of them current, and More, which opens the full menu.

const symbols = { Team, Autopilots: Auto, More: Menu } as const satisfies {
  readonly [symbol: string]: LucideIcon;
};

/** The height of the bar without its cap, at the default text size. */
export const barHeight = 64;

export interface BarItem {
  readonly symbol: keyof typeof symbols;
  readonly title: string;
  readonly current: boolean;
  /** How many of what it holds need a person, and the same in words; undefined with none. */
  readonly count?: { readonly number: number; readonly words: string } | undefined;
  readonly onPress: () => void;
}

const Item = ({ symbol, title, current, count, onPress }: BarItem) => {
  const { colors } = useTheme();
  return (
    <Control
      role="tab"
      name={count === undefined ? title : `${title}, ${count.words}`}
      selected={current}
      onPress={onPress}
      radius={radius.bar}
      style={[styles.item, current ? { backgroundColor: colors.selected } : undefined]}
    >
      <View style={styles.content}>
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
        <Text variant="caption" numberOfLines={1}>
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

/** The bar, with `cap` on it. It grows upwards, so its items stay where they are. */
export const PlacesBar = ({
  items,
  cap,
  onHeight,
}: {
  readonly items: ReadonlyArray<BarItem>;
  readonly cap?: ReactNode;
  /** The height of the bar without its cap. */
  readonly onHeight?: (height: number) => void;
}) => (
  <View testID="places-bar" style={[styles.bar, useFloating()]}>
    {cap}
    <View
      role="tablist"
      style={styles.items}
      onLayout={({ nativeEvent }) => onHeight?.(nativeEvent.layout.height)}
    >
      {items.map((item) => (
        <Item key={item.symbol} {...item} />
      ))}
    </View>
  </View>
);

const styles = StyleSheet.create({
  // Clips the cap to its corners.
  bar: { borderRadius: radius.bar, overflow: 'hidden' },
  items: {
    minHeight: barHeight,
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: space[1],
    padding: space[1],
  },
  item: { flex: 1 },
  content: { alignItems: 'center' },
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
