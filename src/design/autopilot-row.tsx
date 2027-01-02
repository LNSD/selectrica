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
  CircleX,
  Clock,
  TriangleAlert,
} from './icons';
import { LineBox } from './line-box';
import type { Member } from './palette';
import { RoomFor } from './room-for';
import { radius, space } from './space';
import { agentStatus, messageKind } from './status';
import { Text, useTextScale } from './text';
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

/** What a row of the list starts with: one that waits for its time has a mark of its own there. */
export type AutopilotRowMark = AutopilotMark | 'scheduled';

/** The marks of the list. A failure is a crossed circle there, beside the clock and the ring of the rows around it. */
export const autopilotRowMark: {
  readonly [M in AutopilotRowMark]: { readonly icon: LucideIcon; readonly color: Member };
} = {
  ...autopilotMark,
  failed: { icon: CircleX, color: 'failed' },
  scheduled: { icon: Clock, color: 'offline' },
};

/**
 * One autopilot, read as one: its mark, its title whole however long, whether it ran since the last visit, and under it
 * how it stands and who runs it. Who runs it goes to a line of its own where both have no room on one. It opens the
 * autopilot.
 */
export const AutopilotRow = ({
  mark,
  title,
  sentence,
  spareSentence,
  who,
  isNew,
  last,
  onPress,
}: {
  readonly mark: AutopilotRowMark;
  readonly title: string;
  readonly sentence: string;
  /** What the sentence may change to with nothing new to tell, which the row keeps room for. */
  readonly spareSentence?: string | undefined;
  readonly who: string;
  readonly isNew: boolean;
  /** The last of its group, which no line parts from what follows. */
  readonly last: boolean;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  const textScale = useTextScale();
  const { icon, color } = autopilotRowMark[mark];
  const stateOf = (said: string) => (
    <View style={[styles.state, { columnGap: space[1] * textScale }]}>
      <Text variant="footnote" color="textSecondary" style={styles.part}>
        {`${said} ·`}
      </Text>
      <Text variant="footnote" color="textSecondary" style={styles.part}>
        {who}
      </Text>
    </View>
  );
  return (
    <Control
      role="button"
      name={`${title}${isNew ? ', new' : ''}. ${sentence}. ${who}.`}
      testID={`autopilot ${title}`}
      onPress={onPress}
      radius={0}
      style={styles.row}
    >
      <View style={styles.line}>
        <LineBox variant="headline">
          <Icon icon={icon} size={20} color={color} />
        </LineBox>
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
          <RoomFor spare={spareSentence === undefined ? undefined : stateOf(spareSentence)}>
            {stateOf(sentence)}
          </RoomFor>
        </View>
        <LineBox variant="headline" style={styles.opens}>
          <Icon icon={ChevronRight} size={20} color="textSecondary" />
        </LineBox>
      </View>
      {last ? null : <View style={[styles.separator, { backgroundColor: colors.separator }]} />}
    </Control>
  );
};

const styles = StyleSheet.create({
  // Reaches the screen's edges, past the padding of the page, so the pressed fill does too.
  row: { marginHorizontal: -space[4], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', gap: space[3], paddingVertical: space[3] },
  opens: { alignSelf: 'center' },
  // Starts at the title, past the mark of 20 and the gap after it.
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space[8] },
  words: { flex: 1 },
  first: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  title: { flex: 1 },
  chip: { paddingHorizontal: space[2], borderRadius: radius.tile },
  state: { flexDirection: 'row', flexWrap: 'wrap' },
  part: { flexShrink: 1 },
});
