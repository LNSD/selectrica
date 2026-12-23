import { useAtomRefresh, useAtomValue } from '@effect/atom-react';
import { Cause } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../design/button';
import { Message } from '../design/message';
import { space } from '../design/space';
import { useTheme } from '../design/theme';
import { appRuntime } from '../runtime/runtime';
import { UnreadableServerList } from '../services/environment/environments';

/**
 * Shows the app unless its services could not start, as when app storage cannot be read. Every screen reads through
 * them, so none could show anything: this says what happened and starts them again. The app then opens as a start does,
 * at the link it was opened with. A saved server this build cannot decode reads the same every time, so that message
 * offers no retry. Nor does it say why: the text may be of a newer build or damaged, and the app cannot tell.
 */
export const StartupGate = ({ children }: { readonly children: ReactNode }) => {
  const services = useAtomValue(appRuntime);
  const startAgain = useAtomRefresh(appRuntime);
  const { colors, mode } = useTheme();
  const { top, bottom } = useSafeAreaInsets();
  if (!AsyncResult.isFailure(services)) return children;
  return (
    <>
      {/* The app sets its own below this gate, which has not rendered. */}
      <StatusBar style={mode === 'D' ? 'light' : 'dark'} />
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={[
          styles.content,
          { paddingTop: top + space[4], paddingBottom: bottom + space[4] },
        ]}
      >
        {Cause.squash(services.cause) instanceof UnreadableServerList ? (
          <Message
            kind="error"
            title="Couldn't read your saved server"
            body={unreadableServerBody}
          />
        ) : (
          <Message
            kind="error"
            title="Couldn't open what's saved on this phone"
            body="Your server and sign-in could not be read from this phone's storage. Nothing was removed. Try again, or restart the phone if this keeps happening."
            actions={
              <Button
                kind="primary"
                label="Try again"
                busy={services.waiting}
                taskText="Opening"
                onPress={startAgain}
              />
            }
          />
        )}
      </ScrollView>
    </>
  );
};

const unreadableServerBody = [
  'Your server, sign-in and data are still on this phone. Update the app to the latest version, then open it again.',
  "Only if the latest version still shows this, clear the app's data in the phone's settings and set up again. That removes your server, your sign-in and everything the app saved on this phone. A personal access token keeps working until you withdraw it in your Multica account settings.",
].join('\n\n');

const styles = StyleSheet.create({ content: { flexGrow: 1, paddingHorizontal: space[4] } });
