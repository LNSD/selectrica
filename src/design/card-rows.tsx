import type { LucideIcon } from 'lucide-react-native';
import { Children, Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { type AutopilotMark, autopilotMark } from './autopilot-row';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronDown, ChevronRight, ChevronUp, ExternalLink } from './icons';
import { Panel } from './panel';
import { minimumTarget, space } from './space';
import { Text, textStyles } from './text';
import { useTheme } from './theme';

/** What a tap on a row does: opens a screen, opens the phone's browser, or shows more or less in place. */
export type RowOpens = 'screen' | 'browser' | 'more' | 'less';

export const opensIcon: { readonly [O in RowOpens]: LucideIcon } = {
  screen: ChevronRight,
  browser: ExternalLink,
  more: ChevronDown,
  less: ChevronUp,
};

/** Rows in one card with a line between them. Rows bring their own space and reach its edges. */
export const RowCard = ({ children }: { readonly children: ReactNode }) => {
  const { colors } = useTheme();
  return (
    <Panel style={styles.card}>
      {Children.toArray(children).map((row, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the row inside keeps the key it was given
        <Fragment key={index}>
          {index === 0 ? null : (
            <View style={[styles.separator, { backgroundColor: colors.separator }]} />
          )}
          {row}
        </Fragment>
      ))}
    </Panel>
  );
};

interface Tap {
  readonly opens: RowOpens;
  readonly onPress: () => void;
}

const Row = ({
  name,
  tap,
  children,
}: {
  readonly name: string;
  readonly tap?: Tap | undefined;
  readonly children: ReactNode;
}) =>
  tap === undefined ? (
    <View accessible accessibilityLabel={name} style={styles.row}>
      {children}
    </View>
  ) : (
    <Control
      role={tap.opens === 'browser' ? 'link' : 'button'}
      name={name}
      onPress={tap.onPress}
      radius={0}
      style={styles.row}
    >
      <View style={styles.line}>
        <View style={styles.words}>{children}</View>
        <Icon icon={opensIcon[tap.opens]} size={20} color="textSecondary" />
      </View>
    </Control>
  );

/** The last row of a card, an action on what is above it: "Show all of it", "All 42 runs". */
export const ActionRow = ({ label, opens, onPress }: { readonly label: string } & Tap) => (
  <Row name={label} tap={{ opens, onPress }}>
    <Text variant="label">{label}</Text>
  </Row>
);

/** A short label above what it says, which opens something when given a `tap`. */
export const LabelledRow = ({
  label,
  value,
  tap,
}: {
  readonly label: string;
  readonly value: string;
  readonly tap?: Tap | undefined;
}) => (
  <Row name={`${label}, ${value}`} tap={tap}>
    <Text variant="footnote" color="textSecondary">
      {label}
    </Text>
    <Text>{value}</Text>
  </Row>
);

/** Something that happened: its mark, when and how it began, and what came of it. */
export const MarkedRow = ({
  mark,
  when,
  words,
  quiet = false,
  tap,
}: {
  readonly mark: AutopilotMark;
  readonly when: string;
  readonly words: string;
  /** Whether it matters less than the rows around it. */
  readonly quiet?: boolean;
  readonly tap?: Tap | undefined;
}) => (
  <Row name={`${words}. ${when}`} tap={tap}>
    <View style={styles.marked}>
      <View style={styles.mark}>
        <Icon icon={autopilotMark[mark].icon} size={20} color={autopilotMark[mark].color} />
      </View>
      <View style={styles.words}>
        <Text variant="footnote" color="textSecondary">
          {when}
        </Text>
        <Text variant="subhead" color={quiet ? 'textSecondary' : 'textPrimary'}>
          {words}
        </Text>
      </View>
    </View>
  </Row>
);

const styles = StyleSheet.create({
  card: { padding: 0, overflow: 'hidden' },
  separator: { height: StyleSheet.hairlineWidth },
  row: { minHeight: minimumTarget, justifyContent: 'center', padding: space[3] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  words: { flex: 1 },
  marked: { flexDirection: 'row', gap: space[2] },
  // Centred on the first two lines.
  mark: { height: textStyles.footnote.lineHeight * 2, justifyContent: 'center' },
});
