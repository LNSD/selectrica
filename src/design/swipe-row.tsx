import * as Haptics from 'expo-haptics';
import type { LucideIcon } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  useAnimatedValue,
  useWindowDimensions,
  View,
} from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** One thing a swipe offers to do. */
export interface SwipeAction {
  readonly label: string;
  /** What a screen reader says, which names what it is done to. */
  readonly name: string;
  readonly icon: LucideIcon;
  readonly tone: 'plain' | 'main' | 'danger';
  readonly onPress: () => void;
}

const tones = {
  plain: { fill: 'selected', ink: 'textPrimary' },
  main: { fill: 'primaryFill', ink: 'primaryLabel' },
  danger: { fill: 'selected', ink: 'exit' },
} as const satisfies { readonly [T in SwipeAction['tone']]: object };

/** How wide one action is. */
const slot = 72;
/** How far a finger moves before the row follows, and how much more sideways than up or down. */
const slop = space[3];
const sideways = 2;
/** The strip along each side of the screen that Android's Back starts in, where no swipe does. */
const backStrip = space[8];
/** The share of the actions' width after which the row stays open. */
const latches = 0.42;
/** How far past the actions, and over what share of the row, a long swipe does the one at the edge. */
const pastActions = 44;
const longShare = 0.58;
/** How fast, in units a millisecond, a flick opens or closes it however short it is. */
const flick = 0.3;
/** Whether a finger moves the row: sideways enough, to the left unless it is open, and not from where Back starts. */
const startsSwipe = ({
  dx,
  dy,
  startX,
  windowWidth,
  isOpen,
}: {
  readonly dx: number;
  readonly dy: number;
  readonly startX: number;
  readonly windowWidth: number;
  readonly isOpen: boolean;
}) =>
  (isOpen || dx < 0) &&
  Math.abs(dx) > slop &&
  Math.abs(dx) > sideways * Math.abs(dy) &&
  startX > backStrip &&
  startX < windowWidth - backStrip;
/** Whether a row moved this far aside does the action at its edge once the finger lifts. */
const isLongSwipe = ({
  aside,
  actionsWidth,
  rowWidth,
}: {
  readonly aside: number;
  readonly actionsWidth: number;
  readonly rowWidth: number;
}) => aside >= Math.max(actionsWidth + pastActions, longShare * rowWidth);
/** Whether a row let go short of that stays open. A flick decides however short it is; `speed` is below 0 to the left. */
const staysOpen = ({
  aside,
  actionsWidth,
  speed,
}: {
  readonly aside: number;
  readonly actionsWidth: number;
  readonly speed: number;
}) => speed < -flick || (speed <= flick && aside > latches * actionsWidth);
const settleTime = 180;
const leaveTime = 220;
const closeTime = 180;
/** How long a row takes to leave, for whoever keeps it drawn until then. */
export const rowLeaveTime = leaveTime + closeTime;

/**
 * A row that a finger moves aside to the left, which uncovers its `actions`. A short swipe leaves it open to tap one; a
 * long one does the last, at the edge, as the finger lifts, and coming back before that does nothing. It follows a finger
 * that moves sideways, so a scroll never moves it, and one the system takes away puts it back with nothing done.
 *
 * One row is open at a time, so who draws them holds which: `onOpen` and `onClose` tell of what the finger did. A row that
 * `isLeaving` slides off and closes its gap, and comes back once it no longer is.
 */
