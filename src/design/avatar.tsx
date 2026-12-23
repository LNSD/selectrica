import { StyleSheet, View } from 'react-native';
import { radius } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** The tile's side at the default text size, where it holds one Label line. */
const side = 32;

/** The first letter of a name, upper case; the first character when the name starts with no letter. */
const initialOf = (name: string) =>
  [...([...name.trim().normalize()][0] ?? '').toLocaleUpperCase()][0] ?? '';

/** What a workspace is told apart by at a glance: a rounded square with its initial, on a neutral tile. */
export const InitialAvatar = ({ name }: { readonly name: string }) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.tile,
        {
          backgroundColor: colors.pressed,
          borderColor: colors.separator,
        },
      ]}
    >
      <Text variant="label" color="textSecondary">
        {initialOf(name)}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  tile: {
    width: side,
    height: side,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.tile,
    borderWidth: 1,
  },
});
