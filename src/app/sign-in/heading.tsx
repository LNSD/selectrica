import { StyleSheet, View } from 'react-native';
import { Icon } from '../../design/icon';
import { space } from '../../design/space';
import { messageKind } from '../../design/status';
import { Text } from '../../design/text';
import { notEncryptedLabel, signInTo } from './messages';

/**
 * Names the server a sign-in goes to, and marks one whose connection is not encrypted. The full warning is on the server
 * step: only its "Continue without encryption" leads to such a server.
 */
export const ServerHeading = ({ url }: { readonly url: string }) => (
  <View style={styles.heading}>
    <Text variant="heading">{signInTo(url)}</Text>
    {url.startsWith('http:') ? (
      <View style={styles.line}>
        <Icon {...messageKind['not-encrypted']} size={20} />
        <Text variant="subhead">{notEncryptedLabel}</Text>
      </View>
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  heading: { gap: space[1] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
