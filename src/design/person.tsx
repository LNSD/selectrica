import { StyleSheet, View } from 'react-native';
import { initialOf } from './avatar';
import { space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** The initials of the first and last words of a name; one for a name of one word. */
const initialsOf = (name: string) => {
  const words = name.trim().split(/\s+/);
  const ends = words.length > 1 ? [words[0], words.at(-1)] : [words[0]];
  return ends.map((word) => initialOf(word ?? '')).join('');
};

/** The circle in a row, then at the head of its own screen, and the initials' style in it. */
const sizes = {
  row: { side: 40, variant: 'subhead' },
  heading: { side: 80, variant: 'title' },
} as const;

/** A person's initials in a circle. Decoration: the name beside it says the same. */
export const Initials = ({
  name,
  size = 'row',
}: {
  readonly name: string;
  readonly size?: keyof typeof sizes;
}) => {
  const { colors } = useTheme();
  const { side, variant } = sizes[size];
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[
        styles.initials,
        { width: side, height: side, borderRadius: side / 2 },
        { backgroundColor: colors.pressed, borderColor: colors.separator },
      ]}
    >
      <Text variant={variant} color="textSecondary" allowFontScaling={false}>
        {initialsOf(name)}
      </Text>
    </View>
  );
};

/** Who an account belongs to, at the head of its screen: the initials, the name and the email, read as one. */
export const PersonHeading = ({
  name,
  email,
}: {
  readonly name: string;
  readonly email: string;
}) => (
  <View accessible accessibilityLabel={`${name}, ${email}`} style={styles.person}>
    <Initials name={name} size="heading" />
    <Text variant="heading" style={[styles.words, styles.name]}>
      {name}
    </Text>
    <Text
      variant="subhead"
      color="textSecondary"
      style={styles.words}
      lineBreakStrategyIOS="standard"
      textBreakStrategy="simple"
    >
      {email}
    </Text>
  </View>
);

const styles = StyleSheet.create({
  person: { alignItems: 'center', gap: space[1] },
  initials: { borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  words: { textAlign: 'center' },
  name: { marginTop: space[2] },
});
