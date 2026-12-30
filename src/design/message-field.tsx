import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { SendButton } from './icon-button';
import { OctagonX } from './icons';
import { LineBox } from './line-box';
import { ReferenceField } from './reference-field';
import { space } from './space';
import { Text } from './text';

/**
 * Where a message is written and sent: a reference field with Send in a bar under its text. It grows with its lines up to
 * `mostLines`, then scrolls. What keeps the last message from being sent stands over the bar, and why nothing can be
 * sent now stands in it. The text can be changed unless it is `disabled`.
 */
export const MessageField = ({
  label,
  value,
  onChangeText,
  onSend,
  canSend,
  hint,
  error,
  cap,
  mostLines = 6,
  disabled = false,
  autoFocus = false,
}: {
  /** The field's name for a screen reader, and what it shows while empty. */
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly onSend: () => void;
  readonly canSend: boolean;
  /** Why Send is off, when the text alone does not tell. */
  readonly hint?: string | undefined;
  /** What went wrong with the message in the field. */
  readonly error?: string | undefined;
  /** On top of the field, inside its corners, as the connection notice is. */
  readonly cap?: ReactNode;
  readonly mostLines?: number;
  /** While the message is on its way and its text must stay as it is. */
  readonly disabled?: boolean;
  /** Opens the keyboard with the field. */
  readonly autoFocus?: boolean;
}) => (
  <ReferenceField
    label={label}
    labelHidden
    placeholder={label}
    value={value}
    onChangeText={onChangeText}
    mostLines={mostLines}
    disabled={disabled}
    autoFocus={autoFocus}
    cap={cap}
    bar={
      <View>
        {error === undefined ? null : (
          <View role="alert" style={styles.error}>
            <LineBox variant="subhead">
              <Icon icon={OctagonX} size={20} color="failed" />
            </LineBox>
            <Text variant="subhead" style={styles.words}>
              {error}
            </Text>
          </View>
        )}
        <View style={styles.bar}>
          <View style={styles.hint}>
            {hint === undefined ? null : (
              <Text variant="footnote" color="textSecondary">
                {hint}
              </Text>
            )}
          </View>
          <SendButton onPress={onSend} disabled={!canSend} />
        </View>
      </View>
    }
  />
);

const styles = StyleSheet.create({
  error: { flexDirection: 'row', gap: space[1], paddingHorizontal: space[3] },
  words: { flexShrink: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingLeft: space[3] },
  hint: { flex: 1 },
});
