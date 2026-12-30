import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { BusyIndicator } from './busy';
import { Control } from './control';
import { Icon } from './icon';
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleMinus,
  Copy,
  Info,
  Lock,
} from './icons';
import { LineBox } from './line-box';
import { Panel } from './panel';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

// What an agent did for a reply: one line that says how the work stands, and under it, when open, a row for each step. A
// conversation draws each row by itself, so a line joins every row to the next.

/**
 * How the work of a reply stands. It opens and closes the steps under it; without `onPress` there are none to show.
 */
export const WorkLine = ({
  state,
  label,
  time,
  name,
  open,
  onPress,
}: {
  readonly state: 'working' | 'worked' | 'stopped';
  readonly label: string;
  /** How long it takes or took. */
  readonly time?: ReactNode;
  /** What the line is called, without a time that changes. */
  readonly name: string;
  readonly open: boolean;
  readonly onPress?: (() => void) | undefined;
}) => {
  const content = (
    <View style={styles.row}>
      <LineBox variant="subhead" style={styles.mark}>
        {state === 'working' ? (
          <BusyIndicator size={16} color="working" />
        ) : (
          <Icon
            icon={state === 'worked' ? CircleCheck : CircleMinus}
            size={16}
            color="textSecondary"
          />
        )}
      </LineBox>
      <Text variant="subhead" style={styles.shrinks}>
        {label}
      </Text>
      {time}
      {onPress === undefined ? null : (
        <LineBox variant="subhead">
          <Icon icon={open ? ChevronDown : ChevronRight} size={16} color="textSecondary" />
        </LineBox>
      )}
    </View>
  );
  return onPress === undefined ? (
    <View style={styles.still}>{content}</View>
  ) : (
    <Control
      role="button"
      name={name}
      onPress={onPress}
      radius={radius.control}
      style={styles.line}
    >
      {content}
    </Control>
  );
};

/** The time beside the label of a `WorkLine`, in digits of one width, so nothing moves as it counts. */
export const WorkTime = ({ text }: { readonly text: string }) => (
  <Text variant="subhead" color="textSecondary" style={styles.digits}>
    {text}
  </Text>
);

/** One step: what was done, and what to, on one line. A tap opens what it ran and gave back, in place under it. */
export const StepRow = ({
  verb,
  target,
  look = 'done',
  isCode,
  children,
  onPress,
}: {
  readonly verb: string;
  readonly target?: string | undefined;
  /** The one that runs now is marked. One whose details are kept private opens nothing. */
  readonly look?: 'current' | 'done' | 'error' | 'private';
  /** Whether what it acted on is a command, a path or the like. */
  readonly isCode: boolean;
  /** What it ran and gave back, while it is open. */
  readonly children?: ReactNode;
  readonly onPress?: (() => void) | undefined;
}) => {
  const { colors } = useTheme();
  const color = look === 'current' ? 'textPrimary' : 'textSecondary';
  const content = (
    <View style={styles.row}>
      <Text variant="subhead" color={look === 'error' ? 'textPrimary' : color}>
        {verb}
      </Text>
      <View style={styles.target}>
        {target === undefined ? null : (
          <Text
            variant={isCode ? 'code' : 'subhead'}
            color={color}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {target}
          </Text>
        )}
      </View>
      {look === 'private' ? (
        <LineBox variant="subhead">
          <Icon icon={Lock} size={16} color="textSecondary" />
        </LineBox>
      ) : null}
    </View>
  );
  return (
    <View style={styles.step}>
      <View style={styles.rail}>
        <View style={[styles.rope, { backgroundColor: colors.separator }]} />
        <LineBox variant="subhead" style={onPress === undefined ? styles.dotStill : styles.dotLine}>
          {look === 'error' ? (
            <View style={{ backgroundColor: colors.background }}>
              <Icon icon={CircleAlert} size={16} color="failed" />
            </View>
          ) : (
            <View
              testID={look === 'current' ? 'current step' : undefined}
              style={[
                styles.dot,
                look === 'current'
                  ? { borderColor: colors.working, backgroundColor: colors.background }
                  : { borderColor: colors.controlOutline, backgroundColor: colors.controlOutline },
              ]}
            />
          )}
        </LineBox>
      </View>
      <View style={styles.words}>
        {onPress === undefined ? (
          <View style={styles.still}>{content}</View>
        ) : (
          <Control
            role="button"
            name={[verb, target].filter(Boolean).join(' ')}
            onPress={onPress}
            radius={radius.control}
            style={styles.line}
          >
            {content}
          </Control>
        )}
        {children}
      </View>
    </View>
  );
};

