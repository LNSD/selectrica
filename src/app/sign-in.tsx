import { useAtomValue } from '@effect/atom-react';
import { Effect } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { Stack } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';
import { appRuntime } from '../client/runtime';
import { Server } from '../client/server';
import { Message } from '../design/message';
import { space } from '../design/space';
import { Text } from '../design/text';
import { notEncryptedText } from '../setup/messages';

const current = appRuntime.atom(
  Effect.gen(function* () {
    return (yield* (yield* Server).current).url;
  }),
);

/**
 * Where setup hands over: the server the client is now on. Signing in arrives in a later build; Back returns to
 * setup with the choice as it was.
 */
export default function SignIn() {
  const url = useAtomValue(current);
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Sign in' }} />
      {AsyncResult.isSuccess(url) ? (
        <>
          <Text variant="heading">{`Sign in to ${url.value}`}</Text>
          {url.value.startsWith('http:') ? (
            <Message kind="warning" title={notEncryptedText.title} body={notEncryptedText.body} />
          ) : null}
          <Text>Signing in comes in the next build. Go back to choose another server.</Text>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[4] } });
