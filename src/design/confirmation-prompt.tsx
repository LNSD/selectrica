import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from './button';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * Asks before an action, on a sheet at the bottom edge over the dimmed screen (adr-016 decision 14). It is a window of
 * its own, so nothing under it can be tapped or reached, a bar over the screen included. Cancel, Back, escape and a
 * tap on the scrim all call `onCancel`. Whoever shows it closes it, by clearing `open`.
 */
export const ConfirmationPrompt = ({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  readonly open: boolean;
  readonly title: string;
  /** What confirming does. */
  readonly body: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) => {
  const { colors } = useTheme();
  const { top, bottom, left, right } = useSafeAreaInsets();
  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      // The scrim dims the system bars too.
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={onCancel}
    >
      <View
        onAccessibilityEscape={onCancel}
        style={[
          styles.window,
          { paddingTop: top + space[4], paddingLeft: left, paddingRight: right },
        ]}
      >
        {/* No control to a screen reader or a keyboard, which have Cancel. */}
        <Pressable
          testID="scrim"
          accessible={false}
          focusable={false}
          onPress={onCancel}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        />
        <View
          style={[
            styles.sheet,
            { backgroundColor: colors.raised, paddingBottom: space[4] + bottom },
          ]}
        >
          {/* Only the words scroll, so the buttons stay on a low screen. */}
          <ScrollView style={styles.words} contentContainerStyle={styles.text} bounces={false}>
            <Text variant="heading" role="heading">
              {title}
            </Text>
            <Text>{body}</Text>
          </ScrollView>
          <Button kind="primary" label={confirmLabel} onPress={onConfirm} />
          <Button kind="secondary" label={cancelLabel} onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  window: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 480,
    flexShrink: 1,
    padding: space[4],
    gap: space[3],
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  words: { flexGrow: 0, flexShrink: 1 },
  text: { gap: space[1], paddingBottom: space[1] },
});
