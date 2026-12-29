import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { Check } from './icons';
import { OptionCard, OptionCards } from './option-card';
import type { BarStyle } from './places-bar';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

const choices = ['floating', 'material'] as const satisfies ReadonlyArray<BarStyle>;

/** The choice of the bar's style: two cards side by side, each a small phone with that bar, one of them checked. */
export const BarCards = ({
  names,
  lines,
  value,
  onChange,
}: {
  readonly names: Readonly<Record<BarStyle, string>>;
  /** What each looks like, in a few words. */
  readonly lines: Readonly<Record<BarStyle, string>>;
  readonly value: BarStyle;
  readonly onChange: (value: BarStyle) => void;
}) => (
  <OptionCards>
    {choices.map((choice) => (
      <OptionCard
        key={choice}
        name={names[choice]}
        chosen={choice === value}
        onChoose={() => onChange(choice)}
        style={styles.card}
      >
        <Phone bar={choice} />
        <View style={styles.head}>
          <Mark on={choice === value} />
          <Text variant="subhead" style={styles.name}>
            {names[choice]}
          </Text>
        </View>
        <Text variant="footnote" color="textSecondary">
          {lines[choice]}
        </Text>
      </OptionCard>
    ))}
  </OptionCards>
);

const Mark = ({ on }: { readonly on: boolean }) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.mark,
        on
          ? { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill }
          : { borderColor: colors.controlOutline },
      ]}
    >
      {on ? <Icon icon={Check} size={16} color="primaryLabel" /> : null}
    </View>
  );
};

/** Three lines of text over the bar, whose first place is the current one. */
const Phone = ({ bar }: { readonly bar: BarStyle }) => {
  const { colors } = useTheme();
  const line = { backgroundColor: colors.separator };
  return (
    <View
      style={[
        styles.phone,
        { borderColor: colors.controlOutline, backgroundColor: colors.background },
      ]}
    >
      <View style={styles.lines}>
        <View style={[styles.line, line]} />
        <View style={[styles.line, styles.shorter, line]} />
        <View style={[styles.line, styles.shortest, line]} />
      </View>
      <View
        style={[
          styles.bar,
          bar === 'floating' ? styles.floating : styles.material,
          { borderColor: colors.textPrimary },
        ]}
      >
        <View style={[styles.place, styles.current, { backgroundColor: colors.textPrimary }]} />
        <View style={[styles.place, { backgroundColor: colors.controlOutline }]} />
        <View style={[styles.place, { backgroundColor: colors.controlOutline }]} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  // The two stay level when the words of one take more lines.
  card: { justifyContent: 'flex-start' },
  phone: {
    alignSelf: 'center',
    width: 80,
    height: 108,
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: radius.tile,
    overflow: 'hidden',
  },
  lines: { gap: space[2], padding: space[2] },
  line: { height: 5, borderRadius: 3 },
  shorter: { width: '80%' },
  shortest: { width: '60%' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  floating: { height: 16, margin: space[1], borderWidth: 1, borderRadius: 8 },
  material: { height: 20, borderTopWidth: 1 },
  place: { width: 6, height: 6, borderRadius: 3 },
  current: { width: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  mark: {
    width: 20,
    height: 20,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { flexShrink: 1 },
});
