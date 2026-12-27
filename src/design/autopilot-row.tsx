import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import {
  ChevronRight,
  Circle,
  CircleCheck,
  CircleMinus,
  CirclePause,
  CircleQuestionMark,
  TriangleAlert,
} from './icons';
import type { Member } from './palette';
import { radius, space } from './space';
import { agentStatus, messageKind } from './status';
import { Text, textStyles } from './text';
import { useTheme } from './theme';

/** How an autopilot stands. The words beside the mark always say it too (adr-016 decision 4). */
export type AutopilotMark =
  'failed' | 'stopped' | 'running' | 'late' | 'ran' | 'skipped' | 'waiting' | 'paused' | 'unknown';

export const autopilotMark: {
  readonly [M in AutopilotMark]: { readonly icon: LucideIcon; readonly color: Member };
} = {
  failed: agentStatus.failed,
  stopped: { icon: TriangleAlert, color: 'warning' },
  running: agentStatus.working,
  late: messageKind.warning,
  ran: { icon: CircleCheck, color: 'idle' },
  skipped: { icon: CircleMinus, color: 'offline' },
  waiting: { icon: Circle, color: 'offline' },
  paused: { icon: CirclePause, color: 'offline' },
  unknown: { icon: CircleQuestionMark, color: 'offline' },
};

/**
 * One autopilot, read as one: its mark, its title whole however long, whether it ran since the last visit, a sentence
 * on how it stands and who runs it. It opens the autopilot.
 */
export const AutopilotRow = ({
  mark,
  title,
  sentence,
  who,
  isNew,
  last,
  onPress,
}: {
  readonly mark: AutopilotMark;
  readonly title: string;
  readonly sentence: string;
  readonly who: string;
  readonly isNew: boolean;
  /** The last of its group, which no line parts from what follows. */
  readonly last: boolean;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="button"
      name={`${title}${isNew ? ', new' : ''}. ${sentence}. ${who}.`}
      testID={`autopilot ${title}`}
      onPress={onPress}
      radius={0}
      style={[
        styles.row,
        last
          ? undefined
          : { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
      ]}
    >
      <View style={styles.line}>
        <View style={styles.mark}>
          <Icon icon={autopilotMark[mark].icon} size={20} color={autopilotMark[mark].color} />
        </View>
        <View style={styles.words}>
          <View style={styles.first}>
            <Text variant="headline" style={styles.title}>
              {title}
            </Text>
            {isNew ? (
              <View style={[styles.chip, { backgroundColor: colors.primaryFill }]}>
                <Text variant="footnote" color="primaryLabel">
                  New
                </Text>
              </View>
            ) : null}
          </View>
          <Text variant="subhead">{sentence}</Text>
          <Text variant="footnote" color="textSecondary">
            {who}
          </Text>
        </View>
        <Icon icon={ChevronRight} size={20} color="textSecondary" />
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  row: { paddingVertical: space[3], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', gap: space[3] },
  // Centred on the title's first line.
  mark: { height: textStyles.headline.lineHeight, justifyContent: 'center' },
  words: { flex: 1 },
  first: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  title: { flex: 1 },
  chip: { paddingHorizontal: space[2], borderRadius: radius.tile },
});
