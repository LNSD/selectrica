import { useAtomValue } from '@effect/atom-react';
import { type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { AsyncResult } from 'effect/reactivity';
import { ScrollView, StyleSheet } from 'react-native';
import { Message } from '../design/message';
import { NavigationRow } from '../design/rows';
import { space } from '../design/space';
import { Text } from '../design/text';
import { notEncryptedText } from '../setup/messages';
import { SignInForm } from '../sign-in/form';
import { otherServerLabel, signedOutDone, signInTo, tokenMayWork } from '../sign-in/messages';
import type { Withdrawal } from '../sign-in/session';
import { sessionView } from '../sign-in/view';

/**
 * Signing in to the server setup remembered, or the one kept after signing out. Back returns to setup with the
 * choice as it was; after signing out, "Choose another server" opens setup. `withdrawal` is set by signing out:
 * whether a pasted token's withdrawal was confirmed (adr-014 decision 11).
 */
export default function SignIn({
  route,
}: StaticScreenProps<{ readonly withdrawal?: Withdrawal } | undefined>) {
  const navigation = useNavigation();
  const view = useAtomValue(sessionView);
  const withdrawal = route.params?.withdrawal;
  const url =
    AsyncResult.isSuccess(view) && view.value.status !== 'none' ? view.value.url : undefined;
  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {url === undefined ? null : (
        <>
          {withdrawal === 'unconfirmed' ? (
            <Message kind="warning" title={tokenMayWork.what} body={tokenMayWork.next} />
          ) : withdrawal === undefined ? null : (
            <Message kind="notice" body={signedOutDone} />
          )}
          <Text variant="heading">{signInTo(url)}</Text>
          {url.startsWith('http:') ? (
            <Message kind="warning" title={notEncryptedText.title} body={notEncryptedText.body} />
          ) : null}
          <SignInForm
            // Signed in, nothing before it applies: Back from the account never returns to setup or a blank start.
            onSignedIn={() => navigation.reset({ index: 0, routes: [{ name: 'Workspace' }] })}
          />
          {navigation.canGoBack() ? null : (
            <NavigationRow title={otherServerLabel} onPress={() => navigation.navigate('Setup')} />
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[4] } });