export const SwipeRow = ({
  actions,
  isOpen,
  onOpen,
  onClose,
  isLeaving,
  children,
}: {
  readonly actions: readonly [SwipeAction, SwipeAction];
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  readonly onClose: () => void;
  readonly isLeaving: boolean;
  readonly children: ReactNode;
}) => {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const actionsWidth = actions.length * slot;
  const [aside, edge] = actions;
  const offset = useAnimatedValue(isOpen ? -actionsWidth : 0);
  const height = useAnimatedValue(1);
  const [size, setSize] = useState({ width: 0, height: 0 });
  /** Whether a finger moves it, or it has not come to rest since. */
  const [isMoving, setIsMoving] = useState(false);
  const [isArmed, setIsArmed] = useState(false);
  const [isLeavingOrReturning, setIsLeavingOrReturning] = useState(false);

  const rest = (at: number) => {
    Animated.timing(offset, { toValue: at, duration: settleTime, useNativeDriver: false }).start(
      ({ finished }) => {
        if (finished) setIsMoving(false);
      },
    );
  };

  // What the gesture reads, which is made once and outlives each render.
  const now = { edge, isOpen, isLeaving, onOpen, onClose, size, windowWidth, rest };
  const latest = useRef(now);
  latest.current = now;
  const [pan] = useState(() => {
    const drag = { from: 0, at: 0, isArmed: false, hasTold: false };
    const arm = (isArmed: boolean) => {
      if (drag.isArmed === isArmed) return;
      drag.isArmed = isArmed;
      setIsArmed(isArmed);
      // Once a swipe, however often the finger goes back and forth.
      if (isArmed && !drag.hasTold) {
        drag.hasTold = true;
        void Haptics.selectionAsync().catch(() => {});
      }
    };
    const restAt = (isOpen: boolean) => latest.current.rest(isOpen ? -actionsWidth : 0);
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy, moveX, numberActiveTouches }) => {
        const { isOpen, isLeaving, windowWidth } = latest.current;
        return (
          !isLeaving &&
          numberActiveTouches === 1 &&
          startsSwipe({ dx, dy, startX: moveX - dx, windowWidth, isOpen })
        );
      },
      // A scroll cannot take the row back once it moves, or a swipe would end half way.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const from = latest.current.isOpen ? -actionsWidth : 0;
        Object.assign(drag, { from, at: from, isArmed: false, hasTold: false });
        setIsMoving(true);
      },
      onPanResponderMove: (_, { dx }) => {
        drag.at = Math.min(0, drag.from + dx);
        offset.setValue(drag.at);
        arm(isLongSwipe({ aside: -drag.at, actionsWidth, rowWidth: latest.current.size.width }));
      },
      onPanResponderRelease: (_, { vx }) => {
        const { edge, onOpen, onClose } = latest.current;
        const isLong = drag.isArmed;
        arm(false);
        if (isLong) {
          restAt(false);
          onClose();
          edge.onPress();
          return;
        }
        const opens = staysOpen({ aside: -drag.at, actionsWidth, speed: vx });
        restAt(opens);
        if (opens) onOpen();
        else onClose();
      },
      onPanResponderTerminate: () => {
        arm(false);
        restAt(latest.current.isOpen);
      },
    });
  });

  const wasOpen = useRef(isOpen);
  useEffect(() => {
    if (wasOpen.current === isOpen) return;
    wasOpen.current = isOpen;
    setIsMoving(true);
    latest.current.rest(isOpen ? -actionsWidth : 0);
  }, [isOpen, actionsWidth]);

  const wasLeaving = useRef(false);
  useEffect(() => {
    if (wasLeaving.current === isLeaving) return;
    wasLeaving.current = isLeaving;
    const slide = (toValue: number) =>
      Animated.timing(offset, { toValue, duration: leaveTime, useNativeDriver: false });
    const fold = (toValue: number) =>
      Animated.timing(height, { toValue, duration: closeTime, useNativeDriver: false });
    setIsMoving(true);
    setIsLeavingOrReturning(true);
    if (isLeaving) Animated.sequence([slide(-latest.current.size.width), fold(0)]).start();
    else
      Animated.sequence([fold(1), slide(0)]).start(({ finished }) => {
        if (!finished) return;
        setIsLeavingOrReturning(false);
        setIsMoving(false);
      });
  }, [isLeaving, offset, height]);

  // The one at the edge takes what the row uncovers beyond the actions, and all of it once a long swipe would do it.
  const uncovered = Animated.multiply(offset, -1);
  const edgeWidth =
    isArmed || isLeavingOrReturning
      ? uncovered
      : uncovered.interpolate({
          inputRange: [0, actionsWidth, actionsWidth + 1],
          outputRange: [slot, slot, slot + 1],
          extrapolateLeft: 'clamp',
        });
  return (
    <Animated.View
      onLayout={({ nativeEvent: { layout } }) => {
        if (!isLeavingOrReturning && layout.width > 0)
          setSize({ width: layout.width, height: layout.height });
      }}
      style={[
        styles.row,
        isLeavingOrReturning && size.height > 0
          ? { height: height.interpolate({ inputRange: [0, 1], outputRange: [0, size.height] }) }
          : undefined,
      ]}
    >
      {isOpen || isMoving ? (
        <View style={styles.actions}>
          {isArmed || isLeavingOrReturning ? null : (
            <View style={{ width: slot }}>
              <Button action={aside} />
            </View>
          )}
          <Animated.View style={{ width: edgeWidth }}>
            <Button action={edge} />
          </Animated.View>
        </View>
      ) : null}
      <Animated.View
        testID="swipe-row"
        {...pan.panHandlers}
        style={{ backgroundColor: colors.background, transform: [{ translateX: offset }] }}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
};

const Button = ({
  action: { label, name, icon, tone, onPress },
}: {
  readonly action: SwipeAction;
}) => {
  const { colors } = useTheme();
  const { fill, ink } = tones[tone];
  return (
    <Control
      role="button"
      name={name}
      onPress={onPress}
      pressedFill={fill}
      pressedOutline={ink}
      radius={0}
      style={[styles.action, { backgroundColor: colors[fill] }]}
    >
      <View style={styles.said}>
        <Icon icon={icon} size={20} color={ink} />
        <Text variant="footnote" color={ink} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  row: { overflow: 'hidden' },
  actions: { ...StyleSheet.absoluteFill, flexDirection: 'row', justifyContent: 'flex-end' },
  action: { flex: 1, overflow: 'hidden' },
  said: { alignItems: 'center', gap: space[1] },
});
