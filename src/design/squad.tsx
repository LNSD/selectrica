import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight } from './icons';
import { type NoteKind, noteForm } from './note-line';
import { Panel } from './panel';
import { minimumTarget, space } from './space';
import { Text, textStyles } from './text';
import { useTheme } from './theme';

// The squads list and a squad's page (adr-016 decision 8b). Names, roles and states wrap and are never cut.

/** What is said of a squad or a member after its mark, with a time at the end. */
export interface MarkedLine {
  readonly kind: NoteKind;
  readonly text: string;
  readonly aside?: string | undefined;
}

/** The line whole, or cut to one line at the default text size when it `mayCut`; with larger text the time joins it. */
const Marked = ({
  kind,
  text,
  aside,
  mayCut = false,
}: MarkedLine & { readonly mayCut?: boolean }) => {
  const { fontScale } = useWindowDimensions();
  const cut = mayCut && fontScale <= 1;
  const whole = cut || aside === undefined ? text : `${text} · ${aside}`;
  return (
    <View style={styles.marked}>
      <View style={[styles.mark, { height: textStyles.footnote.lineHeight * fontScale }]}>
        <Icon icon={noteForm[kind].icon} size={16} scale={fontScale} color={noteForm[kind].color} />
      </View>
      <Text variant="footnote" numberOfLines={cut ? 1 : undefined} style={styles.fill}>
        {whole}
      </Text>
      {cut && aside !== undefined ? (
        <Text variant="footnote" color="textSecondary">
          {aside}
        </Text>
      ) : null}
    </View>
  );
};

/** The frame of both rows: a picture, then words beside it, over a separator that starts at the words. */
const Row = ({
  testID,
  name,
  lead,
  last,
  onPress,
  children,
}: {
  readonly testID: string;
  readonly name: string;
  readonly lead: ReactNode;
  readonly last: boolean;
  readonly onPress: (() => void) | undefined;
  readonly children: ReactNode;
}) => {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const line = (
    <View style={styles.line}>
      <View style={styles.lead}>{lead}</View>
      <View
        style={[
          styles.body,
          last ? undefined : [styles.parted, { borderBottomColor: colors.separator }],
        ]}
      >
        <View style={styles.fill}>{children}</View>
        {onPress === undefined ? null : (
          <View style={[styles.mark, { height: textStyles.headline.lineHeight * fontScale }]}>
            <Icon icon={ChevronRight} size={20} color="textSecondary" />
          </View>
        )}
      </View>
    </View>
  );
  return onPress === undefined ? (
    <View testID={testID} accessible accessibilityLabel={name} style={styles.row}>
      {line}
    </View>
  ) : (
    <Control
      testID={testID}
      role="button"
      name={name}
      onPress={onPress}
      radius={0}
      style={styles.row}
    >
      {line}
    </Control>
  );
};

/** A squad in the list, which opens its page. Its description alone is cut, at two lines. */
export const SquadRow = ({
  name,
  title,
  lead,
  description,
  about,
  state,
  last,
  onPress,
}: {
  /** The control's name: all that the row says. */
  readonly name: string;
  readonly title: string;
  readonly lead: ReactNode;
  readonly description?: string | undefined;
  /** Who leads it and how many it has. */
  readonly about: string;
  readonly state?: MarkedLine | undefined;
  readonly last: boolean;
  readonly onPress: () => void;
}) => (
  <Row testID={`squad ${title}`} name={name} lead={lead} last={last} onPress={onPress}>
    <Text variant="headline">{title}</Text>
    {description === undefined ? null : (
      <Text variant="subhead" color="textSecondary" numberOfLines={2}>
        {description}
      </Text>
    )}
    <Text variant="subhead">{about}</Text>
    {state === undefined ? null : <Marked {...state} />}
  </Row>
);

/**
 * A member of a squad. One that opens something is a button; any other is to read only. A name too long for one line
 * beside the status takes the row's width, and the status goes under it.
 */
export const MemberRow = ({
  name,
  title,
  unknown = false,
  lead,
  status,
  role,
  note,
  line,
  last,
  onPress,
}: {
  /** All that the row says. */
  readonly name: string;
  readonly title: string;
  /** Whether `title` stands for a name the app does not have. */
  readonly unknown?: boolean;
  readonly lead: ReactNode;
  readonly status?: ReactNode;
  readonly role?: { readonly text: string; readonly leads: boolean } | undefined;
  /** Why there is no more to say. */
  readonly note?: string | undefined;
  readonly line?: MarkedLine | undefined;
  readonly last: boolean;
  readonly onPress?: (() => void) | undefined;
}) => (
  <Row testID={`member ${title}`} name={name} lead={lead} last={last} onPress={onPress}>
    <View style={styles.named}>
      <Text
        variant="headline"
        color={unknown ? 'textSecondary' : 'textPrimary'}
        style={styles.words}
      >
        {title}
      </Text>
      {status}
    </View>
    {role === undefined ? null : (
      <Text variant="subhead" color={role.leads ? 'textPrimary' : 'textSecondary'}>
        {role.text}
      </Text>
    )}
    {note === undefined ? null : (
      <Text variant="subhead" color="textSecondary">
        {note}
      </Text>
    )}
    {line === undefined ? null : <Marked {...line} mayCut />}
  </Row>
);

