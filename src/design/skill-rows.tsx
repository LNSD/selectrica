import { Fragment, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight } from './icons';
import { LineBox } from './line-box';
import { Panel } from './panel';
import { space } from './space';
import { Text, useLineHeight } from './text';
import { useTheme } from './theme';

/** One row of `SkillRows`. */
export interface SkillRow {
  readonly name: string;
  readonly state:
    | {
        readonly kind: 'opens';
        /** What it is for, drawn on two lines at most; absent when nobody wrote it. */
        readonly description?: string | undefined;
        readonly onPress: () => void;
      }
    | { readonly kind: 'closed'; readonly reason: string }
    /** Not known yet: the name alone, with the room its description may need. */
    | { readonly kind: 'unknown' };
  /** One more thing to say of it, on the last line. */
  readonly note?: string | undefined;
}

/** Skills in one card, each with its name and what it is for. Only a row whose skill can be opened is a button. */
export const SkillRows = ({ rows }: { readonly rows: ReadonlyArray<SkillRow> }) => {
  const { colors } = useTheme();
  return (
    <Panel style={styles.card}>
      {rows.map((row, index) => (
        // By place: a row keeps its room when its skill gets the ID an earlier build did not save.
        // biome-ignore lint/suspicious/noArrayIndexKey: two skills can share a name
        <Fragment key={index}>
          {index === 0 ? null : (
            <View style={[styles.separator, { backgroundColor: colors.separator }]} />
          )}
          <Row {...row} />
        </Fragment>
      ))}
    </Panel>
  );
};

const Row = ({ name, state, note }: SkillRow) => {
  const { scale } = useWindowDimensions();
  const drawnLine = useLineHeight();
  // Once a row has held room for its description it keeps it, so nothing below moves when the words arrive.
  const [holdsRoom, setHoldsRoom] = useState(state.kind === 'unknown');
  if (state.kind === 'unknown' && !holdsRoom) setHoldsRoom(true);
  // Android draws each line on whole pixels.
  const lineHeight = Math.ceil(drawnLine('subhead') * scale) / scale;
  const room = holdsRoom ? { minHeight: descriptionLines * lineHeight } : undefined;

  const words = (
    <View style={styles.line}>
      <View style={styles.words}>
        <Text variant="headline">{name}</Text>
        <View style={room}>
          {state.kind === 'opens' && state.description !== undefined ? (
            <Text variant="subhead" color="textSecondary" numberOfLines={descriptionLines}>
              {state.description}
            </Text>
          ) : null}
          {state.kind === 'closed' ? (
            <Text variant="footnote" color="textSecondary">
              {state.reason}
            </Text>
          ) : null}
        </View>
        {note === undefined ? null : (
          <Text variant="footnote" color="textSecondary">
            {note}
          </Text>
        )}
      </View>
      {/* Its place is kept in every row, so a name wraps the same once its row opens something. */}
      <LineBox variant="headline" style={styles.end}>
        {state.kind === 'opens' ? (
          <Icon icon={ChevronRight} size={chevron} color="textSecondary" />
        ) : null}
      </LineBox>
    </View>
  );
  if (state.kind !== 'opens') return <View style={styles.row}>{words}</View>;
  return (
    <Control
      role="button"
      name={[name, state.description?.replace(/\.$/, ''), note]
        .filter((part) => part !== undefined)
        .join('. ')}
      onPress={state.onPress}
      radius={0}
      style={styles.row}
    >
      {words}
    </Control>
  );
};

const descriptionLines = 2;
const chevron = 20;

const styles = StyleSheet.create({
  // Rows reach the card's edges, so a pressed one fills it from side to side.
  card: { padding: 0, overflow: 'hidden' },
  row: { padding: space[3] },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  words: { flex: 1 },
  end: { width: chevron },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space[3] },
});
