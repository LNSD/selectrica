import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from '../../design/control';
import { Icon } from '../../design/icon';
import { ChevronRight } from '../../design/icons';
import { type NoteKind, NoteLine } from '../../design/note-line';
import { RuntimeMark } from '../../design/runtime-mark';
import { space } from '../../design/space';
import { agentStatus, StatusLabel } from '../../design/status';
import { Text } from '../../design/text';
import { useTheme } from '../../design/theme';
import { AgentAvatar } from './avatar';
import { setupOf } from './details';
import { agentRowName, effortText } from './messages';
import type { AgentNow } from './standing';
import { agentWord } from './word';
import { reasonLine, workingLine } from './work-messages';

/** A row's third line: what the agent is on, or why it needs a person; none when there is nothing to say. */
export const lineOf = ({ standing, work, saved }: AgentNow, now: number) => {
  if (standing.group === 'attention')
    return { kind: 'warning', ...reasonLine(standing.reason, work, now, saved) } as const;
  const line = standing.group === 'idle' || !work ? undefined : workingLine(work, now, saved);
  const kind: NoteKind = saved ? 'saved' : 'working';
  return line && { kind, ...line };
};

/**
 * One agent, which opens its detail: its avatar, then its name with its status as a symbol and a word at the end of the
 * same line, under them the mark of its tool, its model and effort, and then what it is on or why it needs a person. A long name or model is cut, so the status and the effort stay whole.
 * An agent with nothing to say on a line does without it.
 */
export const AgentRow = ({
  shown,
  now,
  last,
  onPress,
  ref,
}: {
  readonly shown: AgentNow;
  readonly now: number;
  /** The last of its group, which no line parts from the next heading. */
  readonly last: boolean;
  readonly onPress: () => void;
  readonly ref: ComponentProps<typeof Control>['ref'];
}) => {
  const { colors } = useTheme();
  const { agent, runtime } = shown;
  const word = agentWord(agent);
  const line = lineOf(shown, now);
  const { model, effort } = setupOf(agent);
  return (
    <Control
      ref={ref}
      testID={`agent ${agent.name}`}
      role="button"
      name={agentRowName(agent.name, agentStatus[word].word, { model, effort }, line)}
      onPress={onPress}
      radius={0}
      style={styles.row}
    >
      <View style={styles.line}>
        <View style={styles.avatar}>
          <AgentAvatar agent={agent} size="row" />
        </View>
        <View
          style={[
            styles.text,
            last ? undefined : [styles.parted, { borderBottomColor: colors.separator }],
          ]}
        >
          <View style={styles.first}>
            <Text variant="headline" numberOfLines={1} style={styles.name}>
              {agent.name}
            </Text>
            <StatusLabel status={word} />
            <Icon icon={ChevronRight} size={20} color="textSecondary" />
          </View>
          <SetupLine model={model} effort={effort} kind={runtime?.seen?.kind} />
          {line === undefined ? null : <NoteLine {...line} />}
        </View>
      </View>
    </Control>
  );
};

/** The mark of the tool, the model and the effort on one line, or nothing for an agent with neither of the last two. */
const SetupLine = ({
  model,
  effort,
  kind,
}: ReturnType<typeof setupOf> & { readonly kind: string | undefined }) => {
  if (model === undefined && effort === undefined) return null;
  const mark = kind === undefined ? null : <RuntimeMark kind={kind} />;
  if (model === undefined)
    return (
      <View style={styles.setup}>
        {mark}
        <Text variant="subhead">{effortText(effort ?? '')}</Text>
      </View>
    );
  return (
    <View style={styles.setup}>
      {mark}
      <Text variant="subhead" color="textSecondary" numberOfLines={1} style={styles.model}>
        {model}
      </Text>
      {effort === undefined ? null : (
        <>
          <Text variant="subhead" color="textSecondary">
            ·
          </Text>
          <Text variant="subhead">{effort}</Text>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  // Reaches the screen's edges, past the padding of the page, so the pressed fill does too.
  row: { marginHorizontal: -space[4], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  // The separator starts at the name, past the avatar. A row of one line keeps the same padding around its avatar of 40.
  text: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
    minHeight: space[12] + space[4],
    paddingVertical: space[3],
  },
  parted: { borderBottomWidth: StyleSheet.hairlineWidth },
  avatar: { paddingVertical: space[3] },
  first: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  name: { flex: 1 },
  setup: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  model: { flexShrink: 1 },
});
