import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { SendButton, StopButton } from './icon-button';
import { OctagonX } from './icons';
import { LineBox } from './line-box';
import type { OpenReference } from './reference-address';
import { ReferenceField } from './reference-field';
import { space } from './space';
import { Text } from './text';

export interface StopControl {
  readonly onPress: () => void;
  readonly isOn: boolean;
  /** While a stop is on its way. */
  readonly isBusy: boolean;
}

/**
 * Where a message is written and sent: a reference field with Send in a bar under its text. It grows with its lines up to
 * `mostLines`, then scrolls. What keeps the last message from being sent stands over the bar, and why nothing can be
 * sent now stands in it. The text can be changed unless it is `disabled`. While an agent works, Stop can take Send's place.
 */
export const MessageField = ({
  label,
  value,
  onChangeText,
  onPressReference,
  onSend,
  canSend,
  stop,
  hint,
  error,
  cap,
  mostLines = 6,
  disabled = false,
  autoFocus = false,
  covered = false,
}: {
  /** The field's name for a screen reader, and what it shows while empty. */
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  /** Called on a tap on the chip of an issue or a pull request. */
  readonly onPressReference?: ((reference: OpenReference) => void) | undefined;
  readonly onSend: () => void;
  readonly canSend: boolean;
  /** Stops the agent, in the place of Send; none while the button is Send. */
  readonly stop?: StopControl | undefined;
  /** Why the button is off, when the text alone does not tell. */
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
  /** Another screen stands over it, for which it closes its keyboard. */
  readonly covered?: boolean;
}) => (
  <ReferenceField
    label={label}
    labelHidden
    placeholder={label}
    value={value}
    onChangeText={onChangeText}
    {...(onPressReference && { onPressReference })}
    mostLines={mostLines}
    disabled={disabled}
    autoFocus={autoFocus}
    covered={covered}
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
          {stop === undefined ? (
            <SendButton onPress={onSend} disabled={!canSend} />
          ) : (
            <StopButton onPress={stop.onPress} disabled={!stop.isOn} busy={stop.isBusy} />
          )}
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
