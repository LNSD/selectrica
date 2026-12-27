import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { BusyIndicator } from './busy';
import { Icon } from './icon';
import {
  Activity,
  Circle,
  CircleAlert,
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
  TriangleAlert,
} from './icons';
import type { Member } from './palette';
import { Panel } from './panel';
import { space } from './space';
import { stepWord } from './state-words';
import { Text, textStyles } from './text';
import { useTheme } from './theme';

// Every status, step state and message kind takes a symbol and a word as well as a colour, so none relies on colour
// alone, and failure always carries the octagon, which the accent never uses (adr-016 decision 4).

export type AgentStatus =
  | 'working'
  | 'idle'
  | 'failed'
  | 'offline'
  | 'blocked'
  | 'unknown'
  /** Tasks wait for it, and its computer is away. */
  | 'waiting';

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
  waiting: { icon: Hourglass, color: 'warning', word: 'Waiting for its computer' },
};

export type StepState = keyof typeof stepWord;

export const stepState: {
  readonly [S in StepState]: { readonly icon: LucideIcon; readonly color: Member };
} = {
  waiting: { icon: Hourglass, color: 'offline' },
  running: { icon: Circle, color: 'working' },
  passed: { icon: CircleCheck, color: 'idle' },
  failed: { icon: OctagonX, color: 'failed' },
  'not-run': { icon: CircleMinus, color: 'offline' },
  'not-encrypted': { icon: LockOpen, color: 'warning' },
  accepted: { icon: CircleCheck, color: 'idle' },
  ended: { icon: CircleAlert, color: 'warning' },
};

export type MessageKind = 'error' | 'warning' | 'not-encrypted' | 'success' | 'notice';

export const messageKind: {
  readonly [K in MessageKind]: { readonly icon: LucideIcon; readonly color: Member };
} = {
  error: { icon: OctagonX, color: 'failed' },
  warning: { icon: ClockExclamationPoint, color: 'warning' },
  // A danger, not a wait, so it takes no clock.
  'not-encrypted': { icon: TriangleAlert, color: 'warning' },
  success: { icon: CircleCheck, color: 'idle' },
  notice: { icon: Info, color: 'textSecondary' },
};

/** An agent's status: its symbol, then its word. */
export const StatusLabel = ({ status }: { readonly status: AgentStatus }) => (
  <View style={styles.status}>
    <Icon icon={agentStatus[status].icon} size={20} color={agentStatus[status].color} />
    <Text variant="subhead" style={styles.word}>
      {agentStatus[status].word}
    </Text>
  </View>
);

/** One step of a check, as `Checks` draws it. */
export interface CheckStep {
  readonly name: string;
  readonly state: StepState;
  /** One thing the step found, after its state, such as "Encrypted with HTTPS". */
  readonly fact?: string;
}

/** Whether a step has been reached, which draws the line to it solid. */
const reached = (state: StepState) => state !== 'waiting' && state !== 'not-run';

/**
 * The steps of a check in order, on a raised surface under their title (adr-016 decision 8b): each step's symbol, name
 * and state in words. A solid line leads to a step that ran and a dotted one to a step that did not. `ran` says when
 * they ran, where something newer is told beside them.
 */
export const Checks = ({
  title,
  ran,
  steps,
}: {
  readonly title: string;
  readonly ran?: string;
  readonly steps: ReadonlyArray<CheckStep>;
}) => {
  const { colors } = useTheme();
  return (
    <Panel title={title}>
      {ran === undefined ? null : (
        <Text variant="footnote" color="textSecondary" style={styles.ran}>
          {ran}
        </Text>
      )}
      {steps.map(({ name, state, fact }, index) => {
        const next = steps[index + 1];
        return (
          <View key={name} testID={`step ${index + 1}`} style={styles.step}>
            <View style={styles.mark}>
              <View style={styles.symbol}>
                {state === 'running' ? (
                  <BusyIndicator size={20} color="working" />
                ) : (
                  <Icon icon={stepState[state].icon} size={20} color={stepState[state].color} />
                )}
              </View>
              {next === undefined ? null : reached(next.state) ? (
                <View style={[styles.solid, { backgroundColor: colors.controlOutline }]} />
              ) : (
                <View style={styles.dotted}>
                  {dots.map((dot) => (
                    <View
                      key={dot}
                      style={[styles.dot, { backgroundColor: colors.controlOutline }]}
                    />
                  ))}
                </View>
              )}
            </View>
            <View style={[styles.word, next === undefined ? undefined : styles.above]}>
              <Text variant="headline">{name}</Text>
              <Text variant="subhead" color="textSecondary">
                {fact === undefined ? stepWord[state] : `${stepWord[state]}. ${fact}`}
              </Text>
            </View>
          </View>
        );
      })}
    </Panel>
  );
};

const dots = ['first', 'second', 'third', 'fourth'] as const;

const styles = StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  ran: { marginBottom: space[2] },
  step: { flexDirection: 'row', gap: space[3] },
  // The symbol is centred on the name's line; the line to the next symbol fills the height the words take.
  mark: { alignItems: 'center' },
  symbol: { height: textStyles.headline.lineHeight, justifyContent: 'center' },
  solid: { flex: 1, width: 1 },
  dotted: { flex: 1, justifyContent: 'space-evenly' },
  dot: { width: 2, height: 2, borderRadius: 1 },
  above: { paddingBottom: space[3] },
  word: { flexShrink: 1 },
});
