import type { LucideIcon } from 'lucide-react-native';
import { Children, createContext, type ReactElement, type ReactNode, useContext } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { autopilotMark } from './autopilot-row';
import { computerState } from './computer-card';
import { Control } from './control';
import { Icon } from './icon';
import { Auto, BookOpen, Bot, Monitor, Settings, Team, UsersRound } from './icons';
import { minimumTarget, radius, space } from './space';
import { messageKind } from './status';
import { Text, textStyles } from './text';
import { useTheme } from './theme';
import { type TilePlace, tileGap, tilePlaces } from './tile-layout';

const symbols = {
  agents: Bot,
  autopilots: Auto,
  runtimes: Monitor,
  settings: Settings,
  skills: BookOpen,
  squads: UsersRound,
  team: Team,
} as const satisfies {
  readonly [symbol: string]: LucideIcon;
};

/** The marks a state can start with. */
const marks = {
  offline: computerState.offline,
  attention: messageKind.warning,
  ...autopilotMark,
  /** Runs that wait, though nothing is wrong with what starts them. */
  held: autopilotMark.stopped,
} as const;

/**
 * The state of what a tile opens: its words in parts, which the tile separates, and a mark before them that they say
 * too. `unknown` keeps its place until it comes.
 */
export type TileState =
  | {
      readonly parts: readonly [string, ...ReadonlyArray<string>];
      readonly mark?: keyof typeof marks | undefined;
    }
  | 'unknown';

const PlaceContext = createContext<TilePlace>({ paired: false, beside: true });

/**
 * A menu of tiles in two columns, or in one where two have no room for their words (adr-016 decision 8b). `width` is
 * what the menu has, so the first frame is already in its final form. Each of the first `groups` tiles opens a group of
 * views and takes a whole row.
 */
export const MenuTiles = ({
  width,
  groups = 0,
  children,
}: {
  readonly width: number;
  readonly groups?: number;
  readonly children: ReactNode;
}) => {
  const { fontScale } = useWindowDimensions();
  const tiles = Children.toArray(children);
  const places = tilePlaces(tiles.length, { width, fontScale, groups });
  return (
    <View style={styles.tiles}>
      {places.map((place, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a tile is known by its place, and the tiles never reorder.
        <PlaceContext key={index} value={place}>
          {tiles[index]}
        </PlaceContext>
      ))}
    </View>
  );
};

/**
 * Tiles of a menu under the title of what they share, laid out among themselves. It takes at least one, so a title never
 * stands over nothing.
 */
export const MenuSection = ({
  title,
  width,
  children,
}: {
  readonly title: string;
  readonly width: number;
  readonly children: ReactElement | readonly [ReactElement, ...ReadonlyArray<ReactElement>];
}) => (
  <View>
    <Text variant="subhead" color="textSecondary" role="heading" style={styles.title}>
      {title}
    </Text>
    <MenuTiles width={width}>{children}</MenuTiles>
  </View>
);

/** One view a menu opens: its icon, its name and its state. The whole tile is one button. */
export const MenuTile = ({
  symbol,
  title,
  state,
  onPress,
}: {
  readonly symbol: keyof typeof symbols;
  readonly title: string;
  readonly state: TileState;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  const { paired, beside } = useContext(PlaceContext);
  return (
    <Control
      role="button"
      name={state === 'unknown' ? title : `${title}, ${state.parts.join(' · ')}`}
      onPress={onPress}
      radius={radius.control}
      style={[
        styles.tile,
        paired ? styles.half : styles.row,
        beside ? styles.wide : styles.narrow,
        { backgroundColor: colors.background, borderColor: colors.controlOutline },
      ]}
    >
      <View style={beside ? styles.beside : styles.above}>
        <View style={[styles.symbol, { backgroundColor: colors.pressed }]}>
          <Icon icon={symbols[symbol]} size={24} color="textPrimary" />
        </View>
        <View style={beside ? styles.words : undefined}>
          <Text variant="headline">{title}</Text>
          <StateLine state={state} lines={paired && !beside ? 2 : 1} />
        </View>
      </View>
    </Control>
  );
};

/** The state, with room kept for `lines` of it. It wraps between its parts first, then between the words of one. */
const StateLine = ({ state, lines }: { readonly state: TileState; readonly lines: number }) => {
  const { fontScale } = useWindowDimensions();
  // Android enlarges a large text by less than its scale, so this is never short of the lines it holds.
  const minHeight = textStyles.subhead.lineHeight * fontScale * lines;
  const { parts, mark } = state === 'unknown' ? { parts: [], mark: undefined } : state;
  return (
    <View style={[styles.state, { minHeight, columnGap: space[1] * fontScale }]}>
      {parts.map((part, index) => (
        <View key={part} style={styles.part}>
          {index > 0 || mark === undefined ? null : (
            <Icon icon={marks[mark].icon} size={16} scale={fontScale} color={marks[mark].color} />
          )}
          <Text variant="subhead" color="textSecondary" style={styles.partWords}>
            {index < parts.length - 1 ? `${part} ·` : part}
          </Text>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  title: { marginBottom: space[2] },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: tileGap },
  tile: { borderWidth: 1 },
  // Shares as a width, not as a flexBasis: the layout works a percentage basis out once and keeps it when the phone turns.
  // Under a half, so that the gap fits too, and over a third, so that three never share a row.
  half: { width: '40%', flexGrow: 1 },
  row: { width: '100%' },
  narrow: { padding: space[3], justifyContent: 'flex-start' },
  wide: { padding: space[4] },
  above: { gap: space[2] },
  beside: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  words: { flex: 1 },
  symbol: {
    width: minimumTarget,
    height: minimumTarget,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  state: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'flex-start',
  },
  part: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: space[1] },
  partWords: { flexShrink: 1 },
});
