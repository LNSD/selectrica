import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { ExternalLink } from './icons';
import { radius, space } from './space';
import { Text } from './text';

/** A link that opens outside the app: underlined Label, a trailing `external-link`, and a name that says so. */
export const Link = ({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) => (
  <Control
    role="link"
    name={`${label}, opens outside the app`}
    onPress={onPress}
    radius={radius.control}
    style={styles.box}
  >
    <View style={styles.line}>
      <Text variant="label" style={styles.underline} aria-hidden>
        {label}
      </Text>
      <Icon icon={ExternalLink} size={16} color="textPrimary" />
    </View>
  </Control>
);

const styles = StyleSheet.create({
  box: { alignSelf: 'flex-start', paddingHorizontal: space[1] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  underline: { textDecorationLine: 'underline' },
});
