import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { space } from '../../design/space';
import type { Completion } from '../../services/session';
import { EmailCodeMethod } from './email-code';
import { TokenMethod } from './token';

/**
 * Signing in with an emailed code or a pasted personal access token (prd-007, "Connect and sign in"). It owns which
 * method is shown, that one request runs at a time, and what follows a completed sign-in; each method owns its
 * fields, checks and errors. Both stay mounted, so what was entered in one survives a look at the other.
 * `onSignedIn` runs once the sign-in is saved.
 */
export const SignInForm = ({ onSignedIn }: { readonly onSignedIn: () => void }) => {
  const [method, setMethod] = useState<'email-code' | 'token'>('email-code');
  // One for both methods: a request left running in the hidden one must not end after another sign-in and replace it.
  const [busy, setBusy] = useState(false);

  // A reply for a server that is no longer active saved nothing, so nothing follows it (adr-014 decision 14).
  const finish = (completion: Completion) => {
    if (completion === 'signed-in') onSignedIn();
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
