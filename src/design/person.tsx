import { StyleSheet, View } from 'react-native';
import { initialOf } from './avatar';
import { Panel } from './panel';
import { space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** The initials of the first and last words of a name; one for a name of one word. */
const initialsOf = (name: string) => {
  const words = name.trim().split(/\s+/);
  const ends = words.length > 1 ? [words[0], words.at(-1)] : [words[0]];
  return ends.map((word) => initialOf(word ?? '')).join('');
};

/** A person's initials in a circle. Decoration: the name beside it says the same. */
export const Initials = ({ name }: { readonly name: string }) => {
  const { colors } = useTheme();
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.initials, { backgroundColor: colors.pressed, borderColor: colors.separator }]}
    >
      <Text variant="subhead" color="textSecondary" allowFontScaling={false}>
        {initialsOf(name)}
      </Text>
    </View>
  );
};

/** Who an account belongs to: the initials, the name and the email, with one more line about it. */
export const PersonPanel = ({
  title,
  name,
  email,
  detail,
}: {
  readonly title: string;
  readonly name: string;
  readonly email: string;
  readonly detail?: string;
}) => (
  <Panel title={title}>
    <View style={styles.person}>
      <Initials name={name} />
      <View style={styles.words}>
        <Text variant="headline">{name}</Text>
        <Text variant="subhead" color="textSecondary">
          {email}
        </Text>
      </View>
    </View>
    {detail === undefined ? null : (
      <Text variant="subhead" color="textSecondary" style={styles.detail}>
        {detail}
      </Text>
    )}
  </Panel>
);

const side = 40;

const styles = StyleSheet.create({
  person: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  initials: {
    width: side,
    height: side,
    borderRadius: side / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  words: { flex: 1 },
  detail: { marginTop: space[2] },
});
