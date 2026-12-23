import { useAtomSet } from '@effect/atom-react';
import { StackActions, useNavigation } from '@react-navigation/native';
import { Cause, Exit } from 'effect';
import { useState } from 'react';
import { appRuntime } from '../../runtime/runtime';
import { chooseServer, leaveReplacement, type ServerChoice } from '../../services/server-choice';

const choose = appRuntime.fn(chooseServer);
const leave = appRuntime.fn(leaveReplacement);

/**
 * Chooses a server and opens what follows: Multica Cloud at the tap, a self-hosted server on Continue. It sends
 * nothing and removes nothing: with a server already in use, that one stays until signing in to the new one succeeds.
 * A failed save keeps the person where they are, with `unsaved` naming the server to try again.
 */
export const useChooseServer = () => {
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState<string | undefined>(undefined);
  const chooseNow = useAtomSet(choose, { mode: 'promiseExit' });
  const leaveNow = useAtomSet(leave, { mode: 'promiseExit' });
  const navigation = useNavigation();

  const open = (choice: ServerChoice) => {
    switch (choice._tag) {
      // Already signed in there: back to the workspace, with no form.
      case 'signed-in':
        return navigation.dispatch(StackActions.popTo('Workspace'));
      case 'active':
        return navigation.navigate('SignIn');
      case 'staged':
        return navigation.navigate('SignInToReplacement');
    }
  };

  const chooseAndOpen = (url: string) => {
    setSaving(true);
    setUnsaved(undefined);
    chooseNow(url)
      .then((exit) => {
        if (Exit.isSuccess(exit)) {
          if (navigation.isFocused()) open(exit.value);
          // Back during the save left this screen: nothing opens over the one the person went to, and a replacement
          // they never saw is given up.
          else if (exit.value._tag === 'staged') leaveNow(exit.value.environment);
          return;
        }
        // An interrupted save may have been made, so it is not told as a failure.
        if (!Cause.hasInterruptsOnly(exit.cause)) setUnsaved(url);
      })
      .finally(() => setSaving(false));
  };

  return {
    saving,
    unsaved,
    chooseAndOpen,
    clearUnsaved: () => setUnsaved(undefined),
  };
};
