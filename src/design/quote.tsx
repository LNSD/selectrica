import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { RemoveButton } from './icon-button';
import { SquarePen } from './icons';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** A passage of someone's words, apart from the words around it by the bar at its side. */
export const Quoted = ({
  text,
  isCode = false,
  lines,
  children,
}: {
  readonly text: string;
  /** Whether it is code, whose lines and spaces matter. */
  readonly isCode?: boolean;
  /** The most lines of it that show; all of them when absent. */
  readonly lines?: number;
  /** Under it, beside the same bar. */
  readonly children?: ReactNode;
}) => (
  <View style={styles.quoted}>
    <View style={[styles.bar, { backgroundColor: useTheme().colors.controlOutline }]} />
    <View style={styles.words}>
      <Text
        variant={isCode ? 'code' : 'subhead'}
        color="textSecondary"
        {...(lines !== undefined && { numberOfLines: lines })}
      >
        {text}
      </Text>
      {children}
    </View>
  </View>
);

/** A passage in a message being written, with its note or the call for one. A tap opens it. */
export const QuoteCard = ({
  excerpt,
  isCode,
  note,
  noteLabel,
  removeLabel,
  disabled = false,
  onPress,
  onRemove,
}: {
  readonly excerpt: string;
  readonly isCode: boolean;
  /** Undefined while it has none. */
  readonly note: string | undefined;
  /** Asks for the note. */
  readonly noteLabel: string;
  readonly removeLabel: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
  readonly onRemove: () => void;
}) => (
  <View style={[styles.card, { backgroundColor: useTheme().colors.pressed }]}>
    <Control
      role="button"
      name={`${excerpt}, ${note ?? noteLabel}`}
      onPress={onPress}
      disabled={disabled}
      radius={radius.tile}
      style={styles.open}
    >
      <Quoted text={excerpt.trim()} isCode={isCode} lines={1}>
        {note === undefined ? (
          <View style={styles.ask}>
            <Icon icon={SquarePen} size={16} color="warning" />
            <Text variant="subhead">{noteLabel}</Text>
          </View>
        ) : (
          <Text variant="subhead" numberOfLines={1}>
            {note}
          </Text>
        )}
      </Quoted>
    </Control>
    {disabled ? null : <RemoveButton name={removeLabel} onPress={onRemove} />}
  </View>
);

const styles = StyleSheet.create({
  quoted: { flexDirection: 'row', gap: space[2], flexShrink: 1 },
  bar: { width: 3, borderRadius: 2 },
  words: { flexShrink: 1 },
  card: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.tile },
  open: { flex: 1, padding: space[2], justifyContent: 'center' },
  ask: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
