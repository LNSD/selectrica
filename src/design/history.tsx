import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { type DimensionValue, StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { Circle, CircleMinus } from './icons';
import { TextAction } from './link';
import type { Member } from './palette';
import { radius, space } from './space';
import { messageKind } from './status';
import { Text, useLineHeight } from './text';
import { useTheme } from './theme';

// The history (adr-016 decision 22): a few things that are over, from top to bottom, with a mark for how each ended and
// a line from each mark to the next. A row that opens a detail is the timeline row of `timeline.tsx`.

/** How an entry ended: the kinds of a toast, and one that is neither good nor bad. */
export type HistoryKind = 'done' | 'notice' | 'warning' | 'error' | 'neutral';

export interface HistoryEntry {
  /** Tells the entry from the others in its list. It is not shown. */
  readonly id: string;
  readonly kind: HistoryKind;
  /** A few words over the title, such as a reference and an outcome. Cut when they do not fit. */
  readonly short: string;
  readonly title?: string;
  /** A few words at the right of the short line, such as a time. */
  readonly aside?: string;
  /** One thing more under the title, such as why it failed. */
  readonly detail?: string;
}

const kindMark: {
  readonly [K in HistoryKind]: { readonly icon: LucideIcon; readonly color: Member };
} = {
  done: messageKind.success,
  notice: messageKind.notice,
  warning: messageKind.warning,
  error: messageKind.error,
  neutral: { icon: CircleMinus, color: 'offline' },
};

const markSize = 20;

/** The height of the short line and of the mark's place beside it: a title's line, or the mark where that is taller. */
const useShortLineHeight = () => Math.max(markSize, useLineHeight()('subhead'));

/** The first line of a row, whose words are centred on the mark beside it. */
const ShortLine = ({ children }: { readonly children: ReactNode }) => (
  <View style={[styles.shortLine, { minHeight: useShortLineHeight() }]}>{children}</View>
);

/** One row: its mark, the line to the next mark unless it is the last, and its words. */
const Row = ({
  icon,
  color,
  last,
  children,
}: {
  readonly icon: LucideIcon;
  readonly color: Member;
  readonly last: boolean;
  readonly children: ReactNode;
}) => {
  const { colors } = useTheme();
  const height = useShortLineHeight();
  // It runs one unit under the mark at each end, because a symbol's outline sits just inside its box. Each mark is drawn
  // after the line that reaches it, so the overlap stays hidden.
  const inset = (height - markSize) / 2;
  const ends = { top: inset + markSize - 1, bottom: -inset - 1 };
  return (
    <View style={styles.row}>
      <View style={styles.mark}>
        {last ? null : (
          <View
            testID="history line"
            style={[styles.line, ends, { backgroundColor: colors.controlOutline }]}
          />
        )}
        <View style={[styles.symbol, { height }]}>
          <Icon icon={icon} size={markSize} color={color} />
        </View>
      </View>
      <View style={[styles.words, last ? undefined : styles.above]}>{children}</View>
    </View>
  );
};

/**
 * The entries in the order given. The rows are not controls. The one action, such as "Show more", stands under the
 * last row. With no entries it draws nothing, the action included: what an empty one says is the screen's.
 */
export const History = ({
  entries,
  action,
}: {
  readonly entries: ReadonlyArray<HistoryEntry>;
  readonly action?: { readonly label: string; readonly onPress: () => void };
}) =>
  entries.length === 0 ? null : (
    <View>
      {entries.map(({ id, kind, short, title, aside, detail }, index) => (
        <Row key={id} {...kindMark[kind]} last={index === entries.length - 1}>
          <ShortLine>
            <Text
              variant="footnoteStrong"
              color="textSecondary"
              numberOfLines={1}
              style={styles.short}
            >
              {short}
            </Text>
            {aside === undefined ? null : (
              <Text variant="footnote" color="textSecondary" numberOfLines={1} style={styles.aside}>
                {aside}
              </Text>
            )}
          </ShortLine>
          {title === undefined ? null : <Text variant="subhead">{title}</Text>}
          {detail === undefined ? null : <Text variant="footnote">{detail}</Text>}
        </Row>
      ))}
      {action === undefined ? null : (
        <View style={styles.action}>
          <TextAction label={action.label} onPress={action.onPress} />
        </View>
      )}
    </View>
  );

/** A bar where words will stand, as tall as their line so the rows do not move when the words arrive. */
const Bar = ({ width }: { readonly width: DimensionValue }) => {
  const { colors } = useTheme();
  return (
    <ShortLine>
      <View style={[styles.bar, { width, backgroundColor: colors.selected }]} />
    </ShortLine>
  );
};

/** The history while its entries load: `rows` rows of the same layout with no words in them. */
export const HistoryLoading = ({ rows }: { readonly rows: number }) => (
  <View>
    {Array.from({ length: rows }, (_, index) => index + 1).map((place) => (
      <Row key={place} icon={Circle} color="controlOutline" last={place === rows}>
        <Bar width="40%" />
        <Bar width="80%" />
      </Row>
    ))}
  </View>
);

/** As thick as the strokes of the marks it meets with no gap, so the column reads as one drawing. */
const lineWidth = 2;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space[3] },
  mark: { width: markSize },
  symbol: { justifyContent: 'center' },
  line: {
    position: 'absolute',
    left: (markSize - lineWidth) / 2,
    width: lineWidth,
  },
  words: { flex: 1 },
  above: { paddingBottom: space[4] },
  shortLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
  },
  // Android keeps too little room for the bold ellipsis, whose last dot then falls just outside the text's box. Shown
  // there, it stays within the gap.
  short: { flex: 1, overflow: 'visible' },
  aside: { maxWidth: '75%' },
  // The action's own padding is taken back, so its label starts where the titles do.
  action: { marginLeft: markSize + space[3] - space[1] },
  bar: { height: space[3], borderRadius: radius.tile },
});
