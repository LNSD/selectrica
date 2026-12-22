import { useAtomSet } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import { appRuntime } from '../../runtime/runtime';
import { remember } from './draft';

const rememberServer = appRuntime.fn(remember);

/**
 * Remembers a server and opens sign-in on it: Multica Cloud at the tap, a self-hosted server on Continue. It sends
 * nothing. A failed save keeps the person where they are, with `unsaved` naming the server to try again.
 */
export const useConnect = () => {
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState<string | undefined>(undefined);
  const rememberNow = useAtomSet(rememberServer, { mode: 'promise' });
  const navigation = useNavigation();

  const connect = (url: string) => {
    setSaving(true);
    setUnsaved(undefined);
    rememberNow(url)
      .then(() => {
        // Back during the save left this screen: sign-in does not open over the one the person went to.
        if (navigation.isFocused()) navigation.navigate('SignIn');
      })
      .catch(() => setUnsaved(url))
      .finally(() => setSaving(false));
  };

  return { saving, unsaved, connect, clearUnsaved: () => setUnsaved(undefined) };
};
