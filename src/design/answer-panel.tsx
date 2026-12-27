import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { type AutopilotMark, autopilotMark } from './autopilot-row';
import { ActionRow, opensIcon, RowCard, type RowOpens } from './card-rows';
import { Control } from './control';
import { Icon } from './icon';
import { Clock, TriangleAlert } from './icons';
import type { Member } from './palette';
import { radius, space } from './space';
import { Text, textStyles } from './text';
import { useTheme } from './theme';

/** The mark of an answer: how an autopilot stands, a time to come, or one that is held back. */
export type AnswerMark = AutopilotMark | 'next' | 'held';

export const answerMark: {
  readonly [M in AnswerMark]: { readonly icon: LucideIcon; readonly color: Member };
} = {
  ...autopilotMark,
  next: { icon: Clock, color: 'textSecondary' },
  held: { icon: TriangleAlert, color: 'warning' },
};

/** One question the panel answers: what it is about, the answer in a few words, and what more there is to say. */
export interface Answer {
  readonly label: string;
  readonly mark: AnswerMark;
  readonly title: string;
  readonly note?: string | undefined;
  readonly body?: string | undefined;
  /** The one way on from it. */
  readonly way?:
    | {
        readonly label: string;
        readonly opens: Extract<RowOpens, 'screen' | 'browser'>;
        readonly onPress: () => void;
      }
    | undefined;
  /** A row under it that opens all of what it is the latest of. */
  readonly all?: { readonly label: string; readonly onPress: () => void } | undefined;
}

/** The questions a page is opened with, each answered under its label, in one card. */
export const AnswerPanel = ({ answers }: { readonly answers: ReadonlyArray<Answer> }) => (
  <RowCard>
    {answers.flatMap(({ all, ...answer }) => [
      <AnswerPart key={answer.label} {...answer} />,
      ...(all === undefined
        ? []
        : [<ActionRow key={`all ${answer.label}`} {...all} opens="screen" />]),
    ])}
  </RowCard>
);

const AnswerPart = ({ label, mark, title, note, body, way }: Omit<Answer, 'all'>) => {
  const { colors } = useTheme();
  return (
    <View style={styles.answer} testID={`answer ${label}`}>
      <Text variant="caption" color="textSecondary" style={styles.label}>
        {label}
      </Text>
      <View style={styles.line}>
        <View style={styles.mark}>
          <Icon icon={answerMark[mark].icon} size={20} color={answerMark[mark].color} />
        </View>
        <View style={styles.words}>
          <Text variant="headline">{title}</Text>
          {note === undefined ? null : (
            <Text variant="footnote" color="textSecondary">
              {note}
            </Text>
          )}
          {body === undefined ? null : <Text variant="subhead">{body}</Text>}
          {way === undefined ? null : (
            <Control
              role={way.opens === 'browser' ? 'link' : 'button'}
              name={way.label}
              onPress={way.onPress}
              radius={radius.control}
              style={[styles.way, { borderColor: colors.controlOutline }]}
            >
              <View style={styles.wayLine}>
                <Text variant="label" style={styles.words}>
                  {way.label}
                </Text>
                <Icon icon={opensIcon[way.opens]} size={20} color="textSecondary" />
              </View>
            </Control>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  answer: { padding: space[3] },
  label: { textTransform: 'uppercase' },
  line: { flexDirection: 'row', gap: space[2] },
  // Centred on the title's first line.
  mark: { height: textStyles.headline.lineHeight, justifyContent: 'center' },
  words: { flex: 1 },
  way: { marginTop: space[2], paddingHorizontal: space[3], borderWidth: 1 },
  wayLine: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
