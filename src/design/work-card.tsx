import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { CircleQuestionMark, Hourglass } from './icons';
import { LineBox } from './line-box';
import type { Member } from './palette';
import { Panel } from './panel';
import { PlaceholderBar } from './placeholder-bar';
import { space } from './space';
import { agentStatus } from './status';
import { Text } from './text';
import { useTheme } from './theme';

/** Whether the work goes on, waits for its turn, or stands in a way the app does not know. */
export type WorkKind = 'running' | 'waiting' | 'unknown';

export interface WorkItem {
  /** Tells the item from the others in its card. It is not shown. */
  readonly id: string;
  /** A few words over the title, such as a reference. Cut when they do not fit. */
  readonly short?: string | undefined;
  readonly title: string;
  /** One thing more under the title, such as its state and since when. */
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
            <LineBox variant="subhead">
              <Icon icon={icon} size={20} color={color} />
            </LineBox>
          </View>
          <View
            style={[
              styles.words,
              index === 0 ? undefined : [styles.next, { borderTopColor: colors.separator }],
            ]}
          >
            {short === undefined ? null : (
              <Text variant="footnoteStrong" color="textSecondary" numberOfLines={1}>
                {short}
              </Text>
            )}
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

/** A card of one piece of work while it loads, as large as the card it stands for. `label` says what loads. */
export const WorkCardLoading = ({ label }: { readonly label: string }) => {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel={label}>
      <Panel style={[styles.card, { borderLeftColor: colors.controlOutline }]}>
        <View style={styles.item}>
          <View style={styles.mark} />
          <View style={styles.words}>
            <PlaceholderBar width="40%" variant="footnoteStrong" />
            <PlaceholderBar width="80%" variant="subhead" />
            <PlaceholderBar width="30%" variant="footnote" />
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
});
