import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useAnnounce } from './announce';
import { Icon } from './icon';
import { DismissButton } from './icon-button';
import { radius, space } from './space';
import { type MessageKind, messageKind } from './status';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * A message (adr-016 decision 14): a raised surface with a 1-unit separator outline and, for an error or a warning, a
 * 4-unit leading bar in its status colour. Its icon and its words tell its kind, never colour alone. It stays until
 * dismissed or resolved; only a dismissable one has a "Dismiss" control. With no title and no actions it is the
 * compact result notice. Android speaks it through its live region; iOS has none, so there it is announced once.
 */
export const Message = ({
  kind,
  title,
  body,
  actions,
  onDismiss,
}: {
  readonly kind: MessageKind;
  readonly title?: string;
  readonly body: string;
  /** Secondary buttons, `space-3` below the body. */
  readonly actions?: ReactNode;
  readonly onDismiss?: () => void;
}) => {
  const { colors } = useTheme();
  useAnnounce(
    Platform.OS === 'ios' ? (title === undefined ? body : `${title} ${body}`) : undefined,
  );
  const compact = title === undefined && actions === undefined;
  const bar = kind !== 'notice';
  return (
    <View
      role={kind === 'error' ? 'alert' : undefined}
      accessibilityLiveRegion={kind === 'error' ? 'assertive' : 'polite'}
      style={[
        styles.box,
        {
          backgroundColor: colors.raised,
          borderColor: colors.separator,
          borderLeftColor: bar ? colors[messageKind[kind].color] : colors.separator,
          borderLeftWidth: bar ? 4 : 1,
        },
      ]}
    >
      <Icon
        icon={messageKind[kind].icon}
        size={compact ? 20 : 24}
        color={messageKind[kind].color}
      />
      <View style={styles.content}>
        {title === undefined ? null : <Text variant="headline">{title}</Text>}
        <Text variant={compact ? 'subhead' : 'body'}>{body}</Text>
        {actions === undefined ? null : <View style={styles.actions}>{actions}</View>}
      </View>
      {onDismiss === undefined ? null : (
        <View style={styles.dismiss}>
          <DismissButton onPress={onDismiss} />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    gap: space[2],
    padding: space[3],
    borderRadius: radius.control,
    borderWidth: 1,
  },
  content: { flex: 1 },
  actions: { marginTop: space[3], gap: space[2] },
  dismiss: { margin: -space[3] },
});
