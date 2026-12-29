import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { colorsOf, type Mode, type ThemeName } from './palette';
import { radius, space } from './space';
import { Text } from './text';
import { type ModePreference, type ThemePair, useTheme } from './theme';

const choices = ['system', 'light', 'dark'] as const satisfies ReadonlyArray<ModePreference>;

/** The sides of the palette a card's phone is drawn in: half in each where the choice can show either. */
const sidesOf: Readonly<Record<ModePreference, ReadonlyArray<Mode>>> = {
  system: ['L', 'D'],
  light: ['L'],
  dark: ['D'],
};

/**
 * The choice of light, dark or what the phone does: three cards side by side, each a small phone drawn in the theme
 * chosen for the side it stands for. The chosen one is told by a heavier outline, a fill and a bold name. A tap on it
 * changes nothing.
 */
export const ModeCards = ({
  names,
  themes,
  value,
  onChange,
}: {
  readonly names: Readonly<Record<ModePreference, string>>;
  readonly themes: ThemePair;
  readonly value: ModePreference;
  readonly onChange: (value: ModePreference) => void;
}) => {
  const { colors } = useTheme();
  return (
    <View role="radiogroup" style={styles.cards}>
      {choices.map((choice) => {
        const chosen = choice === value;
        return (
          <Control
            key={choice}
            role="radio"
            name={names[choice]}
            checked={chosen}
            onPress={() => {
              if (!chosen) onChange(choice);
            }}
            radius={radius.control}
            style={[styles.card, { backgroundColor: chosen ? colors.selected : colors.raised }]}
          >
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                styles.outline,
                chosen
                  ? { borderWidth: 2, borderColor: colors.primaryFill }
                  : { borderWidth: 1, borderColor: colors.controlOutline },
              ]}
            />
            <View style={[styles.phone, { borderColor: colors.controlOutline }]}>
              {sidesOf[choice].map((side) => (
                <Screen key={side} side={side} theme={side === 'D' ? themes.dark : themes.light} />
              ))}
            </View>
            <Text
              variant={chosen ? 'footnoteStrong' : 'footnote'}
              color={chosen ? 'textPrimary' : 'textSecondary'}
              style={styles.name}
            >
              {names[choice]}
            </Text>
          </Control>
        );
      })}
    </View>
  );
};

/** What the small phone shows, in one side of a theme: a title, two lines of text and a button. */
const Screen = ({ side, theme }: { readonly side: Mode; readonly theme: ThemeName }) => {
  const colors = colorsOf(theme, side);
  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.title}>
        <View style={[styles.mark, { backgroundColor: colors.accent }]} />
        <View style={[styles.bar, styles.fill, { backgroundColor: colors.textSecondary }]} />
      </View>
      <View style={[styles.bar, { backgroundColor: colors.textPrimary }]} />
      <View style={[styles.bar, styles.short, { backgroundColor: colors.textSecondary }]} />
      <View style={[styles.button, { backgroundColor: colors.primaryFill }]} />
    </View>
  );
};

const styles = StyleSheet.create({
  cards: { flexDirection: 'row', gap: space[2] },
  card: { flex: 1, alignItems: 'center', gap: space[2], padding: space[3] },
  outline: { borderRadius: radius.control },
  phone: {
    width: 48,
    height: 80,
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: radius.tile,
    overflow: 'hidden',
  },
  screen: { flex: 1, gap: space[2], padding: space[1], paddingTop: space[2] },
  title: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  mark: { width: 4, height: 4, borderRadius: 2 },
  bar: { height: 3, borderRadius: 2 },
  fill: { flex: 1 },
  short: { width: '60%' },
  button: { height: 10, borderRadius: 5, marginTop: 'auto', marginBottom: space[1] },
  name: { textAlign: 'center' },
});
