import type { LucideIcon } from 'lucide-react-native';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  AppState,
  Easing,
  type GestureResponderEvent,
  PanResponder,
  Pressable,
  StyleSheet,
  useAnimatedValue,
  View,
} from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { CircleCheck, X } from './icons';
import { LineBox } from './line-box';
import type { Member } from './palette';
import { minimumTarget, radius, space } from './space';
import { type MessageKind, messageKind } from './status';
import { Text } from './text';
import { useTheme } from './theme';

// The toast (adr-016 decision 19): a short notice over the screen that confirms what just happened. `useToast` gives
// the one call that raises it, and `ToastHost`, at the app's root, is the one place that shows it.

/** The options every toast takes, whatever its kind and however long it stays. */
interface ToastLook {
  readonly tone?: 'contrast' | 'surface';
  readonly place?: 'bottom' | 'top';
  readonly size?: 'regular' | 'compact';
  /** As wide as its words, or the screen less `space-4` each side. */
  readonly width?: 'words' | 'full';
}

/** A toast that leaves by itself, after 4 or 8 seconds. */
interface TimedToast extends ToastLook {
  readonly kind?: 'done' | 'notice';
  readonly stays?: 4 | 8;
  readonly symbol?: boolean;
  readonly closeMark?: boolean;
  /** A line along the lower edge that shortens as the time runs. */
  readonly timeLine?: boolean;
  /** One thing to do about it, as taking it back is, which also ends the toast. */
  readonly action?: { readonly label: string; readonly onPress: () => void };
}

/** A toast that stays until it is closed, so it always has its close mark and has no time to draw. */
interface StayingToast extends ToastLook {
  readonly kind?: 'done' | 'notice';
  readonly stays: 'until-closed';
  readonly symbol?: boolean;
  readonly closeMark?: true;
  readonly timeLine?: false;
  readonly action?: undefined;
}

/** A warning or an error: it always stays, and always shows its symbol. */
interface UrgentToast extends ToastLook {
  readonly kind: 'warning' | 'error';
  readonly stays?: 'until-closed';
  readonly symbol?: true;
  readonly closeMark?: true;
  readonly timeLine?: false;
  readonly action?: undefined;
}

export type ToastOptions = TimedToast | StayingToast | UrgentToast;

/** What a toast is when its options do not say. */
const toastDefaults: Required<Omit<TimedToast, 'action'>> = {
  kind: 'done',
  tone: 'contrast',
  place: 'bottom',
  size: 'regular',
  width: 'words',
  symbol: true,
  stays: 4,
  closeMark: false,
  timeLine: false,
};

/** Every option settled: the ones given, then the defaults, then what staying or urgency requires. */
const settle = (options: ToastOptions) => {
  const kind = options.kind ?? toastDefaults.kind;
  const urgent = kind === 'warning' || kind === 'error';
  const stays = urgent ? 'until-closed' : (options.stays ?? toastDefaults.stays);
  const staying = stays === 'until-closed';
  return {
    kind,
    urgent,
    tone: options.tone ?? toastDefaults.tone,
    place: options.place ?? toastDefaults.place,
    size: options.size ?? toastDefaults.size,
    width: options.width ?? toastDefaults.width,
    symbol: urgent || (options.symbol ?? toastDefaults.symbol),
    /** How long it stays, in milliseconds; undefined until closed. */
    time: staying ? undefined : stays * 1000,
    closeMark: staying || (options.closeMark ?? toastDefaults.closeMark),
    timeLine: !staying && (options.timeLine ?? toastDefaults.timeLine),
  };
};

const toastKind: {
  readonly [K in MessageKind | 'done']: { readonly icon: LucideIcon; readonly color: Member };
} = {
  done: { icon: CircleCheck, color: 'idle' },
  ...messageKind,
};

