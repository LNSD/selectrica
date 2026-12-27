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
 * same line, under them its tool, its model and effort, and then what it is on or why it needs a person. A long name, tool or model is cut, so the status and the effort stay whole.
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
  readonly ref?: ComponentProps<typeof Control>['ref'];
}) => {
  const { colors } = useTheme();
  const { agent, runtime } = shown;
  const word = agentWord(agent);
  const line = lineOf(shown, now);
  const { model, effort } = setupOf(agent);
  const tool = runtime?.seen?.tool;
  const kind = runtime?.seen?.kind;
  return (
    <Control
      ref={ref}
      testID={`agent ${agent.name}`}
      role="button"
      name={agentRowName(agent.name, agentStatus[word].word, { tool, model, effort }, line)}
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
          <SetupLine tool={tool} kind={kind} model={model} effort={effort} />
          {line === undefined ? null : <NoteLine {...line} />}
        </View>
      </View>
    </Control>
  );
};

/** The tool after its mark, the model and the effort on one line, each only when it is known. */
const SetupLine = ({
  tool,
  kind,
  model,
  effort,
}: ReturnType<typeof setupOf> & {
  readonly tool: string | undefined;
  readonly kind: string | undefined;
}) => {
  if (tool === undefined && model === undefined && effort === undefined) return null;
  return (
    <View style={styles.setup}>
      {tool === undefined ? null : (
        <>
          <RuntimeMark kind={kind} />
          <Text variant="subhead" color="textSecondary" numberOfLines={1} style={styles.tool}>
            {tool}
          </Text>
        </>
      )}
      {model === undefined ? null : (
        <>
          {tool === undefined ? null : <Dot />}
          <Text variant="subhead" color="textSecondary" numberOfLines={1} style={styles.model}>
            {model}
          </Text>
        </>
      )}
      {effort === undefined ? null : (
        <>
          {tool === undefined && model === undefined ? null : <Dot />}
          {/* After a model the level alone says enough. */}
          <Text variant="subhead">{model === undefined ? effortText(effort) : effort}</Text>
        </>
      )}
    </View>
  );
};

const Dot = () => (
  <Text variant="subhead" color="textSecondary">
    ·
  </Text>
);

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
  // A long model is cut before the tool, which is cut only past half the line.
  tool: { maxWidth: '50%' },
  model: { flexShrink: 1 },
});
