import { useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { Control } from '../../design/control';
import { Icon } from '../../design/icon';
import { ChevronRight } from '../../design/icons';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { useTheme } from '../../design/theme';
import { type Listed, sharedNames } from '../../services/workspace';
import { WorkspaceAvatar } from './avatar';
import { barName, fullName, switchText } from './messages';
import { isSwipe, neighbour, type Step, stepOnRelease, stepUnder } from './swipe';

/** How long the name takes to settle once the finger lifts, in milliseconds. */
const settleDuration = 200;

/** A line with nothing to see, as tall as any other. */
const blank = '\u00a0';

/** A name, with the slug below it when there is one, each cut short to one line. */
const Lines = ({ name, slug }: { readonly name: string; readonly slug?: string | undefined }) => (
  <>
    <Text variant="heading" role="none" numberOfLines={1}>
      {name}
    </Text>
    {slug === undefined ? null : (
      <Text variant="subhead" color="textSecondary" numberOfLines={1}>
        {slug}
      </Text>
    )}
  </>
);

/** A workspace as the bar shows it: its avatar and its name, with the slug when its name is shared. */
const Label = ({ workspace, shared }: { readonly workspace: Listed; readonly shared: boolean }) => (
  <View style={styles.label}>
    <WorkspaceAvatar workspace={workspace} />
    <View style={styles.name}>
      <Lines name={workspace.name} slug={shared ? workspace.slug : undefined} />
    </View>
  </View>
);

/** The three workspaces a swipe moves between, as they were when it began. */
type Slide = Readonly<Record<Step, Listed>>;

/**
 * The swipe's state. Names stand side by side at whole places and `position` is the place in view, so a swipe that
 * ends one place on leaves everything where it is drawn and only `place` moves.
 */
const useSwipe = (
  workspaces: ReadonlyArray<Listed>,
  workspace: Listed,
  onShow: (id: WorkspaceId) => void,
) => {
  const [width, setWidth] = useState(0);
  const [drawn, setDrawn] = useState<{ readonly place: number; readonly slide?: Slide }>({
    place: 0,
  });
  const position = useRef(new Animated.Value(0)).current;
  // The running swipe between touches: where it began, what it moves between and the step it shows.
  const swipe = useRef<{ place: number; slide?: Slide; shown: Step }>({ place: 0, shown: 0 });
  // The pan responder is made once, so it reads the values of the last render here.
  const latest = useRef({ workspaces, workspace, onShow, width });
  latest.current = { workspaces, workspace, onShow, width };

  const [pan] = useState(() => {
    // React Native counts `dx` from where the bar took the drag over. The swipe counts from where the finger came down,
    // so one brought back there has gone nowhere.
    let takenAt = 0;
    const show = (step: Step) => {
      const { slide, shown } = swipe.current;
      if (slide === undefined || step === shown) return;
      swipe.current.shown = step;
      latest.current.onShow(slide[step].id);
    };
    /** Ends the swipe at rest on the workspace it shows. */
    const rest = () => {
      const place = swipe.current.place + swipe.current.shown;
      swipe.current = { place, shown: 0 };
      position.setValue(place);
      setDrawn({ place });
    };
    const settle = (step: Step) => {
      show(step);
      Animated.timing(position, {
        toValue: swipe.current.place + swipe.current.shown,
        duration: settleDuration,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) rest();
      });
    };
    return PanResponder.create({
      // Taken with one workspace too, though nothing moves: left to the button, its lift would count as a tap.
      onMoveShouldSetPanResponder: (_, drag) => {
        takenAt = drag.dx;
        return latest.current.width > 0 && isSwipe(drag);
      },
      onPanResponderGrant: () => {
        // A swipe made while the last one settles starts from where that one was going.
        position.stopAnimation();
        rest();
        const { workspaces, workspace } = latest.current;
        if (workspaces.length < 2) return;
        const previous = neighbour(workspaces, workspace.id, -1);
        const next = neighbour(workspaces, workspace.id, 1);
        if (previous === undefined || next === undefined) return;
        swipe.current.slide = { [-1]: previous, 0: workspace, 1: next } as Slide;
        setDrawn({ place: swipe.current.place, slide: swipe.current.slide });
      },
      onPanResponderMove: (_, { dx }) => {
        const { width } = latest.current;
        if (swipe.current.slide === undefined) return;
        const moved = takenAt + dx;
        show(stepUnder(moved, width));
        position.setValue(swipe.current.place - Math.max(-1, Math.min(1, moved / width)));
      },
      onPanResponderRelease: ({ nativeEvent }, { dx, moveX, vx }) => {
        // `dx` ends at the last move, which Android may have guessed past where the finger lifts.
        const lifted = takenAt + dx + nativeEvent.pageX - moveX;
        settle(stepOnRelease(lifted, vx, latest.current.width));
      },
      // The list may not take a swipe over; a system gesture may, and then nothing switches.
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: () => settle(0),
    });
  });

  return { width, setWidth, drawn, position, handlers: pan.panHandlers };
};

