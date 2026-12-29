import { StyleSheet, View } from 'react-native';
import { Button } from '../../design/button';
import { TextAction } from '../../design/link';
import { ModeCards } from '../../design/mode-cards';
import { minimumTarget, space } from '../../design/space';
import { Text } from '../../design/text';
import { useTheme } from '../../design/theme';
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
} from './messages';
import { useAppearance, useChooseAppearance } from './state';

/** How the app looks. Each choice shows at once, here and on every screen under this one. */
export default function Appearance() {
  const appearance = useAppearance();
  const toast = useToast();
  const choose = useChooseAppearance(() => toast(notKeptText, { kind: 'error', tone: 'surface' }));
  const { mode: shown } = useTheme();
  const { mode } = appearance;
  const modeChanged = mode !== defaultAppearance.mode;
  const resetMode = () => void choose({ ...appearance, mode: defaultAppearance.mode });
  return (
    <ScreenScroll gap={space[6]}>
      <View>
        <View style={styles.heading}>
          <Text variant="subhead" color="textSecondary">
            {modeTitle}
          </Text>
          {modeChanged ? (
            <TextAction label={resetLabel} name={resetModeName} onPress={resetMode} />
          ) : null}
        </View>
        <ModeCards
          names={modeNames}
          value={mode}
          onChange={(next) => void choose({ ...appearance, mode: next })}
        />
        <Text variant="footnote" color="textSecondary" style={styles.line}>
          {modeLine(mode, shown)}
        </Text>
      </View>
      {modeChanged ? (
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

const styles = StyleSheet.create({
  // As tall with the reset as without it, so the cards stay under the finger that chose one.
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
