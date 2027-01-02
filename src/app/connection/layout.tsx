import { useNavigation } from '@react-navigation/native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NoticePill } from '../../design/connection-notice';
import { space } from '../../design/space';
import { useFloatingEdge } from '../covered-height';
import { needsAccount } from '../replace';
import { NoticeRoom, useNoticeHost } from './notice';

/**
 * Every signed-in screen but the places and the full menu, whose bar holds the notice, a conversation and a new one, whose
 * message field does, an image of one, which says itself what did not load, and Connection, which tells the same status
 * itself, with the diagnostics behind it. By any name, as the screen tests add screens of their own, which have none.
 */
const hasPillByName: Readonly<Record<string, boolean | undefined>> = {
  ...needsAccount,
  Places: false,
  // Its message field holds the notice, and it draws the pill itself while it has no field.
  Conversation: false,
  ChatImage: false,
  // Its message field holds it too.
  NewChat: false,
  // Sheets over a list that shows it.
  ChatMenu: false,
  RenameChat: false,
  FilterChats: false,
  LeaveApp: false,
  Quote: false,
  Menu: false,
  Connection: false,
  Diagnostics: false,
  DiagnosticsEntry: false,
  // Pages of Settings that also open with no account, when the notice has nothing to say.
  Appearance: true,
  About: true,
};

/** A screen with nothing else at its bottom: the notice is a pill alone there, and the screen keeps room for it. */
export const WithPill = ({ children }: { readonly children: ReactNode }) => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const host = useNoticeHost(() => navigation.navigate('Connection'));
  const { edge } = useFloatingEdge();
  const top = host.height === 0 ? 0 : edge + host.height;
  return (
    <View style={styles.fill}>
      <NoticeRoom host={host} top={top}>
        {children}
      </NoticeRoom>
      <View
        pointerEvents="box-none"
        style={[
          styles.pill,
          { bottom: edge, left: insets.left + space[3], right: insets.right + space[3] },
        ]}
      >
        <NoticePill {...host.shown} />
      </View>
    </View>
  );
};

/**
 * Wraps every screen of the stack and puts the connection notice on the signed-in ones with no bar. It is part of each
 * screen, not of what holds the navigator, because iOS draws the workspace picker over everything outside it.
 */
export const ConnectionLayout = ({
  screen,
  children,
}: {
  readonly screen: string;
  readonly children: ReactNode;
}) => (hasPillByName[screen] === true ? <WithPill>{children}</WithPill> : children);

const styles = StyleSheet.create({ fill: { flex: 1 }, pill: { position: 'absolute' } });
