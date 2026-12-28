import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { Check, ChevronRight, ChevronsUpDown } from './icons';
import { menuName, menuSymbols, StateLine, type TileState } from './menu-tile';
import { useFloating } from './places-bar';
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

/** The full menu's card: the workspace and the way to another, then a row for each view. It scrolls when it is too tall. */
export const MenuCard = ({
  workspace,
  about,
  avatar,
  switchName,
  switchLabel,
  onSwitch,
  maxHeight,
  children,
}: {
  readonly workspace: string;
  /** What the name is of. */
  readonly about: string;
  readonly avatar: ReactNode;
  readonly switchName: string;
  readonly switchLabel: string;
  readonly onSwitch: () => void;
  readonly maxHeight?: number;
  readonly children: ReactNode;
}) => {
  const { colors } = useTheme();
  return (
    <View testID="full-menu" style={[styles.card, useFloating(), { maxHeight }]}>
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
    </View>
  );
};

/** A view the menu opens, with its state. The one shown now is selected and has a check; the others a chevron. */
export const MenuRow = ({
  symbol,
  title,
  state,
  current = false,
  onPress,
}: {
  readonly symbol: keyof typeof menuSymbols;
  readonly title: string;
  readonly state: TileState;
  readonly current?: boolean;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="button"
      name={menuName(title, state)}
      selected={current}
      onPress={onPress}
      radius={radius.control}
      style={[styles.row, current ? { backgroundColor: colors.selected } : undefined]}
    >
      <View style={styles.line}>
        <Icon icon={menuSymbols[symbol]} size={24} color="textPrimary" />
        <View style={styles.words}>
          <Text variant="headline">{title}</Text>
          <StateLine state={state} lines={1} />
        </View>
        <Icon
          icon={current ? Check : ChevronRight}
          size={20}
          color={current ? 'accent' : 'textSecondary'}
        />
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: radius.menu, overflow: 'hidden' },
  scroll: { flexGrow: 0 },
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