const sizes = {
  regular: { text: 'subhead', icon: 20, height: minimumTarget, padding: [space[3], space[4]] },
  compact: { text: 'footnote', icon: 16, height: 36, padding: [space[2], space[3]] },
} as const;

/** How far the touch area of something `height` high reaches beyond it on each side, to be 48. */
const reach = (height: number) => (minimumTarget - height) / 2;

/**
 * The toast as it is drawn, in place. A screen raises one with `useToast` instead; the catalogue draws it still, to
 * show each option.
 */
export const ToastStrip = ({
  words,
  options = {},
  timeLeft = 1,
  onClose,
}: {
  readonly words: string;
  readonly options?: ToastOptions;
  /** The share of its time that is left, from 1 to 0, which the time line draws. */
  readonly timeLeft?: number | Animated.Value;
  readonly onClose: () => void;
}) => {
  const { colors } = useTheme();
  const { kind, urgent, tone, size, width, symbol, closeMark, timeLine } = settle(options);
  const { text, icon, height, padding } = sizes[size];
  const contrast = tone === 'contrast';
  const ink = contrast ? 'primaryLabel' : 'textPrimary';
  return (
    <View
      style={[
        styles.strip,
        {
          minHeight: height,
          paddingVertical: padding[0],
          paddingHorizontal: padding[1],
          backgroundColor: colors[contrast ? 'primaryFill' : 'raised'],
        },
        contrast ? undefined : { borderWidth: 1, borderColor: colors.controlOutline },
        !contrast && urgent
          ? { borderLeftWidth: 4, borderLeftColor: colors[toastKind[kind].color] }
          : undefined,
      ]}
    >
      <View style={styles.line}>
        {symbol ? (
          <LineBox variant={text} style={styles.glyph}>
            <Icon
              icon={toastKind[kind].icon}
              size={icon}
              color={contrast ? ink : toastKind[kind].color}
            />
          </LineBox>
        ) : null}
        <Text variant={text} color={ink} style={width === 'full' ? styles.fill : styles.words}>
          {words}
        </Text>
        {options.action === undefined ? null : (
          <LineBox variant={text}>
            <Control
              role="button"
              name={options.action.label}
              onPress={() => {
                options.action?.onPress();
                onClose();
              }}
              radius={radius.tile}
              pressedFill={contrast ? 'primaryPressed' : 'pressed'}
              pressedOutline={ink}
              hitSlop={reach(height)}
              style={[styles.action, { minHeight: height }]}
            >
              <Text variant="label" color={ink} style={styles.actionLabel}>
                {options.action.label}
              </Text>
            </Control>
          </LineBox>
        )}
        {closeMark ? (
          <LineBox variant={text} style={[styles.glyph, { width: icon }]}>
            <Control
              role="button"
              name="Dismiss"
              onPress={onClose}
              radius={height / 2}
              pressedFill={contrast ? 'primaryPressed' : 'pressed'}
              pressedOutline={ink}
              hitSlop={reach(height)}
              style={[styles.mark, { minWidth: height, minHeight: height }]}
            >
              <Icon icon={X} size={icon} color={ink} />
            </Control>
          </LineBox>
        ) : null}
      </View>
      {timeLine ? (
        // Clipped to the strip's corners by a layer of its own, so the close mark's touch area is not.
        <View pointerEvents="none" style={styles.clip}>
          <Animated.View
            style={[
              styles.timeLine,
              { backgroundColor: colors[ink], transform: [{ scaleX: timeLeft }] },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
};

/** In over 200 ms and out over 150, fading while it moves 8 units (adr-016 decision 12). */
const enterTime = 200;
const leaveTime = 150;
const travel = space[2];

/**
 * How far, in units, or how fast, in units a millisecond, a slide toward the edge dismisses. Both are small, because a
 * thumb on a bottom toast has little screen left below it.
 */
const slideDistance = space[4];
const slideSpeed = 0.2;

interface Raised {
  readonly id: number;
  readonly words: string;
  readonly options: ToastOptions;
}

/**
 * One raised toast, from its entrance to its exit. Each raise mounts its own, so the timers of a toast that was
 * replaced end with it.
 */
const FloatingToast = ({
  toast: { id, words, options },
  onGone,
}: {
  readonly toast: Raised;
  readonly onGone: (id: number) => void;
}) => {
  const { place, size, width, time } = settle(options);
  /** 1 toward the bottom edge, -1 toward the top one. */
  const toEdge = place === 'bottom' ? 1 : -1;
  const [phase, setPhase] = useState<'entering' | 'shown' | 'leaving'>('entering');
  const [held, setHeld] = useState(false);
  const remaining = useRef(time ?? 0);
  const presence = useAnimatedValue(0);
  const slide = useAnimatedValue(0);
  const timeLeft = useAnimatedValue(1);
  const leave = useCallback(() => setPhase('leaving'), []);

  // Timers move the toast on, never the end of an animation, so a toast cannot be left behind by one that is cut short.
  useEffect(() => {
    if (phase === 'shown') return;
    const entering = phase === 'entering';
    const duration = entering ? enterTime : leaveTime;
    Animated.timing(presence, {
      toValue: entering ? 1 : 0,
      duration,
      useNativeDriver: true,
    }).start();
    const timer = setTimeout(() => (entering ? setPhase('shown') : onGone(id)), duration);
    return () => clearTimeout(timer);
  }, [phase, presence, onGone, id]);

  // The time runs only while the toast is fully in and no finger holds it.
  useEffect(() => {
    if (time === undefined || phase !== 'shown' || held) return;
    const from = performance.now();
    Animated.timing(timeLeft, {
      toValue: 0,
      duration: remaining.current,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
    const timer = setTimeout(leave, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (performance.now() - from));
      timeLeft.stopAnimation();
      timeLeft.setValue(remaining.current / time);
    };
  }, [time, phase, held, leave, timeLeft]);

  const [pan] = useState(() => {
    const settleBack = () =>
      Animated.timing(slide, { toValue: 0, duration: leaveTime, useNativeDriver: true }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) =>
        Math.abs(dy) > space[1] && Math.abs(dy) > Math.abs(dx),
      onPanResponderMove: (_, { dy }) => slide.setValue(toEdge * Math.max(0, toEdge * dy)),
      onPanResponderRelease: (_, { dy, vy }) => {
        const far = toEdge * dy > slideDistance;
        const fast = toEdge * dy > 0 && toEdge * vy > slideSpeed;
        if (far || fast) leave();
        else settleBack();
      },
      onPanResponderTerminate: settleBack,
    });
  });
  const release = (event: GestureResponderEvent) => {
    if (event.nativeEvent.touches.length === 0) setHeld(false);
  };

  const strip = <ToastStrip words={words} options={options} timeLeft={timeLeft} onClose={leave} />;
  return (
    <Animated.View
      {...pan.panHandlers}
      onTouchStart={() => setHeld(true)}
      onTouchEnd={release}
      onTouchCancel={release}
      style={[
        styles.floating,
        width === 'full' ? styles.full : undefined,
        {
          opacity: presence,
          transform: [
            {
              translateY: presence.interpolate({
                inputRange: [0, 1],
                outputRange: [toEdge * travel, 0],
              }),
            },
            { translateY: slide },
          ],
        },
      ]}
    >
      {time === undefined ? (
        strip
      ) : (
        <Pressable
          role="button"
          accessibilityLabel={words}
          onPress={leave}
          // A finger that held the toast to read it is not a tap when it lifts.
          onLongPress={() => {}}
          hitSlop={reach(sizes[size].height)}
        >
          {strip}
        </Pressable>
      )}
    </Animated.View>
  );
};

type RaiseToast = (words: string, options?: ToastOptions) => void;

const ToastContext = createContext<RaiseToast>(() => {
  throw new Error('A toast was raised with no ToastHost above it.');
});

/** The call that raises a toast over whatever screen is showing: its words, then any option that is not the default. */
export const useToast = (): RaiseToast => useContext(ToastContext);

/**
 * Shows the app's toasts over `children`, at most one that is timed and one that stays. It belongs above the navigator,
 * so a toast outlives the screen that raised it. With no toast it draws nothing, so nothing lies over the screen.
 */
export const ToastHost = ({
  topEdge,
  bottomEdge,
  outranked = false,
  children,
}: {
  /** Where the title bar ends, from the top of the screen. */
  readonly topEdge: number;
  /** The height of whatever holds the bottom of the screen: the system bar, the keyboard, a bar or a pinned button. */
  readonly bottomEdge: number;
  /** Whether something the person must read has taken the bottom edge: its arrival drops the timed toast. */
  readonly outranked?: boolean;
  readonly children: ReactNode;
}) => {
  const [toasts, setToasts] = useState<{ readonly staying?: Raised; readonly timed?: Raised }>({});
  const nextId = useRef(0);
  const raise = useCallback<RaiseToast>((words, options = {}) => {
    const toast = { id: nextId.current++, words, options };
    const slot = settle(options).time === undefined ? 'staying' : 'timed';
    setToasts((shown) => ({ ...shown, [slot]: toast }));
  }, []);
  const remove = useCallback((id: number) => {
    setToasts(({ staying, timed }) => ({
      staying: staying?.id === id ? undefined : staying,
      timed: timed?.id === id ? undefined : timed,
    }));
  }, []);

  // Timers and drawing stop in the background, so a timed toast left there would come back after its time.
  useEffect(() => {
    const change = AppState.addEventListener('change', (state) => {
      if (state === 'background') setToasts(({ staying }) => ({ staying }));
    });
    return () => change.remove();
  }, []);

  useEffect(() => {
    if (outranked) setToasts(({ staying }) => ({ staying }));
  }, [outranked]);

  // The staying toast is nearer its edge, and the timed one sits beyond it.
  const at = (place: 'top' | 'bottom') =>
    [toasts.staying, toasts.timed]
      .filter((toast) => toast !== undefined)
      .filter((toast) => settle(toast.options).place === place)
      .map((toast) => <FloatingToast key={toast.id} toast={toast} onGone={remove} />);
  const top = at('top');
  const bottom = at('bottom');
  return (
    <ToastContext.Provider value={raise}>
      {children}
      {top.length === 0 ? null : (
        <View pointerEvents="box-none" style={[styles.edge, { top: topEdge + space[2] }]}>
          <View pointerEvents="box-none" style={styles.stack}>
            {top}
          </View>
        </View>
      )}
      {bottom.length === 0 ? null : (
        <View pointerEvents="box-none" style={[styles.edge, { bottom: bottomEdge + space[2] }]}>
          <View pointerEvents="box-none" style={[styles.stack, styles.upward]}>
            {bottom}
          </View>
        </View>
      )}
    </ToastContext.Provider>
  );
};

const styles = StyleSheet.create({
  strip: { borderRadius: radius.control, justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  glyph: { alignItems: 'center' },
  words: { flexShrink: 1 },
  fill: { flex: 1 },
  mark: { alignItems: 'center' },
  action: { paddingHorizontal: space[2], alignItems: 'center' },
  actionLabel: { textDecorationLine: 'underline' },
  clip: { ...StyleSheet.absoluteFill, borderRadius: radius.control, overflow: 'hidden' },
  timeLine: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 3,
    transformOrigin: 'left',
  },
  edge: { position: 'absolute', left: space[4], right: space[4], alignItems: 'center' },
  stack: { width: '100%', maxWidth: 480, alignItems: 'center', gap: space[2] },
  upward: { flexDirection: 'column-reverse' },
  floating: { maxWidth: '100%' },
  full: { width: '100%' },
});
