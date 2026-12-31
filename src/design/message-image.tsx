import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { TaskText, useBusyPhase } from './busy';
import { Control } from './control';
import { Icon } from './icon';
import { FileText } from './icons';
import type { Size } from './image-box';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** What the box of an image holds. */
export type ImageShown =
  | { readonly is: 'loading'; readonly text: string }
  | { readonly is: 'loaded'; readonly uri: string }
  /** `again` is what loads it again, undefined when that would change nothing. */
  | {
      readonly is: 'failed';
      readonly text: string;
      readonly again: { readonly label: string; readonly onPress: () => void } | undefined;
    };

/** Which side of the screen it stands at: what a person wrote is at the end. */
type Side = 'start' | 'end';

/**
 * An image in a message, in a box that is as large before it loads as after, so that nothing around it moves. A tap opens it,
 * or loads it again when it failed.
 */
export const MessageImage = ({
  name,
  openLabel,
  shown,
  box,
  drawn,
  side = 'start',
  onOpen,
  onBroken,
}: {
  readonly name: string;
  /** The name of the control that opens it. */
  readonly openLabel: string;
  readonly shown: ImageShown;
  /** From `imageBox`, as is `drawn`. */
  readonly box: Size;
  readonly drawn: Size;
  readonly side?: Side;
  readonly onOpen: () => void;
  /** The phone cannot draw it. */
  readonly onBroken: () => void;
}) => {
  const { colors } = useTheme();
  const frame = [
    styles.box,
    box,
    { backgroundColor: colors.raised, borderColor: colors.separator },
  ];
  const placed = [styles.placed, side === 'end' ? styles.end : styles.start];
  if (shown.is === 'loading')
    return (
      <View style={placed}>
        <View style={frame}>
          <Loading text={shown.text} />
        </View>
      </View>
    );
  if (shown.is === 'failed') {
    const why = (
      <Text variant="footnote" color="textSecondary" style={styles.words}>
        {shown.text}
      </Text>
    );
    const { again } = shown;
    return (
      <View style={placed}>
        {again === undefined ? (
          <View style={frame}>{why}</View>
        ) : (
          <Pressed name={`${again.label}, ${name}`} frame={frame} onPress={again.onPress}>
            {why}
            <Text variant="footnoteStrong">{again.label}</Text>
          </Pressed>
        )}
      </View>
    );
  }
  return (
    <View style={placed}>
      <Pressed name={openLabel} frame={frame} onPress={onOpen}>
        <Image
          source={{ uri: shown.uri }}
          style={drawn}
          resizeMode="contain"
          // Decoded at the size it is drawn, so that a long conversation of photos fits in memory.
          resizeMethod="resize"
          fadeDuration={0}
          onError={onBroken}
        />
      </Pressed>
    </View>
  );
};

const Loading = ({ text }: { readonly text: string }) => (
  <TaskText late={useBusyPhase(true) === 'late'} size={16} variant="footnote" text={text} />
);

const Pressed = ({
  name,
  frame,
  onPress,
  children,
}: {
  readonly name: string;
  readonly frame: ReadonlyArray<object>;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) => (
  <Control
    role="button"
    name={name}
    onPress={onPress}
    radius={radius.control}
    style={[...frame, styles.pressed]}
  >
    {children}
  </Control>
);

/** A file of a message that is no image, by its name. */
export const MessageFile = ({
  name,
  side = 'start',
}: {
  readonly name: string;
  readonly side?: Side;
}) => (
  <View style={[styles.placed, styles.file, side === 'end' ? styles.end : styles.start]}>
    <Icon icon={FileText} size={16} color="textSecondary" />
    <Text variant="footnote" color="textSecondary" style={styles.name}>
      {name}
    </Text>
  </View>
);

const styles = StyleSheet.create({
  placed: { paddingTop: space[3] },
  start: { alignSelf: 'flex-start' },
  end: { alignSelf: 'flex-end' },
  box: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  pressed: { padding: 0 },
  words: { textAlign: 'center', paddingHorizontal: space[3] },
  file: { flexDirection: 'row', alignItems: 'center', gap: space[1], maxWidth: '100%' },
  name: { flexShrink: 1 },
});