/**
 * The chosen workspace, named above its agents, and the two ways to another (prd-007): a tap opens the
 * picker, and a swipe left or right shows the next or the previous one in the picker's order. The name follows the
 * finger and settles.
 */
export const WorkspaceBar = ({
  workspaces,
  workspace,
  onPress,
  onShow,
}: {
  readonly workspaces: ReadonlyArray<Listed>;
  readonly workspace: Listed;
  readonly onPress: () => void;
  readonly onShow: (id: WorkspaceId) => void;
}) => {
  const { colors } = useTheme();
  const shared = sharedNames(workspaces);
  const { width, setWidth, drawn, position, handlers } = useSwipe(workspaces, workspace, onShow);
  const { place, slide } = drawn;

  // At rest the one name is the chosen workspace's, whatever chose it.
  const labels =
    slide === undefined
      ? [{ at: place, workspace }]
      : ([-1, 0, 1] as const).map((step) => ({ at: place + step, workspace: slide[step] }));

  return (
    <View testID="workspace-bar" {...handlers} style={{ backgroundColor: colors.background }}>
      <Control
        role="button"
        name={barName(
          fullName(workspace.name, shared.has(workspace.id) ? workspace.slug : undefined),
        )}
        onPress={onPress}
        radius={0}
        style={[styles.bar, { borderBottomColor: colors.separator }]}
      >
        <View style={styles.line}>
          {shared.size > 0 ? (
            // Holds the height of a name with its slug, so the bar is as tall for the workspaces that show none.
            <View testID="workspace-bar-height" style={styles.height}>
              <Lines name={blank} slug={blank} />
            </View>
          ) : null}
          <View
            testID="workspace-names"
            style={styles.names}
            onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
          >
            {labels.map(({ at, workspace }, index) => (
              <Animated.View
                key={at}
                style={
                  width === 0
                    ? styles.unmeasured
                    : {
                        width,
                        // Undoes the row's layout, so every name starts at the left edge and only `translateX` places it.
                        left: -index * width,
                        transform: [
                          { translateX: Animated.multiply(Animated.subtract(at, position), width) },
                        ],
                      }
                }
              >
                <Label workspace={workspace} shared={shared.has(workspace.id)} />
              </Animated.View>
            ))}
          </View>
          <View style={styles.switch}>
            <Text variant="label">{switchText}</Text>
            <Icon icon={ChevronRight} size={20} color="textSecondary" />
          </View>
        </View>
      </Control>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: { paddingVertical: space[3], borderBottomWidth: StyleSheet.hairlineWidth },
  line: { flexDirection: 'row', alignItems: 'center' },
  // Clipped, so a name slides out at the screen's edge and in from beside "Switch".
  // Each name moves by itself: Android counts a name as hidden when the view that holds it has moved out of the clip.
  names: { flex: 1, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  height: { width: 0 },
  unmeasured: { flex: 1 },
  label: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[4] },
  name: { flex: 1 },
  switch: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingRight: space[4] },
});
