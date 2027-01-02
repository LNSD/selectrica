import type { LucideIcon } from 'lucide-react-native';
import { type ReactNode, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { Bot, UsersRound } from './icons';
import { radius } from './space';
import { markSize, markStroke } from './state-marks';
import { Text, useTextScale } from './text';
import { useTheme } from './theme';

/** The tile's side at every text size, which holds one Label line of the default one. */
const side = 32;

/** The first letter of a name, upper case; the first character when the name starts with no letter. */
export const initialOf = (name: string) =>
  [...([...name.trim().normalize()][0] ?? '').toLocaleUpperCase()][0] ?? '';

/**
 * An image over the tile or circle that holds it, hidden from a screen reader as decoration. It is decoded at that
 * size, and drawn at once instead of faded in, so a switch between workspaces does not flash.
 */
export const TileImage = ({
  uri,
  corner,
  onDrawn,
}: {
  readonly uri: string;
  readonly corner: number;
  readonly onDrawn: () => void;
}) => (
  <Image
    source={{ uri }}
    style={[StyleSheet.absoluteFill, { borderRadius: corner }]}
    resizeMode="cover"
    resizeMethod="resize"
    fadeDuration={0}
    accessible={false}
    importantForAccessibility="no"
    onLoad={onDrawn}
  />
);

/**
 * What a workspace is told apart by at a glance: a rounded square with its initial, on a neutral tile. An image, when
 * there is one, takes the initial's place in the same box once it is drawn; one that cannot be drawn leaves the initial.
 */
export const Avatar = ({ name, image }: { readonly name: string; readonly image?: string }) => {
  const { colors } = useTheme();
  const [drawn, setDrawn] = useState<string>();
  return (
    <View
      style={[
        styles.tile,
        {
          backgroundColor: colors.pressed,
          borderColor: colors.separator,
        },
      ]}
    >
      {image !== undefined && drawn === image ? null : (
        <Text variant="label" color="textSecondary" allowFontScaling={false}>
          {initialOf(name)}
        </Text>
      )}
      {image === undefined ? null : (
        <TileImage
          key={image}
          uri={image}
          // Inside the border, whose inner corner is one point tighter.
          corner={radius.tile - 1}
          onDrawn={() => setDrawn(image)}
        />
      )}
    </View>
  );
};

/**
 * The circle of an agent or a squad beside its name in a line of text, in a list, then on its own screen, and the size
 * of an emoji and of the placeholder in it.
 */
const circleSizes = {
  line: { side: 24, emoji: 14, symbol: 16 },
  row: { side: 40, emoji: 22, symbol: 24 },
  detail: { side: 56, emoji: 32, symbol: 24 },
} as const;

interface PictureProps {
  readonly emoji?: string | undefined;
  readonly image?: string | undefined;
}

interface CircleProps extends PictureProps {
  readonly size: keyof typeof circleSizes;
}

/**
 * A picture in a circle, or in a tile once it has a `corner`, hidden from a screen reader as decoration: an emoji, else an
 * image, else `placeholder`. An image takes the placeholder's place in the same shape once it is drawn; one that cannot be
 * drawn leaves it. The shape keeps the size it is given at every text size.
 */
const Circle = ({
  side,
  corner = side / 2,
  emojiSize,
  fill,
  emoji,
  image,
  placeholder,
}: PictureProps & {
  readonly side: number;
  readonly corner?: number;
  readonly emojiSize: number;
  readonly fill?: string;
  readonly placeholder: ReactNode;
}) => {
  const [drawn, setDrawn] = useState<string>();
  const covered = image !== undefined && drawn === image;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.circle,
        { width: side, height: side, borderRadius: corner, backgroundColor: fill },
      ]}
    >
      {emoji !== undefined ? (
        <Text allowFontScaling={false} style={{ fontSize: emojiSize, lineHeight: side }}>
          {emoji}
        </Text>
      ) : (
        <>
          {covered ? null : placeholder}
          {image === undefined ? null : (
            <TileImage key={image} uri={image} corner={corner} onDrawn={() => setDrawn(image)} />
          )}
        </>
      )}
    </View>
  );
};

const CircleAvatar = ({
  size,
  placeholder,
  ...picture
}: CircleProps & { readonly placeholder: LucideIcon }) => {
  const { colors } = useTheme();
  const { side, emoji, symbol } = circleSizes[size];
  return (
    <Circle
      {...picture}
      side={side}
      emojiSize={emoji}
      fill={colors.pressed}
      placeholder={<Icon icon={placeholder} size={symbol} color="textSecondary" />}
    />
  );
};

/** A rounded square before a name in a line of small text, which grows with that text. */
const AgentTile = (picture: PictureProps) => {
  const { colors } = useTheme();
  const scale = useTextScale();
  return (
    <Circle
      {...picture}
      side={16 * scale}
      corner={4 * scale}
      emojiSize={11 * scale}
      fill={colors.pressed}
      placeholder={<Icon icon={Bot} size={16} scale={0.75 * scale} color="textSecondary" />}
    />
  );
};

/** An agent's picture, a robot when it has none: in a circle, or as a `tile` in a line of text. */
export const AgentAvatar = ({
  size,
  ...picture
}: PictureProps & { readonly size: CircleProps['size'] | 'tile' }) =>
  size === 'tile' ? (
    <AgentTile {...picture} />
  ) : (
    <CircleAvatar {...picture} size={size} placeholder={Bot} />
  );

/**
 * An agent's picture as small as a state mark, before its name in a reference. The circle has no fill of its own, since
 * the reference has one.
 */
export const AgentMark = ({
  color = 'textSecondary',
  ...picture
}: PictureProps & {
  /** That of the placeholder, which an agent without a picture has. */
  readonly color?: 'textSecondary' | 'primaryLabel';
}) => {
  const { colors } = useTheme();
  return (
    <Circle
      {...picture}
      side={markSize}
      // An emoji is wider than its font size, and this one still fits the circle.
      emojiSize={11}
      placeholder={<Bot size={markSize} color={colors[color]} strokeWidth={markStroke} />}
    />
  );
};

/** A squad's picture, the squads' mark when it has none. */
export const SquadAvatar = (props: CircleProps) => (
  <CircleAvatar {...props} placeholder={UsersRound} />
);

const styles = StyleSheet.create({
  tile: {
    width: side,
    height: side,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.tile,
    borderWidth: 1,
  },
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
