import { type ComponentRef, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { BarCards } from '../../design/bar-cards';
import { Button } from '../../design/button';
import { TextAction } from '../../design/link';
import { ModeCards } from '../../design/mode-cards';
import { minimumTarget, space } from '../../design/space';
import { Text } from '../../design/text';
import { type ThemePair, useTheme } from '../../design/theme';
import { ThemePicker } from '../../design/theme-picker';
import { useToast } from '../../design/toast';
import { defaultAppearance } from '../../services/appearance';
import { ScreenScroll } from '../screen-scroll';
import {
  barLines,
  barNames,
  barNote,
  barTitle,
  modeLine,
  modeNames,
  modeTitle,
  nothingChangedText,
  notKeptText,
  resetAllLabel,
  resetBarName,
  resetDoneText,
  resetLabel,
  resetModeName,
  resetTextName,
  resetThemeName,
  textLine,
  textTitle,
  themeLine,
  themeNames,
  themeTitle,
} from './messages';
import { themesOf, useAppearance, useChooseAppearance } from './state';
import { TextChoices } from './text-choices';

/** How the app looks. Each choice shows at once, here and on every screen under this one. */
export default function Appearance() {
  const appearance = useAppearance();
  const toast = useToast();
  const choose = useChooseAppearance(() => toast(notKeptText, { kind: 'error', tone: 'surface' }));
  const { mode: shown } = useTheme();
  const { mode, lightTheme, darkTheme, textSize, font, bar } = appearance;
  const held = useHeldInPlace();
  const themes = themesOf(appearance);
  const chooseMode = (next: typeof mode) => void choose({ ...appearance, mode: next });
  const chooseThemes = ({ light, dark }: ThemePair) =>
    void choose({ ...appearance, lightTheme: light, darkTheme: dark });
  const chooseBar = (next: typeof bar) => void choose({ ...appearance, bar: next });
  const modeChanged = mode !== defaultAppearance.mode;
  const themeChanged =
    lightTheme !== defaultAppearance.lightTheme || darkTheme !== defaultAppearance.darkTheme;
  const textChanged = textSize !== defaultAppearance.textSize || font !== defaultAppearance.font;
  const barChanged = bar !== defaultAppearance.bar;
  return (
    // Each heading brings space of its own. With more here, the Navigation cards open below the fold of a common phone.
    <ScreenScroll gap={space[3]} ref={held.page} onScroll={held.onScroll}>
      <Section
        title={modeTitle}
        line={modeLine(mode, shown)}
        resetName={resetModeName}
        onReset={modeChanged ? () => chooseMode(defaultAppearance.mode) : undefined}
      >
        <ModeCards names={modeNames} themes={themes} value={mode} onChange={chooseMode} />
      </Section>
      <Section
        title={themeTitle}
        line={themeLine}
        resetName={resetThemeName}
        onReset={themeChanged ? () => chooseThemes(themesOf(defaultAppearance)) : undefined}
      >
        <ThemePicker names={themeNames} value={themes} onChange={chooseThemes} />
      </Section>
      <Section
        title={barTitle}
        line={barNote}
        resetName={resetBarName}
        onReset={barChanged ? () => chooseBar(defaultAppearance.bar) : undefined}
      >
        <BarCards names={barNames} lines={barLines} value={bar} onChange={chooseBar} />
      </Section>
      <Section
        title={textTitle}
        line={textLine}
        resetName={resetTextName}
        onReset={
          textChanged
            ? () =>
                void choose({
                  ...appearance,
                  textSize: defaultAppearance.textSize,
                  font: defaultAppearance.font,
                })
            : undefined
        }
      >
        <TextChoices
          value={{ textSize, font }}
          controls={held.view}
          onChange={(text) => {
            held.hold();
            void choose({ ...appearance, ...text });
          }}
        />
      </Section>
      <View ref={held.end} style={{ paddingBottom: held.room }}>
        {modeChanged || themeChanged || textChanged || barChanged ? (
          <Button
            kind="secondary"
            label={resetAllLabel}
            onPress={() => {
              void choose(defaultAppearance);
              toast(resetDoneText);
            }}
          />
        ) : (
          <Text variant="footnote" color="textSecondary" style={styles.unchanged}>
            {nothingChangedText}
          </Text>
        )}
      </View>
    </ScreenScroll>
  );
}

/**
 * Keeps a view where it is on the screen while the page's text changes: everything above it grows or shrinks, and the next
 * tap must still meet the button under the finger. `hold` is called just before the change, and the render that brings it
 * puts the view back. `measureInWindow` calls back before it returns, so `hold` has the place before anything changes and
 * the page scrolls before the new text is drawn.
 *
 * What is under the view can shrink too, and at the end of the page that leaves too little to scroll. `room` is the space
 * to add at the page's `end` to make up for it.
 */
const useHeldInPlace = () => {
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const view = useRef<ComponentRef<typeof View>>(null);
  const scrolled = useRef(0);
  const end = useRef<ComponentRef<typeof View>>(null);
  const [room, setRoom] = useState(0);
  const heldAt = useRef<{ readonly y: number; readonly under: number }>(undefined);
  /** Where the view is, and how far under it the page ends. */
  const measure = (then: (place: { readonly y: number; readonly under: number }) => void) =>
    view.current?.measureInWindow((_x, y) =>
      end.current?.measureInWindow((_endX, endY, _width, height) =>
        then({ y, under: endY + height - y }),
      ),
    );
  useLayoutEffect(() => {
    const from = heldAt.current;
    heldAt.current = undefined;
    if (from === undefined) return;
    measure(({ y, under }) => {
      setRoom((room) => Math.max(0, room + from.under - under));
      if (y === from.y) return;
      const to = Math.max(0, scrolled.current + y - from.y);
      const scroll = () => {
        scrolled.current = to;
        page.current?.scrollTo({ y: to, animated: false });
      };
      scroll();
      // Android scrolls before it lays out what was drawn with it, so near the end of the page the first call stops at
      // the end of the smaller text. The next frame can still come before that layout. The one after it
      // did not in any measurement on an emulator.
      requestAnimationFrame(() => requestAnimationFrame(scroll));
    });
  });
  return {
    page,
    view,
    end,
    room,
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrolled.current = nativeEvent.contentOffset.y;
    },
    hold: () =>
      measure((place) => {
        heldAt.current = place;
      }),
  };
};

/** One choice under its title, and a line on what it does. It offers a reset only when given one. */
const Section = ({
  title,
  line,
  resetName,
  onReset,
  children,
}: {
  readonly title: string;
  readonly line: string;
  readonly resetName: string;
  readonly onReset: (() => void) | undefined;
  readonly children: ReactNode;
}) => (
  <View>
    <View style={styles.heading}>
      <Text variant="subhead" color="textSecondary">
        {title}
      </Text>
      {onReset === undefined ? null : (
        <TextAction label={resetLabel} name={resetName} onPress={onReset} />
      )}
    </View>
    {children}
    <Text variant="footnote" color="textSecondary" style={styles.line}>
      {line}
    </Text>
  </View>
);

const styles = StyleSheet.create({
  // As tall with the reset as without it, so what is under it stays under the finger that chose one.
  heading: {
    minHeight: minimumTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[4],
  },
  line: { marginTop: space[2], marginHorizontal: space[4] },
  unchanged: { textAlign: 'center' },
});
