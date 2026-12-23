import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  StyleSheet,
  useAnimatedValue,
  View,
} from 'react-native';
import { Button } from './button';
import { connectionForm } from './connection-form';
import { Control } from './control';
import { Icon } from './icon';
import { ChevronRight } from './icons';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

// The connection bar (adr-016 decision 20): one strip at the bottom edge that says the connection is down, why, and
// holds the one action. It takes its own space, so the screen ends where it begins.

/** What the bar says: a problem with its line of detail and its one action, or that the connection is back. */
export type ConnectionNotice =
  | { readonly form: 'connected' }
  | {
      readonly form: Exclude<keyof typeof connectionForm, 'connected'>;
      readonly detail: string;
      /** Opens what tells more, which makes the words one control with a chevron after the title. */
      readonly onOpen?: () => void;
      readonly action: {
        readonly label: string;
        readonly onPress: () => void;
        readonly busy?: boolean;
        readonly taskText?: string;
      };
    };

/** The notice in one line, as it is spoken: "Phone offline. Saved copies only." */
export const spokenNotice = (notice: ConnectionNotice) => {
  const { title } = connectionForm[notice.form];
  return notice.form === 'connected' ? title : `${title}. ${notice.detail.replace(/\.$/, '')}.`;
};

/** How far the system's bars and the display's cutout reach in at the edges the bar touches. */
export interface BarInsets {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

const noInsets: BarInsets = { bottom: 0, left: 0, right: 0 };

/** The bar as it is drawn, in place. The app shows it through `ConnectionBar`; the catalogue draws each form still. */
export const ConnectionStrip = ({
  notice,
  insets = noInsets,
  onDismiss,
}: {
  readonly notice: ConnectionNotice;
  readonly insets?: BarInsets;
  /** Offered to a screen reader on "Connected", where a slide cannot be made. */
  readonly onDismiss?: () => void;
}) => {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const { icon, title } = connectionForm[notice.form];
  const connected = notice.form === 'connected';
  const onOpen = notice.form === 'connected' ? undefined : notice.onOpen;
  const [openFocused, setOpenFocused] = useState(false);
  const words = (
    <View style={styles.told}>
      <Icon icon={icon} size={24} color="primaryLabel" />
      <View style={styles.words}>
        <View style={styles.title}>
          <Text variant="headline" color="primaryLabel" style={styles.words}>
            {title}
          </Text>
          {onOpen === undefined ? null : (
            <Icon icon={ChevronRight} size={20} color="primaryLabel" />
          )}
        </View>
        {notice.form === 'connected' ? null : (
          <Text variant="subhead" color="primaryLabel">
            {notice.detail}
          </Text>
        )}
      </View>
    </View>
  );
  return (
    <View
      style={[
        styles.strip,
        {
          backgroundColor: colors.primaryFill,
          paddingBottom: space[3] + insets.bottom,
          paddingLeft: space[4] + insets.left,
          paddingRight: space[4] + insets.right,
        },
      ]}
    >
      {onOpen === undefined ? (
        <View
          accessible
          accessibilityLabel={spokenNotice(notice)}
          accessibilityActions={connected ? [{ name: 'dismiss', label: 'Dismiss' }] : undefined}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === 'dismiss') onDismiss?.();
          }}
          style={styles.notice}
        >
          {words}
        </View>
      ) : (
        <View
          style={[
            styles.notice,
            styles.open,
            { borderColor: openFocused ? colors.primaryLabel : colors.primaryFill },
          ]}
        >
          <Control
            role="button"
            name={spokenNotice(notice)}
            onPress={onOpen}
            onFocusChange={setOpenFocused}
            pressedFill="primaryPressed"
            pressedOutline="primaryLabel"
            radius={radius.control}
          >
            {words}
          </Control>
        </View>
      )}
      {connected ? null : (
        // The ring a keyboard's focus shows: the button's own outline is lost on the fill.
        <View
          style={[
            styles.action,
            { borderColor: focused ? colors.primaryLabel : colors.primaryFill },
          ]}
        >
          <Button kind="secondary" {...notice.action} onFocusChange={setFocused} />
        </View>
      )}
    </View>
  );
};

const slideTime = 200;
/** How long "Connected" stays once it is fully in, in milliseconds. */
export const connectedTime = 4000;

