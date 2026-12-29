import { StyleSheet, View } from 'react-native';
import { DurationBar } from './duration-bar';
import { Icon } from './icon';
import { CopyButton } from './icon-button';
import { LineBox } from './line-box';
import { type Outcome, outcomeForm } from './outcome';
import { Panel } from './panel';
import { space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

// The parts of one request's detail (adr-016 decision 8b): how it ended, then each time it was tried.

/** How one thing ended and when, with the edge and symbol of its outcome. Without an outcome it only happened. */
export const OutcomeCard = ({
  outcome,
  words,
  when,
}: {
  readonly outcome?: Outcome;
  readonly words: string;
  readonly when: string;
}) => {
  const { colors } = useTheme();
  const form = outcome === undefined ? undefined : outcomeForm[outcome];
  return (
    <Panel
      style={
        form === undefined ? undefined : [styles.edge, { borderLeftColor: colors[form.color] }]
      }
    >
      <View accessible accessibilityLabel={`${words}, ${when}`} style={styles.outcome}>
        {form === undefined ? null : (
          <LineBox variant="headline">
            <Icon icon={form.icon} size={24} color={form.color} />
          </LineBox>
        )}
        <View style={styles.words}>
          <Text variant="headline">{words}</Text>
          <Text variant="subhead" color="textSecondary">
            {when}
          </Text>
        </View>
      </View>
    </Panel>
  );
};

export interface ShownTry {
  /** Such as "Try 1". */
  readonly name: string;
  /** What came back, such as "Status 503" or "No answer". */
  readonly answer: string;
  readonly outcome: Outcome;
  /** The part of one try's limit it took, from 0 to 1. */
  readonly share: number;
  /** When it was sent and how long it took, in words. */
  readonly timing: string;
  readonly id: string;
}

/** Each try of a request in order, with its duration against the limit and the ID that finds it in the server's log. */
export const Tries = ({
  title,
  tries,
  idLabel,
  copyName,
  onCopy,
  note,
}: {
  readonly title: string;
  readonly tries: ReadonlyArray<ShownTry>;
  readonly idLabel: string;
  /** The copy button's name for one try. */
  readonly copyName: (name: string) => string;
  readonly onCopy: (id: string) => void;
  readonly note: string;
}) => {
  const { colors } = useTheme();
  return (
    <Panel title={title}>
      {tries.map(({ name, answer, outcome, share, timing, id }) => (
        <View key={id} style={[styles.try, { borderBottomColor: colors.separator }]}>
          <View accessible accessibilityLabel={`${name}, ${answer}. ${timing}`} style={styles.told}>
            <View style={styles.top}>
              <Text variant="headline">{name}</Text>
              <Text variant="subhead">{answer}</Text>
            </View>
            <DurationBar share={share} outcome={outcome} />
            <Text variant="footnote" color="textSecondary">
              {timing}
            </Text>
          </View>
          <View style={styles.id}>
            <View style={styles.words}>
              <Text variant="footnote" color="textSecondary">
                {idLabel}
              </Text>
              <Text variant="subhead" lineBreakStrategyIOS="standard" textBreakStrategy="simple">
                {id}
              </Text>
            </View>
            <CopyButton name={copyName(name)} onPress={() => onCopy(id)} />
          </View>
        </View>
      ))}
      <Text variant="footnote" color="textSecondary">
        {note}
      </Text>
    </Panel>
  );
};

const styles = StyleSheet.create({
  edge: { borderLeftWidth: 4 },
  outcome: { flexDirection: 'row', gap: space[2] },
  words: { flex: 1 },
  try: { paddingBottom: space[2], marginBottom: space[3], borderBottomWidth: 1 },
  told: { gap: space[1] },
  top: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: space[3],
  },
  id: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: space[1] },
});