/**
 * An issue the squad worked on. It is read, not pressed. The title takes two lines at most, and with larger text it is
 * whole and the time joins the words before it.
 */
export const WorkRow = ({
  short,
  title,
  aside,
  last,
}: {
  /** A few words over the title: a key and a state. */
  readonly short: string;
  readonly title: string;
  /** When it last changed, at the end of the short line. */
  readonly aside?: string | undefined;
  readonly last: boolean;
}) => {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const apart = fontScale <= 1;
  return (
    <View
      testID={`work ${title}`}
      accessible
      style={[
        styles.work,
        last ? undefined : [styles.parted, { borderBottomColor: colors.separator }],
      ]}
    >
      <View style={styles.short}>
        <Text variant="footnoteStrong" color="textSecondary" style={styles.fill}>
          {apart || aside === undefined ? short : `${short} · ${aside}`}
        </Text>
        {apart && aside !== undefined ? (
          <Text variant="footnote" color="textSecondary">
            {aside}
          </Text>
        ) : null}
      </View>
      <Text variant="subhead" numberOfLines={apart ? 2 : undefined}>
        {title}
      </Text>
    </View>
  );
};

/** Room for as many `WorkRow`s as `rows`, each with a title of two lines, so that what follows them stays in place. */
export const WorkRoom = ({
  rows,
  children,
}: {
  readonly rows: number;
  readonly children: ReactNode;
}) => {
  const { fontScale, scale } = useWindowDimensions();
  const { footnoteStrong, subhead } = textStyles;
  // Android draws each line of text on whole pixels, rounded up.
  const line = (height: number) => Math.ceil(height * fontScale * scale) / scale;
  const row = line(footnoteStrong.lineHeight) + 2 * line(subhead.lineHeight) + 2 * workPadding;
  const separators = (rows - 1) * StyleSheet.hairlineWidth;
  return (
    <View testID="work room" style={{ minHeight: rows * row + separators }}>
      {children}
    </View>
  );
};

const workPadding = space[2];

/** The head of a squad's page: its picture, its whole name, and who leads it. */
export const SquadHeading = ({
  title,
  lead,
  about,
}: {
  readonly title: string;
  readonly lead: ReactNode;
  readonly about: string;
}) => (
  <View style={styles.heading}>
    {lead}
    <View style={styles.fill}>
      <Text variant="heading">{title}</Text>
      <Text variant="subhead" color="textSecondary">
        {about}
      </Text>
    </View>
  </View>
);

/** How work moves in a squad, as one statement with what limits it. Nothing in it can be pressed or chosen. */
export const HandoffCard = ({
  title,
  body,
  limits,
  footer,
}: {
  readonly title: string;
  readonly body: string;
  readonly limits?: { readonly title: string; readonly items: ReadonlyArray<string> } | undefined;
  readonly footer: string;
}) => {
  return (
    <Panel style={styles.card}>
      <View>
        <Text variant="headline">{title}</Text>
        <Text variant="subhead">{body}</Text>
      </View>
      {limits === undefined ? null : (
        <View style={styles.limits}>
          <Text variant="footnoteStrong" color="textSecondary">
            {limits.title}
          </Text>
          {limits.items.map((item) => (
            <View key={item} style={styles.limit}>
              <Text variant="subhead" color="textSecondary">
                •
              </Text>
              <Text variant="subhead" style={styles.fill}>
                {item}
              </Text>
            </View>
          ))}
        </View>
      )}
      <Text variant="footnote" color="textSecondary">
        {footer}
      </Text>
    </Panel>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // Reaches past the padding of the page, so the pressed fill does too.
  row: { marginHorizontal: -space[4], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  lead: { paddingVertical: space[3] },
  body: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    minHeight: minimumTarget + space[4],
    paddingVertical: space[3],
  },
  parted: { borderBottomWidth: StyleSheet.hairlineWidth },
  named: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space[2],
  },
  words: { flexShrink: 1 },
  marked: { flexDirection: 'row', alignItems: 'flex-start', gap: space[1] },
  mark: { justifyContent: 'center' },
  // The line below it reaches the edge of the page.
  work: { marginRight: -space[4], paddingRight: space[4], paddingVertical: workPadding },
  short: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  heading: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  card: { gap: space[3], padding: space[4] },
  limits: { gap: space[1] },
  limit: { flexDirection: 'row', gap: space[2] },
});
