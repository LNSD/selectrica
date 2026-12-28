import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConnectionBar, type ConnectionNotice, spokenNotice } from '../../design/connection-bar';
import { isProblem } from '../../services/connection-status';
import { needsAccount } from '../replace';
import { signInAgainLabel, tryAgainLabel } from '../request-state/messages';
import { openPrompt, sessionView } from '../session';
import { useReportBar } from '../toasts';
import { problemDetail, tryingText } from './messages';
import { ToldProblemContext, toldConnected, tryAgain, useConnectionStatus } from './view';

/**
 * Every signed-in screen but Connection, which tells the same status itself, and the diagnostics behind it. By any name,
 * as the screen tests add screens of their own, which have no bar.
 */
const hasBarByName: Readonly<Record<string, boolean | undefined>> = {
  ...needsAccount,
  Connection: false,
  Diagnostics: false,
  DiagnosticsEntry: false,
};

/** What the bar says now, for the account in use; nothing without one. */
const useNotice = (): ConnectionNotice | undefined => {
  const status = useConnectionStatus();
  const session = useAtomValue(sessionView);
  const retry = useAtomSet(tryAgain);
  const signIn = useAtomSet(openPrompt);
  const navigation = useNavigation();
  if (status === undefined || !AsyncResult.isSuccess(session)) return undefined;
  const { value } = session;
  const inUse =
    value.status === 'signed-in' || (value.status === 'signed-out' && Option.isSome(value.account));
  if (!inUse) return undefined;
  const { verdict, retrying } = status;
  if (verdict === 'connected') return { form: verdict };
  if (!isProblem(verdict)) return undefined;
  return {
    form: verdict,
    detail: problemDetail(verdict, value.url),
    // Signed out, the bar already says all there is and holds the one step.
    onOpen: verdict === 'signed-out' ? undefined : () => navigation.navigate('Connection'),
    action:
      verdict === 'signed-out'
        ? { label: signInAgainLabel, onPress: () => signIn() }
        : {
            label: tryAgainLabel,
            onPress: () => retry(),
            busy: retrying,
            taskText: tryingText,
          },
  };
};

const WithBar = ({ children }: { readonly children: ReactNode }) => {
  const insets = useSafeAreaInsets();
  const inFront = useIsFocused();
  const notice = useNotice();
  const dismiss = useAtomSet(toldConnected);
  const onDismiss = useCallback(() => dismiss(), [dismiss]);
  const [height, setHeight] = useState(0);

  const problem = notice === undefined || notice.form === 'connected' ? undefined : notice.form;
  const report = useReportBar();
  const words = notice === undefined ? undefined : spokenNotice(notice);
  const urgent = problem !== undefined;
  const busy = notice !== undefined && notice.form !== 'connected' && notice.action.busy === true;
  useEffect(() => report({ height, words, urgent, busy }), [report, height, words, urgent, busy]);

  return (
    <View style={styles.fill}>
      <View style={styles.fill}>
        {/* The bar covers the bottom inset, so the screen above it has none. */}
        <SafeAreaInsetsContext.Provider value={height > 0 ? { ...insets, bottom: 0 } : insets}>
          <ToldProblemContext.Provider value={problem}>{children}</ToldProblemContext.Provider>
        </SafeAreaInsetsContext.Provider>
      </View>
      <ConnectionBar
        notice={notice}
        inFront={inFront}
        insets={insets}
        onDismiss={onDismiss}
        onHeight={setHeight}
      />
    </View>
  );
};

/**
 * Wraps every screen of the stack and puts the connection bar under the signed-in ones. It is part of each screen, not
 * of what holds the navigator, because iOS draws the workspace picker over everything outside it.
 */
export const ConnectionLayout = ({
  screen,
  children,
}: {
  readonly screen: string;
  readonly children: ReactNode;
}) => (hasBarByName[screen] === true ? <WithBar>{children}</WithBar> : children);

const styles = StyleSheet.create({ fill: { flex: 1 } });
