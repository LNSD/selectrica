import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { AddImageButton, SendButton, SendDuringButton, StopButton } from './icon-button';
import { CircleCheck, ListEnd, OctagonX } from './icons';
import { LineBox } from './line-box';
import { TextAction } from './link';
import type { OpenReference } from './reference-address';
import { ReferenceField } from './reference-field';
import { SheetRow } from './sheet-row';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

export interface StopControl {
  readonly onPress: () => void;
  readonly isOn: boolean;
  /** While a stop is on its way. */
  readonly isBusy: boolean;
}

/** What the person can do about what went wrong with their message. */
export interface FieldAction {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
}

/** What stands over the bar: what went wrong with a message, or that the person `settled` that. */
export interface FieldNote {
  readonly kind: 'error' | 'settled';
  readonly text: string;
  /** Under it, the first one first. */
  readonly actions?: ReadonlyArray<FieldAction> | undefined;
}

const noteIcon = {
  error: { icon: OctagonX, color: 'failed' },
  settled: { icon: CircleCheck, color: 'idle' },
} as const;

/**
 * Where a message is written and sent: a reference field with Send in a bar under its text. It grows with its lines up to
 * `mostLines`, then scrolls. What keeps the last message from being sent stands over the bar, and why nothing can be
 * sent now stands in it. The text can be changed unless it is `disabled`. While an agent works, Stop can take Send's place,
 * and so can Steer and Queue.
 */
export const MessageField = ({
  label,
  value,
  onChangeText,
  onPressReference,
  onSend,
  canSend,
  during,
  later,
  stop,
  hint,
  note,
  cap,
  quotes,
  image,
  addImage,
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
  /** What sending does while an agent works: the message goes into its reply, or waits. */
  readonly during?: 'steer' | 'queue' | undefined;
  /** Sends the message another way, which touch and hold on the button offers. */
  readonly later?: { readonly label: string; readonly onPress: () => void } | undefined;
  /** Stops the agent, in the place of Send; none while the button is Send. */
  readonly stop?: StopControl | undefined;
  /** Why the button is off, when the text alone does not tell. */
  readonly hint?: string | undefined;
  readonly note?: FieldNote | undefined;
  /** On top of the field, inside its corners, as the connection notice is. */
  readonly cap?: ReactNode;
  /** The passages the message is about, over its text. */
  readonly quotes?: ReactNode;
  /** The image that goes with it, over its text too. */
  readonly image?: ReactNode;
  /** Adds one; absent where the message takes none, or no more. */
  readonly addImage?: { readonly onPress: () => void; readonly isOn: boolean } | undefined;
  readonly mostLines?: number;
  /** While the message is on its way and its text must stay as it is. */
  readonly disabled?: boolean;
  /** Opens the keyboard with the field. */
  readonly autoFocus?: boolean;
  /** Another screen stands over it, for which it closes its keyboard. */
  readonly covered?: boolean;
}) => {
  const { colors } = useTheme();
  const [offersLater, setOffersLater] = useState(false);
  const hasLater = later !== undefined && canSend;
  useEffect(() => {
    if (!hasLater) setOffersLater(false);
  }, [hasLater]);
  return (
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
      cap={
        <>
          {cap}
          {quotes}
          {image}
        </>
      }
      bar={
        <View>
          {note === undefined ? null : (
            <View role={note.kind === 'error' ? 'alert' : undefined} style={styles.note}>
              <LineBox variant="subhead">
                <Icon size={20} {...noteIcon[note.kind]} />
              </LineBox>
              <View style={styles.words}>
                <Text variant="subhead">{note.text}</Text>
                {note.actions === undefined ? null : (
                  <View style={styles.actions}>
                    {note.actions.map((action) => (
                      <TextAction key={action.label} {...action} />
                    ))}
                  </View>
                )}
              </View>
            </View>
          )}
          {hasLater && offersLater ? (
            <View style={[styles.later, { borderColor: colors.controlOutline }]}>
              <SheetRow
                icon={ListEnd}
                label={later.label}
                onPress={() => {
                  setOffersLater(false);
                  later.onPress();
                }}
              />
            </View>
          ) : null}
          <View style={[styles.bar, addImage === undefined && styles.barStart]}>
            {addImage && <AddImageButton onPress={addImage.onPress} disabled={!addImage.isOn} />}
            <View style={styles.hint}>
              {hint === undefined ? null : (
                <Text variant="footnote" color="textSecondary">
                  {hint}
                </Text>
              )}
            </View>
            {stop === undefined ? (
              during === undefined ? (
                <SendButton onPress={onSend} disabled={!canSend} />
              ) : (
                <SendDuringButton
                  kind={during}
                  onPress={onSend}
                  disabled={!canSend}
                  hold={
                    hasLater
                      ? { label: later.label, onHold: () => setOffersLater((now) => !now) }
                      : undefined
                  }
                />
              )
            ) : (
              <StopButton onPress={stop.onPress} disabled={!stop.isOn} busy={stop.isBusy} />
            )}
          </View>
        </View>
      }
    />
  );
};

const styles = StyleSheet.create({
  note: { flexDirection: 'row', gap: space[1], paddingHorizontal: space[3] },
  words: { flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[3] },
  bar: { flexDirection: 'row', alignItems: 'center' },
  barStart: { paddingLeft: space[3] },
  hint: { flex: 1 },
  later: {
    marginHorizontal: space[2],
    marginTop: space[2],
    borderWidth: 1,
    borderRadius: radius.control,
  },
});
