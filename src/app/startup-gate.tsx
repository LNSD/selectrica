import { useAtomRefresh, useAtomSet, useAtomValue } from '@effect/atom-react';
import { Cause, Exit } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../design/button';
import { ConfirmationPrompt } from '../design/confirmation-prompt';
import { Message } from '../design/message';
import { space } from '../design/space';
import { useTheme } from '../design/theme';
import { appRuntime, storesRuntime } from '../runtime/runtime';
import { startOver, UnreadableServerList } from '../services/environment/environments';
import { keptAppearance } from './appearance/state';

/**
 * Shows the app unless its services could not start, as when app storage cannot be read. Every screen reads through
 * them, so none could show anything: this says what happened and starts them again. The app then opens as a start does,
 * at the link it was opened with. A saved server this build cannot decode reads the same every time, so that message
 * offers no retry, only to start over. Nor does it say why: the text may be of a newer build or damaged, and the app
 * cannot tell.
 */
export const StartupGate = ({ children }: { readonly children: ReactNode }) => {
  const services = useAtomValue(appRuntime);
  const startAgain = useAtomRefresh(appRuntime);
  const { colors, mode } = useTheme();
  const { top, bottom } = useSafeAreaInsets();
  if (!AsyncResult.isFailure(services)) return children;
  const failure = Cause.squash(services.cause);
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
        {failure instanceof UnreadableServerList ? (
          <UnreadableServer
            begun={failure.startingOver}
            opening={services.waiting}
            onSettled={startAgain}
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

const eraseSetup = storesRuntime.fn(() => startOver);

/** The saved server cannot be read: what to do first, and the way to erase it all once that did not help. */
const UnreadableServer = ({
  begun,
  opening,
  onSettled,
}: {
  /** Whether the person started over before and that did not finish. */
  readonly begun: boolean;
  /** Whether the app's services are starting again. */
  readonly opening: boolean;
  /** Starting over ended, finished or not, so what the phone holds is to be read again. */
  readonly onSettled: () => void;
}) => {
  const erase = useAtomSet(eraseSetup, { mode: 'promiseExit' });
  const readAppearanceAgain = useAtomRefresh(keptAppearance);
  const [asking, setAsking] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [failed, setFailed] = useState(false);
  const onConfirm = async () => {
    setAsking(false);
    setFailed(false);
    setErasing(true);
    const exit = await erase();
    setErasing(false);
    setFailed(Exit.isFailure(exit));
    // It went with the rest, so the app looks as it will at the next start.
    readAppearanceAgain();
    onSettled();
  };
  return (
    <>
      {failed ? (
        <Message kind="error" title="Couldn't finish starting over" body={failedBody} />
      ) : null}
      <Message
        kind="error"
        title="Couldn't read your saved server"
        body={begun ? begunBody : unreadableServerBody}
        actions={
          <Button
            kind="secondary"
            label={startOverLabel}
            busy={erasing || opening}
            taskText="Starting over"
            onPress={() => setAsking(true)}
          />
        }
      />
      <ConfirmationPrompt
        open={asking}
        title="Start over?"
        body={begun ? confirmBegunBody : confirmBody}
        confirmLabel={startOverLabel}
        cancelLabel="Cancel"
        onConfirm={onConfirm}
        onCancel={() => setAsking(false)}
      />
    </>
  );
};

const startOverLabel = 'Start over';
const tokenStays =
  'A personal access token keeps working until you withdraw it in your Multica account settings.';
const tokenStaysOnServer =
  'A personal access token keeps working on the server until you withdraw it there, in your Multica account settings.';
const unreadableServerBody = [
  'Your server, sign-in and data are still on this phone. Update the app to the latest version, then open it again.',
  `Only if the latest version still shows this, start over. That removes your server, your sign-in and everything the app saved on this phone. ${tokenStays}`,
].join('\n\n');
const begunBody = `You started over, and that did not finish. Part of what the app saved on this phone is already gone, and an update cannot bring it back. Start over again to remove the rest and set up the app. ${tokenStays}`;
const removed =
  'It removes your server, your sign-in and the data saved for reading offline from this phone.';
const confirmBody = [
  'Update the app first: the latest version may bring everything back. Starting over cannot be undone.',
  removed,
  tokenStaysOnServer,
].join('\n\n');
const confirmBegunBody = [`${removed} This cannot be undone.`, tokenStaysOnServer].join('\n\n');
const failedBody =
  "This phone's storage did not allow it. Unlock the phone and start over again. If this keeps happening, clear the app's data in the phone's settings.";

const styles = StyleSheet.create({
  content: { flexGrow: 1, gap: space[4], paddingHorizontal: space[4] },
});
