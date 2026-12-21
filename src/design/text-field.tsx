import { useState } from 'react';
import {
  Platform,
  StyleSheet,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
} from 'react-native';
import { Icon } from './icon';
import { OctagonX } from './icons';
import { minimumTarget, radius, space } from './space';
import { floored, Text } from './text';
import { useTheme } from './theme';

/** What a field holds, which sets its keyboard and autofill. */
export type FieldKind = 'text' | 'email' | 'url' | 'code' | 'token';

/**
 * A text field (adr-015 decision 8): the label above, a box with a 1-unit control outline that thickens to 2 while
 * editing, then the helper, or in error the octagon and the message in its place with a 2-unit failed outline. The
 * error is the caller's: it clears when the person changes the content, never on focus. A disabled field takes a
 * dashed outline. A `code` field is a one-time-code field that accepts a paste or a suggestion whole.
 */
export const TextField = ({
  label,
  value,
  onChangeText,
  helper,
  error,
  disabled = false,
  kind = 'text',
  multiline = false,
  ...input
}: {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly helper?: string;
  readonly error?: string;
  readonly disabled?: boolean;
  readonly kind?: FieldKind;
} & Pick<TextInputProps, 'onSubmitEditing' | 'returnKeyType' | 'multiline' | 'placeholder'>) => {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [editing, setEditing] = useState(false);
  const failed = error !== undefined;
  const ink = disabled ? 'textDisabled' : 'textPrimary';
  return (
    <View style={styles.field}>
      <Text variant="subhead" color={ink} aria-hidden>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={failed ? `${label}, ${error}` : label}
        accessibilityHint={failed ? undefined : helper}
        accessibilityState={{ disabled }}
        editable={!disabled}
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        multiline={multiline}
        scrollEnabled={!multiline}
        {...input}
        {...kindProps[kind]}
        style={[
          floored('body', fontScale),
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
        <View style={styles.below} aria-hidden>
          <Icon icon={OctagonX} size={20} color="failed" />
          <Text variant="subhead" style={styles.message}>
            {error}
          </Text>
        </View>
      ) : helper !== undefined ? (
        <Text variant="footnote" color="textSecondary" aria-hidden>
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
  code: {
    keyboardType: 'number-pad',
    autoComplete: Platform.OS === 'android' ? 'sms-otp' : 'one-time-code',
    textContentType: 'oneTimeCode',
  },
  token: { autoCapitalize: 'none', autoCorrect: false, secureTextEntry: true },
};

const styles = StyleSheet.create({
  field: { gap: space[1] },
  box: { borderRadius: radius.control, minHeight: minimumTarget },
  below: { flexDirection: 'row', gap: space[1], alignItems: 'flex-start' },
  message: { flexShrink: 1 },
});
