import { StyleSheet, View } from 'react-native';
import { RowCard } from './card-rows';
import { Control } from './control';
import { Icon } from './icon';
import { Check, Moon, Sun } from './icons';
import { type ThemeName, themeNames } from './palette';
import { radius, space } from './space';
import { Text } from './text';
import { type ThemePair, ThemeProvider, useTheme } from './theme';

type Side = keyof ThemePair;

const sides = [
  { side: 'light', mode: 'L', title: 'Light' },
  { side: 'dark', mode: 'D', title: 'Dark' },
] as const;

/**
 * The choice of a theme for light and one for dark: a row for each theme with a key for each side, and one key chosen in
 * each column. A tap on a key changes its side alone, and one on a theme's name sets both. A key is drawn in what it
 * stands for, and a heavier outline and a check tell the chosen one. The side in use says so in its heading.
 */
export const ThemePicker = ({
  names,
  value,
  onChange,
}: {
  readonly names: Readonly<Record<ThemeName, string>>;
  readonly value: ThemePair;
  readonly onChange: (value: ThemePair) => void;
}) => {
  const { mode: inUse } = useTheme();
  const choose = (next: ThemePair) => {
    if (next.light !== value.light || next.dark !== value.dark) onChange(next);
  };
  return (
    <View>
      <View style={[styles.row, styles.headings]}>
        {sides.map(({ side, mode, title }) => (
          <Text
            key={side}
            variant={mode === inUse ? 'footnoteStrong' : 'footnote'}
            color={mode === inUse ? 'textPrimary' : 'textSecondary'}
            style={styles.heading}
          >
            {mode === inUse ? `${title} · now` : title}
          </Text>
        ))}
      </View>
      <RowCard>
        {themeNames.map((theme) => (
          <View key={theme} style={styles.row}>
            <Control
              role="button"
              name={`${names[theme]}, light and dark`}
              onPress={() => choose({ light: theme, dark: theme })}
              radius={radius.control}
              style={styles.name}
            >
              <Text variant="headline">{names[theme]}</Text>
            </Control>
            {sides.map(({ side }) => (
              <Key
                key={side}
                name={`${names[theme]}, ${side}`}
                theme={theme}
                side={side}
                chosen={value[side] === theme}
                onPress={() => choose({ ...value, [side]: theme })}
              />
            ))}
          </View>
        ))}
      </RowCard>
    </View>
  );
};

const Key = ({
  name,
  theme,
  side,
  chosen,
  onPress,
}: {
  readonly name: string;
  readonly theme: ThemeName;
  readonly side: Side;
  readonly chosen: boolean;
  readonly onPress: () => void;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="radio"
      name={name}
      checked={chosen}
      onPress={onPress}
      radius={radius.control}
      style={[styles.key, { borderColor: chosen ? colors.primaryFill : colors.raised }]}
    >
      <ThemeProvider preference={side} themes={{ light: theme, dark: theme }}>
        <Face side={side} />
      </ThemeProvider>
      {chosen ? (
        <View
          pointerEvents="none"
          style={[
            styles.badge,
            { backgroundColor: colors.primaryFill, borderColor: colors.raised },
          ]}
        >
          <Icon icon={Check} size={16} scale={0.75} color="primaryLabel" />
        </View>
      ) : null}
    </Control>
  );
};

/** What a key shows of the theme around it: its background, its text colour and its accent. */
const Face = ({ side }: { readonly side: Side }) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.face,
        { backgroundColor: colors.background, borderColor: colors.controlOutline },
      ]}
    >
      <View style={styles.sample}>
        <Text variant="subhead" allowFontScaling={false}>
          Aa
        </Text>
        <View style={[styles.accent, { backgroundColor: colors.accent }]} />
      </View>
      <Icon icon={side === 'dark' ? Moon : Sun} size={16} color="textPrimary" />
    </View>
  );
};

const keyWidth = 78;

const styles = StyleSheet.create({
  // The headings stand over the keys: the same columns, gap and end as a row.
  row: { flexDirection: 'row', alignItems: 'center', gap: space[1], padding: space[1] },
  headings: { justifyContent: 'flex-end' },
  heading: { width: keyWidth, textAlign: 'center' },
  name: { flex: 1, paddingHorizontal: space[3] },
  key: { width: keyWidth, padding: space[1], borderWidth: 2, borderRadius: radius.control },
  face: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[2],
    borderWidth: 1,
    borderRadius: radius.tile,
  },
  sample: { gap: space[1] },
  accent: { width: 22, height: 5, borderRadius: 3 },
  // Over the key's corner, inside its row.
  badge: {
    position: 'absolute',
    top: -space[1],
    right: -space[1],
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderRadius: 10,
  },
});
