import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { DismissButton } from './icon-button';
import { LineBox } from './line-box';
import { radius, space } from './space';
import { type MessageKind, messageKind } from './status';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * A message (adr-016 decision 14): a raised surface with a 1-unit separator outline and, for every kind but a notice, a
 * 4-unit leading bar in its status colour. Its icon and its words tell its kind, never colour alone. It stays until
 * dismissed or resolved; only a dismissable one has a "Dismiss" control. With no title and no actions it is the
 * compact result notice.
 */
export const Message = ({
  kind,
  title,
  children,
  body,
  actions,
  onDismiss,
}: {
  readonly kind: MessageKind;
  readonly title?: string;
  /** What the message is about, between its title and its body, such as a server's address. */
  readonly children?: ReactNode;
  readonly body?: string;
  /** Buttons, `space-3` below the body. */
  readonly actions?: ReactNode;
  readonly onDismiss?: () => void;
}) => {
  const { colors } = useTheme();
  const compact = title === undefined && actions === undefined;
  const bar = kind !== 'notice';
  const { icon, color } = messageKind[kind];
  return (
    <View
      role={kind === 'error' ? 'alert' : undefined}
      style={[
        styles.box,
        {
          backgroundColor: colors.raised,
          borderColor: colors.separator,
          borderLeftColor: bar ? colors[color] : colors.separator,
          borderLeftWidth: bar ? 4 : 1,
        },
      ]}
    >
      <LineBox variant={compact ? 'subhead' : 'headline'}>
        <Icon icon={icon} color={color} size={compact ? 20 : 24} />
      </LineBox>
      <View style={styles.content}>
        {title === undefined ? null : <Text variant="headline">{title}</Text>}
        {children}
        {body === undefined ? null : <Text variant={compact ? 'subhead' : 'body'}>{body}</Text>}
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