/** Whether the phone asks for reduced motion; false until it has answered. */
const useReducedMotion = () => {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (on) => {
        if (current) setReduced(on);
      },
      () => {},
    );
    const change = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      current = false;
      change.remove();
    };
  }, []);
  return reduced;
};

/**
 * The bar at the bottom of a screen: it slides in with its first notice and out when there is none, and swaps the words
 * in place between two. "Connected" leaves by itself, or by a slide down past half the bar's height; a problem stays.
 * A screen that opens while a notice is told shows it at once.
 */
export const ConnectionBar = ({
  notice,
  inFront,
  insets,
  onDismiss,
  onHeight,
}: {
  readonly notice: ConnectionNotice | undefined;
  /** Whether its screen is the one in front: the time of "Connected" runs only while it can be seen. */
  readonly inFront: boolean;
  readonly insets: BarInsets;
  readonly onDismiss: () => void;
  /** The space the bar takes, the bottom inset included; 0 once it is gone. */
  readonly onHeight: (height: number) => void;
}) => {
  const told = notice !== undefined;
  const [present, setPresent] = useState(told);
  if (told && !present) setPresent(true);
  // The words stay on the bar while it slides out.
  const last = useRef(notice);
  if (told) last.current = notice;
  const drawn = last.current;

  const reduced = useReducedMotion();
  const presence = useAnimatedValue(told ? 1 : 0);
  const slide = useAnimatedValue(0);
  const height = useRef(0);
  const [measured, setMeasured] = useState(0);

  // A timer takes the bar away, never the end of an animation, so one cut short cannot leave it behind.
  useEffect(() => {
    if (last.current === undefined) return;
    const duration = reduced ? 0 : slideTime;
    if (told) slide.setValue(0);
    Animated.timing(presence, { toValue: told ? 1 : 0, duration, useNativeDriver: true }).start();
    if (told) return;
    const timer = setTimeout(() => {
      setPresent(false);
      onHeight(0);
    }, duration);
    return () => clearTimeout(timer);
  }, [told, reduced, presence, slide, onHeight]);

  const connected = notice?.form === 'connected';
  const latest = useRef({ connected, onDismiss });
  latest.current = { connected, onDismiss };
  useEffect(() => {
    if (!connected || !inFront) return;
    const timer = setTimeout(() => latest.current.onDismiss(), slideTime + connectedTime);
    return () => clearTimeout(timer);
  }, [connected, inFront]);

  const [pan] = useState(() => {
    const settleBack = () =>
      Animated.timing(slide, { toValue: 0, duration: slideTime, useNativeDriver: true }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) =>
        latest.current.connected && dy > space[1] && dy > Math.abs(dx),
      onPanResponderMove: (_, { dy }) => {
        if (latest.current.connected) slide.setValue(Math.max(0, dy));
      },
      onPanResponderRelease: (_, { dy }) => {
        // A problem told while the finger was down is not slid away with the word it replaced.
        if (latest.current.connected && dy > height.current / 2) latest.current.onDismiss();
        else settleBack();
      },
      onPanResponderTerminate: settleBack,
    });
  });

  if (!present || drawn === undefined) return null;
  return (
    <View style={styles.clip}>
      <Animated.View
        testID="connection-bar"
        {...pan.panHandlers}
        onLayout={({ nativeEvent }) => {
          height.current = nativeEvent.layout.height;
          setMeasured(nativeEvent.layout.height);
          if (told) onHeight(nativeEvent.layout.height);
        }}
        style={{
          transform: [
            {
              translateY: presence.interpolate({
                inputRange: [0, 1],
                // Below the edge even before it is measured.
                outputRange: [measured === 0 ? unmeasuredTravel : measured, 0],
              }),
            },
            { translateY: slide },
          ],
        }}
      >
        <ConnectionStrip notice={drawn} insets={insets} onDismiss={onDismiss} />
      </Animated.View>
    </View>
  );
};

/** Farther than the bar is high at the largest text. */
const unmeasuredTravel = 400;

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  // The action moves under the words when both do not fit on one line. It then takes the whole line, while beside the
  // words their far larger share of what is left keeps it as wide as its label.
  strip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingTop: space[3],
    columnGap: space[2],
    rowGap: space[2],
  },
  notice: { flexGrow: 1000, flexShrink: 1 },
  open: { borderWidth: 2, borderRadius: radius.control + 2 },
  told: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  title: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  words: { flexShrink: 1 },
  action: { flexGrow: 1, borderWidth: 2, borderRadius: radius.control + 2 },
});
