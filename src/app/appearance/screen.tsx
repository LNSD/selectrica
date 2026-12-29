import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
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
  modeLine,
  modeNames,
  modeTitle,
  nothingChangedText,
  notKeptText,
  resetAllLabel,
  resetDoneText,
  resetLabel,
  resetModeName,
  resetThemeName,
  themeLine,
  themeNames,
  themeTitle,
} from './messages';
import { themesOf, useAppearance, useChooseAppearance } from './state';

/** How the app looks. Each choice shows at once, here and on every screen under this one. */
export default function Appearance() {
  const appearance = useAppearance();
  const toast = useToast();
  const choose = useChooseAppearance(() => toast(notKeptText, { kind: 'error', tone: 'surface' }));
  const { mode: shown } = useTheme();
  const { mode, lightTheme, darkTheme } = appearance;
  const themes = themesOf(appearance);
  const chooseThemes = ({ light, dark }: ThemePair) =>
    void choose({ ...appearance, lightTheme: light, darkTheme: dark });
  const modeChanged = mode !== defaultAppearance.mode;
  const themeChanged =
    lightTheme !== defaultAppearance.lightTheme || darkTheme !== defaultAppearance.darkTheme;
  return (
    <ScreenScroll gap={space[6]}>
      <Section
        title={modeTitle}
        line={modeLine(mode, shown)}
        resetName={resetModeName}
        onReset={
          modeChanged
            ? () => void choose({ ...appearance, mode: defaultAppearance.mode })
            : undefined
        }
      >
        <ModeCards
          names={modeNames}
          themes={themes}
          value={mode}
          onChange={(next) => void choose({ ...appearance, mode: next })}
        />
      </Section>
      <Section
        title={themeTitle}
        line={themeLine}
        resetName={resetThemeName}
        onReset={themeChanged ? () => chooseThemes(themesOf(defaultAppearance)) : undefined}
      >
        <ThemePicker names={themeNames} value={themes} onChange={chooseThemes} />
      </Section>
      {modeChanged || themeChanged ? (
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
    </ScreenScroll>
  );
}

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
