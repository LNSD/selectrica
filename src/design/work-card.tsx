import type { LucideIcon } from 'lucide-react-native';
import { type DimensionValue, StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { CircleQuestionMark, Hourglass } from './icons';
import type { Member } from './palette';
import { Panel } from './panel';
import { radius, space } from './space';
import { agentStatus } from './status';
import { Text, textStyles } from './text';
import { useTheme } from './theme';

/** Whether the work goes on, waits for its turn, or stands in a way the app does not know. */
export type WorkKind = 'running' | 'waiting' | 'unknown';

export interface WorkItem {
  /** Tells the item from the others in its card. It is not shown. */
  readonly id: string;
  /** A few words over the title, such as a reference and a state. Cut when they do not fit. */
  readonly short: string;
  readonly title: string;
  /** One thing more under the title, such as since when. */
  readonly detail: string;
}

const workForm: {
  readonly [K in WorkKind]: { readonly icon: LucideIcon; readonly color: Member };
} = {
  running: agentStatus.working,
  waiting: { icon: Hourglass, color: 'offline' },
  unknown: { icon: CircleQuestionMark, color: 'offline' },
};

/** Pieces of work of one kind in one card, whose leading edge takes the kind's colour. They are read, not pressed. */
export const WorkCard = ({
  kind,
  items,
}: {
  readonly kind: WorkKind;
  readonly items: ReadonlyArray<WorkItem>;
}) => {
  const { colors } = useTheme();
  const { icon, color } = workForm[kind];
  return (
    <Panel style={[styles.card, { borderLeftColor: colors[color] }]}>
      {items.map(({ id, short, title, detail }, index) => (
        <View key={id} style={styles.item}>
          <View style={index === 0 ? undefined : styles.lower}>
            <Icon icon={icon} size={20} color={color} />
          </View>
          <View
            style={[
              styles.words,
              index === 0 ? undefined : [styles.next, { borderTopColor: colors.separator }],
            ]}
          >
            <Text variant="footnoteStrong" color="textSecondary" numberOfLines={1}>
              {short}
            </Text>
            <Text variant="subhead" numberOfLines={2}>
              {title}
            </Text>
            <Text variant="footnote" color="textSecondary">
              {detail}
            </Text>
          </View>
        </View>
      ))}
    </Panel>
  );
};

/** A bar where words will stand, as tall as their line. */
const Bar = ({ width, height }: { readonly width: DimensionValue; readonly height: number }) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.line, { height }]}>
      <View style={[styles.bar, { width, backgroundColor: colors.selected }]} />
    </View>
  );
};

/** A card of one piece of work while it loads, as large as the card it stands for. `label` says what loads. */
export const WorkCardLoading = ({ label }: { readonly label: string }) => {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel={label}>
      <Panel style={[styles.card, { borderLeftColor: colors.controlOutline }]}>
        <View style={styles.item}>
          <View style={styles.mark} />
          <View style={styles.words}>
            <Bar width="40%" height={textStyles.footnoteStrong.lineHeight} />
            <Bar width="80%" height={textStyles.subhead.lineHeight} />
            <Bar width="30%" height={textStyles.footnote.lineHeight} />
          </View>
        </View>
      </Panel>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderLeftWidth: 4, gap: space[3] },
  item: { flexDirection: 'row', gap: space[2] },
  mark: { width: 20 },
  words: { flex: 1 },
  next: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[3] },
  // As far down as the words of an item that a line parts from the one above.
  lower: { paddingTop: space[3] },
  line: { justifyContent: 'center' },
  bar: { height: space[3], borderRadius: radius.tile },
});
