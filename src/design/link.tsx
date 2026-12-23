import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ExternalLink } from './icons';
import { radius, space } from './space';
import { Text } from './text';

/** A link that opens outside the app: underlined Label and a trailing `external-link`. */
export const Link = ({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) => (
  <Control role="link" name={label} onPress={onPress} radius={radius.control} style={styles.box}>
    <View style={styles.line}>
      <Text variant="label" style={styles.underline}>
        {label}
      </Text>
      <Icon icon={ExternalLink} size={16} color="textPrimary" />
    </View>
  </Control>
);

/** An action as an underlined word, for one that is less than the screen's button, such as "Change" beside a value. */
export const TextAction = ({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) => (
  <Control role="button" name={label} onPress={onPress} radius={radius.control} style={styles.box}>
    <Text variant="label" style={styles.underline}>
      {label}
    </Text>
  </Control>
);

const styles = StyleSheet.create({
  box: { alignSelf: 'flex-start', paddingHorizontal: space[1] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  underline: { textDecorationLine: 'underline' },
});
