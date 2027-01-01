import { useRef, useState } from 'react';
import {
  StyleSheet,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
} from 'react-native';
import { Icon } from './icon';
import { OctagonX } from './icons';
import { LineBox } from './line-box';
import { minimumTarget, radius, space } from './space';
import { Text, useTextStyles } from './text';
import { useTheme } from './theme';

/** What a field holds, which sets its keyboard and autofill. */
export type FieldKind = 'text' | 'email' | 'url' | 'token' | 'code';

/**
 * A text field (adr-016 decision 6): the label above, a box with a 1-unit control outline that thickens to 2 while
 * editing, then the helper, or in error the octagon and the message in its place with a 2-unit failed outline. The
 * error is the caller's: it clears when the person changes the content, never on focus. A disabled field takes a
 * dashed outline. A sign-in code has a field of its own, `CodeField`. In landscape Android edits in a view of its own over
 * the whole screen: `disableFullscreenUI` keeps the screen in sight instead, for a field on a page that ends above the
 * keyboard.
 *
 * With a `value` the screen decides what it holds, and must give back at once what `onChangeText` gave. With an
 * `initialValue` the field keeps its own text and only tells of it, for a screen whose state follows a moment later: a late
 * value would be written over a letter typed meanwhile.
 */
export const TextField = ({
  label,
  labelHidden = false,
  value,
  initialValue,
  onChangeText,
  helper,
  error,
  disabled = false,
  kind = 'text',
  multiline = false,
  ...input
}: {
  /** The field's name, above it and for a screen reader. */
  readonly label: string;
  /** Leaves the name to a screen reader, where the page's heading already says what to enter. */
  readonly labelHidden?: boolean;
  readonly onChangeText: (text: string) => void;
  readonly helper?: string;
  readonly error?: string;
  readonly disabled?: boolean;
  readonly kind?: FieldKind;
} & (
  | { readonly value: string; readonly initialValue?: never }
  | { readonly value?: never; readonly initialValue: string }
) &
  Pick<
    TextInputProps,
    | 'onSubmitEditing'
    | 'returnKeyType'
    | 'multiline'
    | 'placeholder'
    | 'autoFocus'
    | 'disableFullscreenUI'
  >) => {
  const { colors } = useTheme();
  const { body } = useTextStyles();
  const [editing, setEditing] = useState(false);
  const failed = error !== undefined;
  const ink = disabled ? 'textDisabled' : 'textPrimary';
  const { fontScale } = useWindowDimensions();
  // Android writes `defaultValue` into the field again when it or the look of the text changes. So it follows what the
  // field holds only when the look changes: with each letter, it would be written over the next one.
  const held = useRef(initialValue);
  const look = [colors[ink], fontScale].join();
  const given = useRef({ look, text: initialValue });
  if (given.current.look !== look) given.current = { look, text: held.current };
  return (
    <View style={styles.field}>
      {labelHidden ? null : (
        <Text variant="subhead" color={ink}>
          {label}
        </Text>
      )}
      <TextInput
        accessibilityLabel={label}
        editable={!disabled}
        {...(value === undefined ? { defaultValue: given.current.text } : { value })}
        onChangeText={(text) => {
          held.current = text;
          onChangeText(text);
        }}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        multiline={multiline}
        scrollEnabled={!multiline}
        {...input}
        {...kindProps[kind]}
        style={[
          body,
          styles.box,
          {
            color: colors[ink],
            backgroundColor: disabled ? undefined : colors.field,
            borderColor: failed ? colors.failed : colors.controlOutline,
            borderWidth: failed || editing ? 2 : 1,
            borderStyle: disabled ? 'dashed' : 'solid',
            // The outline is drawn inside the edge and overlays the padding, so a thicker one does not move the text.
            padding: space[3] - (failed || editing ? 1 : 0),
          },
        ]}
      />
      {failed ? (
        <View style={styles.below}>
          <LineBox variant="subhead">
            <Icon icon={OctagonX} size={20} color="failed" />
          </LineBox>
          <Text variant="subhead" style={styles.message}>
            {error}
          </Text>
        </View>
      ) : helper !== undefined ? (
        <Text variant="footnote" color="textSecondary">
          {helper}
        </Text>
      ) : null}
    </View>
  );
};

const kindProps: { readonly [K in FieldKind]: TextInputProps } = {
  text: {},
  email: {
    keyboardType: 'email-address',
    autoCapitalize: 'none',
    autoComplete: 'email',
    autoCorrect: false,
  },
  url: { keyboardType: 'url', autoCapitalize: 'none', autoCorrect: false, autoComplete: 'url' },
  token: { autoCapitalize: 'none', autoCorrect: false, secureTextEntry: true },
  // Letters and digits the person copies from paper or a file, in capitals, and never a word.
  code: { autoCapitalize: 'characters', autoCorrect: false, autoComplete: 'off' },
};

const styles = StyleSheet.create({
  field: { gap: space[1] },
  box: { borderRadius: radius.control, minHeight: minimumTarget },
  below: { flexDirection: 'row', gap: space[1], alignItems: 'flex-start' },
  message: { flexShrink: 1 },
});
