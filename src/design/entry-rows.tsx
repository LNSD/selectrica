import { Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight } from './icons';
import { Panel } from './panel';
import { space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** One row of `EntryRows`. */
export interface Entry {
  readonly id: string;
  /** All the row says, as one text. */
  readonly label: string;
  /** Decoration before the title: a `NameMark`, or a picture of the same size. */
  readonly leading: ReactNode;
  readonly title: string;
  readonly below?: ReactNode;
  /** At the end of the title's line, or under it where both do not fit. */
  readonly aside: ReactNode;
  /** Opens what the row names; a row without it is to read only. */
  readonly onPress?: () => void;
}

/** Entries in one card, each with a mark, a title and a line under it, and a separator between them. */
export const EntryRows = ({ entries }: { readonly entries: ReadonlyArray<Entry> }) => {
  const { colors } = useTheme();
  return (
    <Panel style={styles.card}>
      {entries.map(({ id, label, leading, title, below, aside, onPress }, index) => {
        const row = (
          <View style={styles.line}>
            {leading}
            <View style={styles.words}>
              <View style={styles.title}>
                <Text variant="headline">{title}</Text>
                {below}
              </View>
              {aside}
            </View>
            {onPress === undefined ? null : (
              <Icon icon={ChevronRight} size={20} color="textSecondary" />
            )}
          </View>
        );
        return (
          <Fragment key={id}>
            {index === 0 ? null : (
              <View style={[styles.separator, { backgroundColor: colors.separator }]} />
            )}
            {onPress === undefined ? (
              <View accessible accessibilityLabel={label} style={styles.row}>
                {row}
              </View>
            ) : (
              <Control role="button" name={label} onPress={onPress} radius={0} style={styles.row}>
                {row}
              </Control>
            )}
          </Fragment>
        );
      })}
    </Panel>
  );
};

/** The first two letters of a name in a circle, for something with no picture. */
export const NameMark = ({ name }: { readonly name: string }) => {
  const { colors } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.mark, { backgroundColor: colors.pressed }]}
    >
      <Text variant="subhead" allowFontScaling={false}>
        {[...name.trim()].slice(0, 2).join('')}
      </Text>
    </View>
  );
};

/** The side of the mark before a title. */
const side = 40;

const styles = StyleSheet.create({
  // Rows reach the card's edges, so a pressed one fills it from side to side.
  card: { padding: 0, overflow: 'hidden' },
  row: { paddingVertical: space[3], paddingHorizontal: space[3] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  words: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space[3],
    rowGap: space[1],
  },
  title: { flexGrow: 1, flexShrink: 1 },
  // It starts at the title, past the mark.
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space[3] + side + space[3] },
  mark: {
    width: side,
    height: side,
    borderRadius: side / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
