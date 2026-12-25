import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { type ComputerState, computerState } from './computer-card';
import { Icon } from './icon';
import { CircleAlert, Lock, LockOpen, Server, Smartphone, Tag, User, Wifi } from './icons';
import { Panel } from './panel';
import { space } from './space';
import { Text } from './text';

/** What a tile can be about, each with its symbol. The symbol repeats the label, so it takes no status colour. */
const tileIcon = {
  encrypted: Lock,
  'not-encrypted': LockOpen,
  server: Server,
  failure: CircleAlert,
  network: Wifi,
  app: Smartphone,
  version: Tag,
  owner: User,
} as const satisfies { readonly [subject: string]: LucideIcon };

/** One fact: what it is about, the fact in a word or two, and one line more. A screen reader reads it as one. */
export const FactTile = ({
  about,
  label,
  value,
  detail,
}: {
  readonly about: keyof typeof tileIcon;
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
}) => {
  const { fontScale } = useWindowDimensions();
  return (
    <Panel style={[styles.tile, { flexBasis: leastWidth * fontScale }]}>
      <View
        accessible
        accessibilityLabel={[label, value, detail].filter((part) => part !== undefined).join(', ')}
      >
        <Icon icon={tileIcon[about]} size={20} color="textSecondary" />
        <Text variant="footnote" color="textSecondary" style={styles.label}>
          {label}
        </Text>
        <Text variant="headline">{value}</Text>
        {detail === undefined ? null : (
          <Text variant="footnote" color="textSecondary">
            {detail}
          </Text>
        )}
      </View>
    </Panel>
  );
};

/** How many computers are in one state: its mark and word, then the number, as one element. */
export const CountTile = ({
  state,
  count,
}: {
  readonly state: ComputerState;
  readonly count: number;
}) => {
  const { fontScale } = useWindowDimensions();
  const { icon, color, word } = computerState[state];
  return (
    <Panel style={[styles.tile, { flexBasis: leastWidth * fontScale }]}>
      <View accessible accessibilityLabel={`${word}, ${count}`}>
        <View style={styles.state}>
          <Icon icon={icon} size={20} color={color} />
          <Text variant="subhead" color="textSecondary">
            {word}
          </Text>
        </View>
        <Text variant="heading">{count}</Text>
      </View>
    </Panel>
  );
};

/** Tiles side by side while each has room for its words, and one under another where it has not. */
export const FactTiles = ({ children }: { readonly children: ReactNode }) => (
  <View style={styles.tiles}>{children}</View>
);

/** The least width of a tile at the default text size: two fit side by side from 360 wide, and one at 320. */
const leastWidth = 148;

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  tile: { flexGrow: 1, flexShrink: 1 },
  label: { marginTop: space[1] },
  state: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
