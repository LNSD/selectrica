import type { ReactNode } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { Control } from './control';
import { radius, space } from './space';
import { useTheme } from './theme';

/** Cards side by side of which exactly one is chosen. */
export const OptionCards = ({ children }: { readonly children: ReactNode }) => (
  <View role="radiogroup" style={styles.cards}>
    {children}
  </View>
);

/** One of them. The chosen one is told by a heavier outline and a fill. A tap on it changes nothing. */
export const OptionCard = ({
  name,
  chosen,
  onChoose,
  style,
  children,
}: {
  readonly name: string;
  readonly chosen: boolean;
  readonly onChoose: () => void;
  readonly style?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="radio"
      name={name}
      checked={chosen}
      onPress={() => {
        if (!chosen) onChoose();
      }}
      radius={radius.control}
      style={[styles.card, { backgroundColor: chosen ? colors.selected : colors.raised }, style]}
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
      {children}
    </Control>
  );
};

const styles = StyleSheet.create({
  cards: { flexDirection: 'row', gap: space[2] },
  card: { flex: 1, gap: space[2], padding: space[3] },
  outline: { borderRadius: radius.control },
});
