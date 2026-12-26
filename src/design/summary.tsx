import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight, CircleCheck, Clock, Info, Monitor } from './icons';
import { type NoteKind, noteForm } from './note-line';
import { Panel } from './panel';
import { minimumTarget, radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

// The summary of a group of views (adr-016 decision 8b): what is going on, in a few rows that each open what they name.

/**
 * Rows of one kind under their heading, with how many there are at its end. When it lists fewer than that, the count is a
 * button to all of them.
 */
export const SummaryGroup = ({
  title,
  count,
  all,
  children,
}: {
  readonly title: string;
  readonly count: number;
  /** The way to all of them, when some are not listed. */
  readonly all?: { readonly label: string; readonly onPress: () => void } | undefined;
  readonly children: ReactNode;
}) => (
  <View testID={`summary ${title}`}>
    <View style={styles.heading}>
      <Text variant="headline" role="heading" style={styles.fill}>
        {title}
      </Text>
      {all === undefined ? (
        <Text variant="subhead" color="textSecondary">
          {count}
        </Text>
      ) : (
        <Control
          role="button"
          name={`${all.label}, ${title}`}
          onPress={all.onPress}
          radius={radius.control}
        >
          <View style={styles.all}>
            <Text variant="label">{all.label}</Text>
            <Icon icon={ChevronRight} size={20} color="textSecondary" />
          </View>
        </Control>
      )}
    </View>
    {children}
  </View>
);

/**
 * One thing the summary names, which it opens: its picture, its name with its state at the end of the same line, and under
 * them one line about it, with a time at the end. At the default text size what does not fit on a line is cut; with larger
 * text everything wraps, and the state and the time go under what they no longer fit beside.
 */
export const SummaryRow = ({
  name,
  title,
  lead,
  state,
  line,
  last,
  onPress,
}: {
  /** The control's name: all that the row says. */
  readonly name: string;
  readonly title: string;
  readonly lead: ReactNode;
  readonly state: ReactNode;
  readonly line?:
    | { readonly kind: NoteKind; readonly text: string; readonly aside?: string | undefined }
    | undefined;
  /** The last of its group, which no line parts from what follows. */
  readonly last: boolean;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const wraps = fontScale > 1;
  const lines = wraps ? undefined : 1;
  return (
    <Control
      testID={`summary row ${title}`}
      role="button"
      name={name}
      onPress={onPress}
      radius={0}
      style={styles.row}
    >
      <View style={styles.line}>
        <View style={styles.lead}>{lead}</View>
        <View
          style={[
            styles.text,
            last ? undefined : [styles.parted, { borderBottomColor: colors.separator }],
          ]}
        >
          <View style={styles.first}>
            <View style={[styles.named, wraps ? styles.wraps : undefined]}>
              <Text variant="headline" numberOfLines={lines} style={styles.words}>
                {title}
              </Text>
              {state}
            </View>
            <Icon icon={ChevronRight} size={20} color="textSecondary" />
          </View>
          {line === undefined ? null : (
            <View style={styles.about}>
              <Icon
                icon={noteForm[line.kind].icon}
                size={16}
                scale={fontScale}
                color={noteForm[line.kind].color}
              />
              <View style={wraps ? styles.stacked : styles.beside}>
                <Text
                  variant="footnote"
                  color="textSecondary"
                  numberOfLines={lines}
                  style={wraps ? undefined : styles.fill}
                >
                  {line.text}
                </Text>
                {line.aside === undefined ? null : (
                  <Text variant="footnote" color="textSecondary">
                    {line.aside}
                  </Text>
                )}
              </View>
            </View>
          )}
        </View>
      </View>
    </Control>
  );
};

/** A computer's picture in a summary row, as large as an agent's, and square where that one is round. */
export const ComputerMark = () => {
  const { colors } = useTheme();
  return (
    <View style={[styles.computer, { backgroundColor: colors.pressed }]}>
      <Icon icon={Monitor} size={24} color="textSecondary" />
    </View>
  );
};

const noteIcon = {
  clear: { icon: CircleCheck, color: 'idle' },
  /** The same from a copy that may be out of date. */
  saved: { icon: Clock, color: 'textSecondary' },
  unsure: { icon: Info, color: 'textSecondary' },
} as const;

/** What a summary says in place of rows it has none of. */
export const SummaryNote = ({
  kind,
  title,
  body,
}: {
  readonly kind: keyof typeof noteIcon;
  readonly title: string;
  readonly body?: string | undefined;
}) => (
  <Panel style={styles.note}>
    <Icon icon={noteIcon[kind].icon} size={24} color={noteIcon[kind].color} />
    <View style={styles.fill}>
      <Text variant="headline">{title}</Text>
      {body === undefined ? null : (
        <Text variant="subhead" color="textSecondary">
          {body}
        </Text>
      )}
    </View>
  </Panel>
);

const pictureSide = 40;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: space[8] + space[2],
  },
  all: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  // Reaches past the padding of the page, so the pressed fill does too.
  row: { marginHorizontal: -space[4], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  lead: { paddingVertical: space[3] },
  // The separator starts at the name, past the picture.
  text: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
    minHeight: minimumTarget + space[4],
    paddingVertical: space[3],
  },
  parted: { borderBottomWidth: StyleSheet.hairlineWidth },
  first: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  named: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space[2],
  },
  wraps: { flexWrap: 'wrap' },
  words: { flexShrink: 1 },
  about: { flexDirection: 'row', alignItems: 'flex-start', gap: space[1] },
  beside: { flex: 1, flexDirection: 'row', gap: space[3] },
  stacked: { flex: 1 },
  computer: {
    width: pictureSide,
    height: pictureSide,
    borderRadius: radius.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  note: { flexDirection: 'row', gap: space[3], padding: space[4] },
});
