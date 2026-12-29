import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  StyleSheet,
  useAnimatedValue,
  useWindowDimensions,
  View,
} from 'react-native';
import { BusyIndicator, useBusyPhase } from './busy';
import { connectionForm } from './connection-form';
import { Control } from './control';
import { Icon } from './icon';
import { minimumTarget, radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

// The connection notice (adr-016 decision 20): one line that says the connection is down and holds the one action. It
// caps whatever owns the bottom edge, and stands alone as a pill where nothing does. `NoticeCap` is the cap, for any
// host to put on top of what it draws; `NoticePill` is the pill.

/** What the notice says: a problem with its line of detail and its one action, or that the connection is back. */
export type ConnectionNotice =
  | { readonly form: 'connected' }
  | {
      readonly form: Exclude<keyof typeof connectionForm, 'connected'>;
      /** Spoken after the title, and not drawn. */
      readonly detail: string;
      /** Opens what tells more, which makes the words one control. */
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

/** The one action, outlined on the dark fill. Its target is taller than what is drawn. */
const Action = ({
  label,
  onPress,
  busy = false,
  taskText,
}: Extract<ConnectionNotice, { action: unknown }>['action']) => {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const late = useBusyPhase(busy) === 'late' && taskText !== undefined;
  const shown = late ? taskText : label;
  return (
    <Control
      role="button"
      name={shown}
      onPress={onPress}
      onFocusChange={setFocused}
      busy={busy}
      pressedFill="primaryPressed"
      pressedOutline="primaryLabel"
      radius={radius.control}
      style={styles.action}
    >
      <View
        style={[
          styles.actionBox,
          {
            borderColor: colors.primaryLabel,
            borderStyle: busy ? 'dashed' : 'solid',
            borderWidth: focused ? 2 : 1,
          },
        ]}
      >
        {busy ? <BusyIndicator size={16} color="primaryLabel" /> : null}
        <Text variant="subhead" color="primaryLabel">
          {shown}
        </Text>
      </View>
    </Control>
  );
};

/** The notice's line as it is drawn, in place. The catalogue draws each form of it still. */
export const NoticeLine = ({
  notice,
  onDismiss,
}: {
  readonly notice: ConnectionNotice;
  /** Offered on "Connected", where a slide cannot be made. */
  readonly onDismiss?: () => void;
}) => {
  const { fontScale } = useWindowDimensions();
  const [openFocused, setOpenFocused] = useState(false);
  const { colors } = useTheme();
  const { icon, title } = connectionForm[notice.form];
  const onOpen = notice.form === 'connected' ? undefined : notice.onOpen;
  const words = (
    <View style={styles.told}>
      <Icon icon={icon} size={20} scale={fontScale} color="primaryLabel" />
      <Text variant="subhead" color="primaryLabel" style={styles.title}>
        {title}
      </Text>
    </View>
  );
  return (
    <View style={[styles.line, { backgroundColor: colors.primaryFill }]}>
      {onOpen === undefined ? (
        <View
          accessible
          accessibilityLabel={spokenNotice(notice)}
          accessibilityActions={
            notice.form === 'connected' ? [{ name: 'dismiss', label: 'Dismiss' }] : undefined
          }
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === 'dismiss') onDismiss?.();
          }}
          style={[styles.words, styles.still]}
        >
          {words}
        </View>
      ) : (
        <Control
          role="button"
          name={spokenNotice(notice)}
          onPress={onOpen}
          onFocusChange={setOpenFocused}
          pressedFill="primaryPressed"
          pressedOutline="primaryLabel"
          radius={radius.control}
          style={[
            styles.words,
            styles.ring,
            { borderColor: openFocused ? colors.primaryLabel : colors.primaryFill },
          ]}
        >
          {words}
        </Control>
      )}
      {notice.form === 'connected' ? null : <Action {...notice.action} />}
    </View>
  );
};

/** How long the notice takes to come and to go, in milliseconds. */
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

interface NoticeProps {
  readonly notice: ConnectionNotice | undefined;
  /** Whether its screen is the one in front: the time of "Connected" runs only while it can be seen. */
  readonly inFront: boolean;
  readonly onDismiss: () => void;
  /** The height of the line; 0 once it is gone. Told once as it comes and once as it goes, not while it moves. */
  readonly onHeight: (height: number) => void;
}

