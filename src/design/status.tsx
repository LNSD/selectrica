import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { BusyIndicator } from './busy';
import { Icon } from './icon';
import {
  Activity,
  Circle,
  CircleCheck,
  CircleMinus,
  CirclePause,
  CircleQuestionMark,
  ClockExclamationPoint,
  CloudOff,
  Hourglass,
  Info,
  LockOpen,
  OctagonX,
} from './icons';
import type { Member } from './palette';
import { space } from './space';
import { Text } from './text';

// Every status, step state and message kind takes a symbol and a word as well as a colour, so none relies on colour
// alone, and failure always carries the octagon, which the accent never uses (adr-016 decision 4).

export type AgentStatus = 'working' | 'idle' | 'failed' | 'offline' | 'blocked' | 'unknown';

export const agentStatus: {
  readonly [S in AgentStatus]: {
    readonly icon: LucideIcon;
    readonly color: Member;
    readonly word: string;
  };
} = {
  working: { icon: Activity, color: 'working', word: 'Working' },
  idle: { icon: Circle, color: 'idle', word: 'Idle' },
  failed: { icon: OctagonX, color: 'failed', word: 'Failed' },
  offline: { icon: CloudOff, color: 'offline', word: 'Offline' },
  blocked: { icon: CirclePause, color: 'warning', word: 'Blocked' },
  unknown: { icon: CircleQuestionMark, color: 'offline', word: 'Unknown' },
};

export type StepState = 'waiting' | 'running' | 'passed' | 'failed' | 'not-run' | 'not-encrypted';

export const stepState: {
  readonly [S in StepState]: {
    readonly icon: LucideIcon;
    readonly color: Member;
    readonly word: string;
  };
} = {
  waiting: { icon: Hourglass, color: 'offline', word: 'Waiting' },
  running: { icon: Circle, color: 'working', word: 'Running' },
  passed: { icon: CircleCheck, color: 'idle', word: 'Passed' },
  failed: { icon: OctagonX, color: 'failed', word: 'Failed' },
  'not-run': { icon: CircleMinus, color: 'offline', word: 'Not run' },
  'not-encrypted': { icon: LockOpen, color: 'warning', word: 'Not encrypted' },
};

export type MessageKind = 'error' | 'warning' | 'notice';

export const messageKind: {
  readonly [K in MessageKind]: { readonly icon: LucideIcon; readonly color: Member };
} = {
  error: { icon: OctagonX, color: 'failed' },
  warning: { icon: ClockExclamationPoint, color: 'warning' },
  notice: { icon: Info, color: 'textSecondary' },
};

/** An agent's status: its symbol, then its word, on its own line under the row title (adr-016 decision 8b). */
export const StatusLabel = ({ status }: { readonly status: AgentStatus }) => (
  <View style={styles.status}>
    <Icon icon={agentStatus[status].icon} size={20} color={agentStatus[status].color} />
    <Text variant="subhead" style={styles.word}>
      {agentStatus[status].word}
    </Text>
  </View>
);

/** One step of a step indicator, read as "Step n of N, name, state" (adr-016 decision 8b). */
export const Step = ({
  index,
  count,
  name,
  state,
}: {
  readonly index: number;
  readonly count: number;
  readonly name: string;
  readonly state: StepState;
}) => (
  <View
    accessible
    accessibilityLabel={`Step ${index} of ${count}, ${name}, ${stepState[state].word}`}
    accessibilityLiveRegion="polite"
    style={styles.step}
  >
    {state === 'running' ? (
      <BusyIndicator size={20} color="working" />
    ) : (
      <Icon icon={stepState[state].icon} size={20} color={stepState[state].color} />
    )}
    <View style={styles.word}>
      <Text variant="caption" color="textSecondary">{`Step ${index} of ${count}`}</Text>
      <Text variant="headline">{name}</Text>
      <Text variant="subhead">{stepState[state].word}</Text>
    </View>
  </View>
);

const styles = StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', gap: space[1], marginTop: space[1] },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  word: { flexShrink: 1 },
});
