import { useIsFocused } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { space } from '../../design/space';
import type { Completion } from '../../services/session';
import { EmailCodeMethod } from './email-code';
import { TokenMethod } from './token';

/**
 * Signing in with an emailed code or a pasted personal access token (prd-007, "Connect and sign in"). It owns which
 * method is shown, that one request runs at a time, and what follows a completed sign-in; each method owns its
 * fields, checks and errors. Both stay mounted, so what was entered in one survives a look at the other.
 * `onSignedIn` runs once the sign-in is saved and the form's screen is in front: under another screen it waits for the
 * person to return, and after they left the form it never runs, so a late reply moves nobody.
 */
export const SignInForm = ({ onSignedIn }: { readonly onSignedIn: () => void }) => {
  const [method, setMethod] = useState<'email-code' | 'token'>('email-code');
  // One for both methods: a request left running in the hidden one must not end after another sign-in and replace it.
  const [busy, setBusy] = useState(false);

  const [signedIn, setSignedIn] = useState(false);
  const focused = useIsFocused();
  // Through a ref: callers pass a new function on every render, which as a dependency would navigate again each time.
  const onSignedInRef = useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;
  useEffect(() => {
    if (signedIn && focused) onSignedInRef.current();
  }, [signedIn, focused]);

  // A reply for a server that is no longer active saved nothing, so nothing follows it (adr-014 decision 14).
  const finish = (completion: Completion) => {
    if (completion === 'signed-in') setSignedIn(true);
  };

  return (
    <View style={styles.form}>
      <EmailCodeMethod
        shown={method === 'email-code'}
        busy={busy}
        onBusy={setBusy}
        onCompleted={finish}
        onUseToken={() => setMethod('token')}
      />
      <TokenMethod
        shown={method === 'token'}
        busy={busy}
        onBusy={setBusy}
        onCompleted={finish}
        onUseEmail={() => setMethod('email-code')}
      />
    </View>
  );
};

const styles = StyleSheet.create({ form: { gap: space[4] } });
