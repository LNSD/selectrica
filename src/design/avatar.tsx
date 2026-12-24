import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { radius } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** The tile's side at the default text size, where it holds one Label line. */
const side = 32;

/** The first letter of a name, upper case; the first character when the name starts with no letter. */
const initialOf = (name: string) =>
  [...([...name.trim().normalize()][0] ?? '').toLocaleUpperCase()][0] ?? '';

/**
 * The image over the tile, hidden from a screen reader as decoration. It is decoded at the tile's size, and drawn at once
 * instead of faded in, so a swipe between workspaces does not flash.
 */
const TileImage = ({ uri, onDrawn }: { readonly uri: string; readonly onDrawn: () => void }) => (
  <Image
    source={{ uri }}
    style={styles.image}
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
        <Text variant="label" color="textSecondary">
          {initialOf(name)}
        </Text>
      )}
      {image === undefined ? null : (
        <TileImage key={image} uri={image} onDrawn={() => setDrawn(image)} />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  tile: {
    width: side,
    height: side,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.tile,
    borderWidth: 1,
  },
  // Inside the border, whose inner corner is one point tighter.
  image: { ...StyleSheet.absoluteFill, borderRadius: radius.tile - 1 },
});
