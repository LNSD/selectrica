import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { shortDelay } from './delay';
import { Icon, type IconSize } from './icon';
import { LoaderCircle } from './icons';
import type { Member } from './palette';
import { space } from './space';
import { Text } from './text';

/**
 * Where a busy control or area is in its wait: not busy, busy for under the short delay, or busy past it, when its
 * task text shows (adr-016 decision 13).
 */
export type BusyPhase = 'idle' | 'early' | 'late';

export const useBusyPhase = (busy: boolean): BusyPhase => {
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!busy) return;
    const timer = setTimeout(() => setLate(true), shortDelay);
    return () => clearTimeout(timer);
  }, [busy]);
  return busy ? (late ? 'late' : 'early') : 'idle';
};

/**
 * Whether the ring, and a time that counts, stand still: only in a development build that Metro serves with EXPO_PUBLIC_STILL_BUSY_RING=1, as the
 * self-hosted device journey does. Android cannot read the screen while one moves.
 */
export const motionStandsStill = () => __DEV__ && process.env.EXPO_PUBLIC_STILL_BUSY_RING === '1';

/** An open ring that turns once a second (adr-016 decision 8). */
export const BusyIndicator = ({
  size,
  color,
}: {
  readonly size: IconSize;
  readonly color: Member;
}) => {
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (motionStandsStill()) return;
    const loop = Animated.loop(
      Animated.timing(turn, {
        toValue: 1,
        duration: 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn]);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <Icon icon={LoaderCircle} size={size} color={color} />
    </Animated.View>
  );
};

/** A busy indicator and, once `late`, the task text beside it in text secondary. */
export const TaskText = ({
  late,
  size,
  text,
  variant,
}: {
  readonly late: boolean;
  readonly size: IconSize;
  readonly text: string;
  readonly variant: 'body' | 'footnote';
}) => (
  <>
    <BusyIndicator size={size} color="textSecondary" />
    {late ? (
      <Text variant={variant} color="textSecondary">
        {text}
      </Text>
    ) : null}
  </>
);

/**
 * A wait with nothing else to show: its busy indicator at once, then its task text from the short delay (adr-016
 * decision 13). An `area` is a loading area, `space-12` from the top; a `line` is a list end or
 * a refresh.
 */
export const Waiting = ({
  mode,
  text,
}: {
  readonly mode: 'area' | 'line';
  readonly text: string;
}) => {
  const late = useBusyPhase(true) === 'late';
  return (
    <View style={mode === 'area' ? styles.area : styles.line}>
      <TaskText
        late={late}
        size={mode === 'area' ? 24 : 16}
        variant={mode === 'area' ? 'body' : 'footnote'}
        text={text}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  area: { marginTop: space[12], alignItems: 'center', gap: space[3] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