/** What a step ran, or what it gave back, as it was written. It scrolls both ways, so a long one takes little room. */
export const StepText = ({
  title,
  text,
  cutNote,
  copyLabel,
  onCopy,
}: {
  readonly title: string;
  readonly text: string;
  /** That this is not all of it. */
  readonly cutNote?: string | undefined;
  readonly copyLabel: string;
  readonly onCopy: () => void;
}) => (
  <Panel style={styles.panel}>
    <View style={styles.panelHead}>
      <Text variant="footnote" color="textSecondary" style={styles.shrinks}>
        {title}
      </Text>
      <Control role="button" name={copyLabel} onPress={onCopy} radius={radius.control}>
        <View style={styles.copy}>
          <Icon icon={Copy} size={16} color="textSecondary" />
        </View>
      </Control>
    </View>
    <ScrollView nestedScrollEnabled style={styles.text}>
      <ScrollView horizontal contentContainerStyle={styles.textRoom}>
        <Text variant="code">{text}</Text>
      </ScrollView>
    </ScrollView>
    {cutNote === undefined ? null : (
      <View style={styles.note}>
        <LineBox variant="footnote">
          <Icon icon={Info} size={16} color="textSecondary" />
        </LineBox>
        <Text variant="footnote" color="textSecondary" style={styles.shrinks}>
          {cutNote}
        </Text>
      </View>
    )}
  </Panel>
);

/** Under the last step: that the work is done, or a word on the steps as a whole. */
export const StepsNote = ({
  kind,
  text,
}: {
  readonly kind: 'done' | 'private' | 'plain';
  readonly text: string;
}) => (
  <View style={styles.end}>
    <LineBox variant="footnote" style={styles.rail}>
      {kind === 'plain' ? null : (
        <Icon icon={kind === 'done' ? CircleCheck : Lock} size={16} color="textSecondary" />
      )}
    </LineBox>
    <Text variant="footnote" color="textSecondary" style={styles.shrinks}>
      {text}
    </Text>
  </View>
);

const mark = 16;
const dot = 8;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  mark: { width: mark, alignItems: 'center' },
  line: { alignSelf: 'stretch' },
  still: { minHeight: space[8], justifyContent: 'center' },
  shrinks: { flexShrink: 1 },
  digits: { fontVariant: ['tabular-nums'] },
  step: { flexDirection: 'row', gap: space[2] },
  rail: { width: mark, alignItems: 'center' },
  rope: { position: 'absolute', top: 0, bottom: 0, width: 1 },
  // On the middle of the row's first line, which is as tall as a finger needs.
  dotLine: { marginTop: 14 },
  // The same for a row that opens nothing, which is lower.
  dotStill: { marginTop: 6 },
  dot: { width: dot, height: dot, borderRadius: dot / 2, borderWidth: 2 },
  words: { flex: 1 },
  target: { flex: 1 },
  panel: { padding: 0, marginBottom: space[2] },
  panelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: space[3],
  },
  copy: { width: 48, alignItems: 'center' },
  text: { maxHeight: 200 },
  textRoom: { paddingHorizontal: space[3], paddingBottom: space[3] },
  note: {
    flexDirection: 'row',
    gap: space[1],
    paddingHorizontal: space[3],
    paddingBottom: space[2],
  },
  end: { flexDirection: 'row', gap: space[2], paddingVertical: space[2] },
});
