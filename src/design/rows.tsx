import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { Check, ChevronRight } from './icons';
import { useNarrow } from './narrow';
import { PersonAvatar } from './person';
import { space } from './space';
import { type CardState, cardState, StateMark } from './status-card';
import { Text } from './text';
import { useTheme } from './theme';

// The rows of adr-016 decision 6: a Headline title with an optional line below, `space-3` by `space-4` padding, no
// radius. Rows of one list touch.

const RowText = ({ title, below }: { readonly title: string; readonly below?: ReactNode }) => (
  <View>
    <Text variant="headline">{title}</Text>
    {typeof below === 'string' ? (
      <Text variant="subhead" color="textSecondary">
        {below}
      </Text>
    ) : (
      below
    )}
  </View>
);

/**
 * One of several things a tap goes to, such as a workspace: the one shown now is selected, and takes the selected fill
 * and a trailing `check` in the accent.
 */
export const SelectableRow = ({
  name,
  title,
  subtitle,
  leading,
  selected,
  onPress,
}: {
  /** What a screen reader says: the row's words, and what a tap does. */
  readonly name: string;
  readonly title: string;
  readonly subtitle?: string;
  /** A decorative mark before the title, such as an avatar. */
  readonly leading?: ReactNode;
  readonly selected: boolean;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="button"
      name={name}
      selected={selected}
      onPress={onPress}
      radius={0}
      style={[styles.row, selected ? { backgroundColor: colors.selected } : undefined]}
    >
      <View style={styles.line}>
        {leading}
        <View style={styles.text}>
          <RowText title={title} below={subtitle} />
        </View>
        {selected ? <Icon icon={Check} size={20} color="accent" /> : null}
      </View>
    </Control>
  );
};

/** What leads a navigation row. It is decoration, and only says again what the row's words do. */
export type RowLead =
  | { readonly icon: LucideIcon }
  /** The person of this name: their picture, or their initials without one. */
  | { readonly person: string; readonly image?: string | undefined };

/** A state of the connection in one line: its mark in the state's colour, then its word. */
const StateLine = ({ state }: { readonly state: CardState }) => (
  <View style={styles.state}>
    <StateMark state={state} size={16} />
    <Text variant="subhead" color="textSecondary" style={styles.words}>
      {cardState[state].title}
    </Text>
  </View>
);

/**
 * A row that opens another screen, with a trailing `chevron-right`. `below` may be a status label. Where width is short
 * the words take all of it: a leading icon goes, and a person moves above the title.
 */
export const NavigationRow = ({
  lead,
  title,
  below,
  state,
  name,
  onPress,
}: {
  readonly lead?: RowLead;
  readonly title: string;
  readonly below?: ReactNode;
  /** A state of the connection, on the last line. */
  readonly state?: CardState | undefined;
  /** The control's name, when the row's lines are more than its title and a string. */
  readonly name?: string;
  readonly onPress: () => void;
}) => {
  const narrow = useNarrow();
  const person =
    lead !== undefined && 'person' in lead ? (
      <PersonAvatar name={lead.person} image={lead.image} />
    ) : null;
  return (
    <Control
      role="button"
      name={name ?? (typeof below === 'string' ? `${title}, ${below}` : title)}
      onPress={onPress}
      radius={0}
      style={styles.row}
    >
      <View style={styles.line}>
        {narrow ? null : person}
        {lead !== undefined && 'icon' in lead && !narrow ? (
          <Icon icon={lead.icon} size={24} color="textPrimary" />
        ) : null}
        <View style={styles.text}>
          {narrow && person !== null ? <View style={styles.above}>{person}</View> : null}
          <RowText title={title} below={below} />
          {state === undefined ? null : <StateLine state={state} />}
        </View>
        <Icon icon={ChevronRight} size={20} color="textSecondary" />
      </View>
    </Control>
  );
};

/** A label above its value, read as one; a separator follows it. */
export const DetailRow = ({ label, value }: { readonly label: string; readonly value: string }) => {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${value}`}
      style={[styles.detail, { borderBottomColor: colors.separator }]}
    >
      <Text variant="subhead" color="textSecondary">
        {label}
      </Text>
      <Text variant="body" lineBreakStrategyIOS="standard" textBreakStrategy="simple">
        {value}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { paddingVertical: space[3], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  text: { flex: 1 },
  above: { marginBottom: space[2] },
  state: { flexDirection: 'row', alignItems: 'center', gap: space[1], marginTop: space[1] },
  words: { flexShrink: 1 },
  detail: { paddingVertical: space[3], gap: space[1], borderBottomWidth: StyleSheet.hairlineWidth },
});
