import type { StaticScreenProps } from '@react-navigation/native';
import { Linking, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../design/button';
import { MenuScrim } from '../../design/menu-card';
import { Panel } from '../../design/panel';
import { LowSheet, shrinksFirst } from '../../design/sheet';
import { space } from '../../design/space';
import { Text, useLineHeight } from '../../design/text';
import { useToast } from '../../design/toast';
import { useClose } from '../close';
import { useCopy } from '../diagnostics/copy';
import { closeLabel } from '../workspace/messages';
import {
  copyLinkLabel,
  leavingText,
  linkCopiedText,
  notOpenedText,
  openInBrowserLabel,
} from './messages';

/** How many lines of an address show at once. The half one says that there are more. */
const addressLines = 5.5;
/** What a panel adds to the height of what it holds, in padding and outline. */
const panelEdges = 2 * (space[3] + 1);

/**
 * Before a link leaves the app: what it is called, and the very address that opens, which its words do not have to match.
 * However long the name and the address are, both scroll, so the start of each stays on the screen with the two buttons.
 * Closed, it leaves the screen under it as it was.
 */
export default function LeaveApp({
  route: {
    params: { address, name, about },
  },
}: StaticScreenProps<{
  readonly address: string;
  readonly name: string;
  readonly about: string;
}>) {
  const close = useClose();
  const toast = useToast();
  const copy = useCopy();
  const { top, bottom, left, right } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isOnSide = width > height;
  const lineHeight = useLineHeight();
  const open = async () => {
    try {
      await Linking.openURL(address);
      close();
    } catch {
      toast(notOpenedText, { kind: 'error', tone: 'surface' });
    }
  };
  return (
    <View style={[styles.screen, { paddingTop: top + space[2] }]}>
      <MenuScrim name={closeLabel} onPress={close} />
      <LowSheet title={name} about={about} edges={{ bottom, left, right }} onClose={close}>
        <Text variant="subhead">{leavingText}</Text>
        <Panel style={[shrinksFirst, { minHeight: lineHeight('code') + panelEdges }]}>
          <ScrollView persistentScrollbar style={{ maxHeight: addressLines * lineHeight('code') }}>
            <Text variant="code" selectable>
              {address}
            </Text>
          </ScrollView>
        </Panel>
        <View style={isOnSide ? styles.beside : styles.stacked}>
          <View style={isOnSide && styles.half}>
            <Button kind="primary" label={openInBrowserLabel} onPress={() => void open()} />
          </View>
          <View style={isOnSide && styles.half}>
            <Button
              kind="secondary"
              label={copyLinkLabel}
              onPress={() => void copy(address, linkCopiedText)}
            />
          </View>
        </View>
      </LowSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'flex-end' },
  stacked: { gap: space[3] },
  // A phone on its side has little height, which the address needs more.
  beside: { flexDirection: 'row', gap: space[3] },
  half: { flex: 1 },
});
