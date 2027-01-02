import type { ReactNode } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight, ChevronsUpDown } from './icons';
import { menuName, menuSymbols, StateLine, type TileState } from './menu-tile';
import { useFloating } from './places-bar';
import { SheetHandle, useSheetDrag } from './sheet';
import { minimumTarget, radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** What dims the screen under the menu. A tap on it closes the menu. */
export const MenuScrim = ({
  name,
  onPress,
}: {
  readonly name: string;
  readonly onPress: () => void;
}) => (
  <Pressable
    role="button"
    accessibilityLabel={name}
    onPress={onPress}
    style={[StyleSheet.absoluteFill, { backgroundColor: useTheme().colors.scrim }]}
  />
);

interface MenuProps {
  readonly workspace: string;
  /** What the name is of. */
  readonly about: string;
  readonly avatar: ReactNode;
  readonly switchName: string;
  readonly switchLabel: string;
  readonly onSwitch: () => void;
  readonly maxHeight?: number;
  readonly children: ReactNode;
}

/** What the full menu holds in either style: the workspace and the way to another, then a row for each view. */
const MenuContent = ({
  workspace,
  about,
  avatar,
  switchName,
  switchLabel,
  onSwitch,
  children,
}: Omit<MenuProps, 'maxHeight'>) => {
  const { colors } = useTheme();
  return (
    <ScrollView contentContainerStyle={styles.content} style={styles.scroll}>
      <View style={[styles.head, { borderBottomColor: colors.separator }]}>
        {avatar}
        <View style={styles.words}>
          <Text variant="headline">{workspace}</Text>
          <Text variant="subhead" color="textSecondary">
            {about}
          </Text>
        </View>
        <Control
          role="button"
          name={switchName}
          onPress={onSwitch}
          radius={space[6]}
          style={[styles.switch, { borderColor: colors.controlOutline }]}
        >
          <View style={styles.switchWords}>
            <Icon icon={ChevronsUpDown} size={16} color="textPrimary" />
            <Text variant="subhead">{switchLabel}</Text>
          </View>
        </Control>
      </View>
      {children}
    </ScrollView>
  );
};

/**
 * The full menu as a card, which floats over a floating bar. It scrolls when it is too tall. `covered` is how much of its
 * lower end lies behind the notice on that bar; what it holds keeps clear of that.
 */
export const MenuCard = ({
  maxHeight,
  covered = 0,
  ...content
}: MenuProps & { readonly covered?: number }) => (
  <View
    testID="full-menu"
    style={[
      styles.card,
      useFloating(),
      { maxHeight, paddingBottom: covered },
      covered === 0 ? undefined : styles.joined,
    ]}
  >
    <MenuContent {...content} />
  </View>
);

/**
 * The full menu as a sheet that covers a Material bar, from edge to edge. It closes by a drag of its handle too.
 * `foot`, what the bar would have held, stays in sight at its end while the rest scrolls.
 */
export const MenuSheet = ({
  maxHeight,
  edges,
  foot,
  onClose,
  ...content
}: MenuProps & {
  /** The room kept beneath and beside what it holds. */
  readonly edges: { readonly bottom: number; readonly left: number; readonly right: number };
  readonly foot?: ReactNode;
  readonly onClose: () => void;
}) => {
  const { dragged, handlers } = useSheetDrag(onClose);
  return (
    <Animated.View
      testID="full-menu"
      style={[
        styles.sheet,
        useFloating(),
        {
          maxHeight,
          paddingBottom: edges.bottom,
          paddingLeft: edges.left,
          paddingRight: edges.right,
          transform: [{ translateY: dragged }],
        },
      ]}
    >
      <SheetHandle testID="menu-handle" {...handlers} />
      <MenuContent {...content} />
      {foot}
    </Animated.View>
  );
};

/** A view the menu opens, with its state. */
export const MenuRow = ({
  symbol,
  title,
  state,
  onPress,
}: {
  readonly symbol: keyof typeof menuSymbols;
  readonly title: string;
  readonly state: TileState;
  readonly onPress: () => void;
}) => {
  return (
    <Control
      role="button"
      name={menuName(title, state)}
      onPress={onPress}
      radius={radius.control}
      style={styles.row}
    >
      <View style={styles.line}>
        <Icon icon={menuSymbols[symbol]} size={24} color="textPrimary" />
        <View style={styles.words}>
          <Text variant="headline">{title}</Text>
          <StateLine state={state} lines={1} />
        </View>
        <Icon icon={ChevronRight} size={20} color="textSecondary" />
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: radius.menu, overflow: 'hidden' },
  // A round corner here would let the page show beside the notice's own. The right one is over New chat, clear of both.
  joined: { borderBottomLeftRadius: 0 },
  sheet: {
    borderTopLeftRadius: radius.menu,
    borderTopRightRadius: radius.menu,
    overflow: 'hidden',
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { padding: space[2] },
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space[3],
    marginHorizontal: space[2],
    marginBottom: space[2],
    paddingVertical: space[2],
    borderBottomWidth: 1,
  },
  words: { flex: 1 },
  switch: { minHeight: minimumTarget, borderWidth: 1, paddingHorizontal: space[3] },
  switchWords: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  row: { paddingVertical: space[1], paddingHorizontal: space[3] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
});
