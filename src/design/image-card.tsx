import { Image, StyleSheet, View } from 'react-native';
import { BusyIndicator } from './busy';
import { Icon } from './icon';
import { RemoveButton } from './icon-button';
import { ImageIcon } from './icons';
import { TextAction } from './link';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** An image in a message being written: what it looks like, its name, and the way to take it out or to stop its upload. */
export const ImageCard = ({
  uri,
  name,
  removeLabel,
  upload,
  disabled = false,
  onRemove,
  onBroken,
}: {
  /** Undefined while there is nothing to draw it from. */
  readonly uri: string | undefined;
  readonly name: string;
  readonly removeLabel: string;
  /** Set while it is uploaded: what it says of that, and what stops it. */
  readonly upload?:
    | { readonly text: string; readonly cancelLabel: string; readonly onCancel: () => void }
    | undefined;
  readonly disabled?: boolean;
  readonly onRemove: () => void;
  /** The phone cannot draw it. */
  readonly onBroken: () => void;
}) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.pressed }]}>
      <View style={[styles.picture, { backgroundColor: colors.raised }]}>
        {uri === undefined ? (
          <Icon icon={ImageIcon} size={24} color="textSecondary" />
        ) : (
          <Image
            source={{ uri }}
            style={styles.drawn}
            resizeMode="cover"
            // Decoded at the size it is drawn: a photo as it was taken needs many times the memory.
            resizeMethod="resize"
            fadeDuration={0}
            onError={onBroken}
          />
        )}
      </View>
      <View style={styles.words}>
        <Text variant="subhead" numberOfLines={1}>
          {name}
        </Text>
        {upload === undefined ? null : (
          <View style={styles.state} role="status">
            <BusyIndicator size={16} color="textSecondary" />
            <Text variant="footnote" color="textSecondary" style={styles.stateText}>
              {upload.text}
            </Text>
          </View>
        )}
      </View>
      {upload !== undefined ? (
        <TextAction label={upload.cancelLabel} onPress={upload.onCancel} />
      ) : disabled ? null : (
        <RemoveButton name={removeLabel} onPress={onRemove} />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    padding: space[1],
    borderRadius: radius.tile,
  },
  picture: {
    width: space[8] * 1.5,
    height: space[8] * 1.5,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  drawn: { width: '100%', height: '100%' },
  words: { flex: 1, gap: space[1] },
  state: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  stateText: { flexShrink: 1 },
});
