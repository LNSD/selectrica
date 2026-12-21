import { useAtomSet } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { useEffect } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { space } from '../design/space';
import { Text } from '../design/text';
import { SignInForm } from '../sign-in/form';
import { promptIntro } from '../sign-in/messages';
import { closePrompt } from '../sign-in/view';

/**
 * The sign-in prompt of adr-004 decision 13, over the screen it interrupted: that screen and its input stay in place
 * beneath it, and closing it, signed in or not, returns there.
 */
export default function SignInAgain() {
  const navigation = useNavigation();
  const close = useAtomSet(closePrompt);
  // However it closes, by signing in, Back or a swipe, the prompt is closed.
  useEffect(() => () => close(), [close]);
  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text>{promptIntro}</Text>
      <SignInForm onSignedIn={() => navigation.goBack()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[4] } });
