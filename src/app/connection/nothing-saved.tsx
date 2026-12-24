import { StyleSheet, View } from 'react-native';
import { Icon } from '../../design/icon';
import { Clock } from '../../design/icons';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { Problem } from '../../services/connection-status';
import { nothingSaved } from './messages';

/** What a screen with no saved copy shows while the reason is told over it: no reason and no button of its own. */
export const NothingSaved = ({ problem }: { readonly problem: Problem }) => (
  <View style={styles.area}>
    <Icon icon={Clock} size={24} color="textSecondary" />
    <Text variant="headline" style={styles.centred}>
      {nothingSaved.title}
    </Text>
    <Text variant="subhead" color="textSecondary" style={styles.centred}>
      {problem === 'signed-out' ? nothingSaved.signedOut : nothingSaved.offline}
    </Text>
  </View>
);

const styles = StyleSheet.create({
  area: { marginTop: space[12], alignItems: 'center', gap: space[1] },
  centred: { textAlign: 'center' },
});