/**
 * How the notice comes and goes, whatever holds it: in with its first words and out when there are none, with the words
 * swapped in place between two. "Connected" leaves by itself, or by a slide down past half its height; a problem stays.
 * A screen that opens while a notice is told shows it at once.
 */
const useNoticeMotion = ({ notice, inFront, onDismiss, onHeight }: NoticeProps) => {
  const told = notice !== undefined;
  const [present, setPresent] = useState(told);
  if (told && !present) setPresent(true);
  // The words stay on it while it leaves.
  const last = useRef(notice);
  if (told) last.current = notice;

  const reduced = useReducedMotion();
  const presence = useAnimatedValue(told ? 1 : 0);
  const slide = useAnimatedValue(0);
  const height = useRef(0);
  const [measured, setMeasured] = useState(0);

  // A timer takes the notice away, never the end of an animation, so one cut short cannot leave it behind.
  useEffect(() => {
    if (last.current === undefined) return;
    const duration = reduced ? 0 : slideTime;
    if (told) slide.setValue(0);
    // The cap's height moves with it, which the native driver cannot do.
    Animated.timing(presence, { toValue: told ? 1 : 0, duration, useNativeDriver: false }).start();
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
      Animated.timing(slide, { toValue: 0, duration: slideTime, useNativeDriver: false }).start();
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

  return {
    drawn: present ? last.current : undefined,
    presence,
    slide,
    measured,
    handlers: pan.panHandlers,
    measure: (next: number) => {
      height.current = next;
      setMeasured(next);
      if (told) onHeight(next);
    },
  };
};

/**
 * The notice as a cap on what owns the bottom edge. The host draws it first in a column whose bottom edge stays put and
 * clips it to its own corners, so the host grows upwards and what is under the cap does not move.
 */
export const NoticeCap = (props: NoticeProps) => {
  const { drawn, presence, slide, measured, handlers, measure } = useNoticeMotion(props);
  if (drawn === undefined) return null;
  // Held at its top edge, so the words rise with the host's. A slide takes from the height it has.
  const height = Animated.subtract(Animated.multiply(presence, measured), slide).interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolateLeft: 'clamp',
  });
  return (
    <Animated.View testID="connection-bar" {...handlers} style={[styles.cap, { height }]}>
      <View style={styles.held} onLayout={({ nativeEvent }) => measure(nativeEvent.layout.height)}>
        <NoticeLine notice={drawn} onDismiss={props.onDismiss} />
      </View>
    </Animated.View>
  );
};

/** The notice alone at the bottom of a screen where nothing else owns that edge. Its host places it. */
export const NoticePill = (props: NoticeProps) => {
  const { drawn, presence, slide, measured, handlers, measure } = useNoticeMotion(props);
  if (drawn === undefined) return null;
  // From below the edge, even before it is measured.
  const travel = (measured === 0 ? unmeasuredTravel : measured) + space[12];
  return (
    <Animated.View
      testID="connection-bar"
      {...handlers}
      onLayout={({ nativeEvent }) => measure(nativeEvent.layout.height)}
      style={[
        styles.pill,
        {
          transform: [
            { translateY: presence.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] }) },
            { translateY: slide },
          ],
        },
      ]}
    >
      <NoticeLine notice={drawn} onDismiss={props.onDismiss} />
    </Animated.View>
  );
};

/** The shape of a pill alone: for a host that grows the notice in its own layout, with `NoticeCap` in it, and the catalogue. */
export const PillShape = ({ children }: { readonly children: ReactNode }) => (
  <View style={styles.pill}>{children}</View>
);

/** Farther than the notice is high at the largest text. */
const unmeasuredTravel = 400;

const styles = StyleSheet.create({
  // The action moves under the words when both do not fit on one line.
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingLeft: space[3],
    paddingRight: space[3],
    columnGap: space[1],
    minHeight: minimumTarget,
  },
  words: { flexGrow: 1, flexShrink: 1, minHeight: minimumTarget, justifyContent: 'center' },
  // As wide as the ring of the words that open something, so they stand in the same place.
  still: { padding: 2 },
  ring: { borderWidth: 2 },
  told: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  title: { flexShrink: 1 },
  action: { justifyContent: 'center' },
  actionBox: {
    minHeight: space[8],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[1],
    paddingHorizontal: space[2],
    borderRadius: radius.control,
  },
  cap: { overflow: 'hidden' },
  held: { position: 'absolute', left: 0, right: 0, top: 0 },
  pill: { borderRadius: space[6], overflow: 'hidden' },
});
