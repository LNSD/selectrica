import { useMemo, useRef, useState } from 'react';
import {
  Animated,
  type GestureResponderEvent,
  Image,
  PanResponder,
  StyleSheet,
  View,
} from 'react-native';
import { ZoomInButton, ZoomOutButton } from './icon-button';
import type { Size } from './image-box';
import { space } from './space';
import { Text } from './text';
import { around, kept, whole, type Zoom, zoomLimits } from './zoom';

/** How far a finger may slip and still tap, and how soon the second tap of two comes, in milliseconds. */
const tap = { slip: 10, pause: 300 } as const;
/** How much larger two taps make it. */
const byTaps = 3;

interface Fingers {
  readonly count: number;
  readonly x: number;
  readonly y: number;
  readonly apart: number;
}

/** Where the fingers are, from the middle of `frame`. */
const fingersOf = ({ nativeEvent }: GestureResponderEvent, frame: Size): Fingers => {
  const touches = nativeEvent.touches.length > 0 ? nativeEvent.touches : [nativeEvent];
  const [first, second] = touches;
  const one = first ?? nativeEvent;
  const two = second ?? one;
  return {
    count: Math.min(2, touches.length),
    x: (one.locationX + two.locationX) / 2 - frame.width / 2,
    y: (one.locationY + two.locationY) / 2 - frame.height / 2,
    apart: Math.hypot(one.locationX - two.locationX, one.locationY - two.locationY),
  };
};

const nowhere: Size = { width: 0, height: 0 };
const inside = (size: Size | undefined, frame: Size): Size => {
  if (size === undefined) return frame;
  const scale = Math.min(frame.width / size.width, frame.height / size.height);
  return { width: size.width * scale, height: size.height * scale };
};

/**
 * One image over all the room there is. Two fingers, two taps or the buttons under it make it larger, and a finger moves it.
 */
export const ZoomableImage = ({
  uri,
  name,
  size,
  onBroken,
}: {
  readonly uri: string;
  readonly name: string;
  /** Undefined until it is known, which it is once the image is drawn. */
  readonly size: Size | undefined;
  readonly onBroken: () => void;
}) => {
  const [seen, setSeen] = useState<Size>();
  const [scale, setScale] = useState(whole.scale);
  const look = useRef({
    zoom: whole,
    frame: nowhere,
    fingers: undefined as Fingers | undefined,
    moved: 0,
    tappedAt: 0,
  }).current;
  const picture = useRef<Size | undefined>(undefined);
  picture.current = size ?? seen;
  const [values] = useState(() => ({
    scale: new Animated.Value(whole.scale),
    x: new Animated.Value(whole.x),
    y: new Animated.Value(whole.y),
  }));

  const { panHandlers, change } = useMemo(() => {
    const change = (to: Zoom) => {
      look.zoom = kept(to, inside(picture.current, look.frame), look.frame);
      values.scale.setValue(look.zoom.scale);
      values.x.setValue(look.zoom.x);
      values.y.setValue(look.zoom.y);
    };
    const end = () => {
      look.fingers = undefined;
      setScale(look.zoom.scale);
    };
    const { panHandlers } = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        look.fingers = fingersOf(event, look.frame);
        look.moved = 0;
      },
      onPanResponderMove: (event) => {
        const before = look.fingers;
        const now = fingersOf(event, look.frame);
        look.fingers = now;
        // A finger that comes or goes moves nothing by itself.
        if (before === undefined || before.count !== now.count) {
          look.moved = Number.POSITIVE_INFINITY;
          return;
        }
        look.moved += Math.hypot(now.x - before.x, now.y - before.y);
        const by = now.count === 2 && before.apart > 0 ? now.apart / before.apart : 1;
        const { scale, x, y } = around(look.zoom, by, before);
        change({ scale, x: x + now.x - before.x, y: y + now.y - before.y });
      },
      onPanResponderRelease: ({ nativeEvent: { timestamp } }) => {
        const at = look.fingers;
        if (at !== undefined && look.moved < tap.slip) {
          if (timestamp - look.tappedAt < tap.pause) {
            change(look.zoom.scale > 1 ? whole : around(look.zoom, byTaps, at));
            look.tappedAt = 0;
          } else look.tappedAt = timestamp;
        }
        end();
      },
      onPanResponderTerminate: end,
    });
    return { panHandlers, change };
  }, [look, values]);

  const zoomBy = (by: number) => {
    change(around(look.zoom, by, { x: 0, y: 0 }));
    setScale(look.zoom.scale);
  };
  return (
    <View style={styles.all}>
      <View
        {...panHandlers}
        style={styles.frame}
        onLayout={({ nativeEvent: { layout } }) => {
          look.frame = { width: layout.width, height: layout.height };
          // The phone was turned: what was in the middle may no longer be there.
          change(look.zoom);
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              transform: [
                { translateX: values.x },
                { translateY: values.y },
                { scale: values.scale },
              ],
            },
          ]}
        >
          <Image
            source={{ uri }}
            accessible
            role="img"
            accessibilityLabel={name}
            style={styles.image}
            resizeMode="contain"
            // As it is, not at the size of the screen, so that it is sharp once it is larger.
            resizeMethod="scale"
            fadeDuration={0}
            onLoad={({ nativeEvent: { source } }) => {
              if (source.width > 0 && source.height > 0)
                setSeen({ width: source.width, height: source.height });
            }}
            onError={onBroken}
          />
        </Animated.View>
      </View>
      <View style={styles.bar}>
        <Text variant="footnote" color="textSecondary" numberOfLines={2} style={styles.name}>
          {name}
        </Text>
        <ZoomOutButton onPress={() => zoomBy(1 / zoomLimits.step)} disabled={scale <= 1} />
        <ZoomInButton onPress={() => zoomBy(zoomLimits.step)} disabled={scale >= zoomLimits.most} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  all: { flex: 1 },
  frame: { flex: 1, overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[4],
  },
  name: { flex: 1 },
});
