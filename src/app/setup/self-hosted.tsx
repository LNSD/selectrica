import { useAtomSet } from '@effect/atom-react';
import { useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, View } from 'react-native';
import { rootText } from '../../client/api-root';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { space } from '../../design/space';
import { Checks } from '../../design/status';
import { StepLine } from '../../design/step-line';
import { Text } from '../../design/text';
import { TextField } from '../../design/text-field';
import { appRuntime } from '../../runtime/runtime';
import { saveTypedAddress } from '../../services/typed-address';
import { useCoveredHeight } from '../covered-height';
import { NothingYet } from '../launch-screen';
import { PinnedButton } from '../toasts';
import { type Final, useAddressCheck } from './address-check';
import { BeforeSignIn } from './before-sign-in';
import { checksOf } from './checks';
import { useChooseServer } from './choose-server';
import { useKeptAddress } from './kept-address';
import {
  addressProblemText,
  notEncryptedText,
  notSaved,
  problemText,
  selfHostedSteps,
  versionText,
} from './messages';

const keepAddress = appRuntime.fn(saveTypedAddress);

/** What a finished check means for the person: the server found, or what failed, how to fix it and the retry. */
const Verdict = ({ final, onRetry }: { readonly final: Final; readonly onRetry: () => void }) => {
  if (final._tag === 'Failed') {
    const { title, fix } = problemText(final.problem);
    return (
      <Message
        kind="error"
        title={title}
        body={fix}
        actions={<Button kind="primary" label="Try again" onPress={onRetry} />}
      />
    );
  }
  const encrypted = final.checked.root.scheme === 'https';
  return (
    <Message
      kind={encrypted ? 'success' : 'warning'}
      title={encrypted ? 'Multica found' : 'Not encrypted'}
      body={encrypted ? undefined : notEncryptedText.body}
    >
      <Text variant="headline">{rootText(final.checked.root)}</Text>
      <Text variant="subhead" color="textSecondary">
        {versionText(final.checked)}
      </Text>
    </Message>
  );
};

const ServerForm = ({
  initialText,
}: {
  /** The kept draft or the remembered self-hosted address: shown, and not checked until the person asks. */
  readonly initialText: string;
}) => {
  const [text, setText] = useState(initialText);
  const check = useAddressCheck();
  const { saving, unsaved, chooseAndOpen, clearUnsaved } = useChooseServer();
  const keep = useAtomSet(keepAddress);
  const covered = useCoveredHeight();

  const { state } = check;
  const unchecked = state._tag === 'NotAsked' || state._tag === 'NotAnAddress';
  const fieldError = state._tag === 'NotAnAddress' ? addressProblemText[state.problem] : undefined;

  const edit = (next: string) => {
    setText(next);
    // The text the screen opened with is checked only when the person asks.
    if (next === initialText) check.withdraw();
    else check.checkAfterPause(next);
    clearUnsaved();
    // Leaving the screen interrupts this at its first asynchronous step, so nothing may wait before the address's write
    // starts: the last keystroke would be lost.
    keep(next);
  };

  // What is under the field: nothing until an address is checked, then its check, a cancelled one, or its outcome.
  const checkArea = () => {
    switch (state._tag) {
      case 'NotAsked':
      case 'NotAnAddress':
        return null;
      case 'Cancelled':
        return (
          <Message
            kind="notice"
            title="Check cancelled"
            body="Nothing was saved."
            actions={<Button kind="secondary" label="Try again" onPress={check.retry} />}
          />
        );
      case 'At':
        return (
          <>
            <Checks title="Checks" steps={checksOf(state)} />
            <Button kind="secondary" label="Cancel" onPress={check.cancel} />
          </>
        );
      case 'Passed':
      case 'Failed':
        return (
          <>
            <Verdict final={state} onRetry={check.retry} />
            <Checks title="Checks" steps={checksOf(state)} />
          </>
        );
    }
  };

  // The one action above the keyboard: check what is typed, then continue with what passed.
  const footer = () => {
    if (state._tag === 'Passed') {
      const { root } = state.checked;
      return (
        <Button
          kind="primary"
          label={root.scheme === 'https' ? 'Continue' : 'Continue without encryption'}
          busy={saving}
          taskText="Saving server"
          onPress={() => chooseAndOpen(rootText(root))}
        />
      );
    }
    if (!unchecked) return null;
    return (
      <Button
        kind="secondary"
        label="Check address"
        disabled={text.trim() === ''}
        onPress={() => {
          // The keyboard would cover the checks the person just asked for.
          Keyboard.dismiss();
          check.checkNow(text);
        }}
      />
    );
  };
  const action = footer();

  return (
    <View style={[styles.screen, { paddingBottom: covered }]}>
      <View style={styles.steps}>
        <StepLine steps={selfHostedSteps} active={0} />
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text variant="heading">Your server's address</Text>
        <TextField
          kind="url"
          label="Server address"
          helper={
            unchecked
              ? 'The API address, such as multica.example.com or 100.64.0.2:8080. Checked when you stop typing.'
              : undefined
          }
          value={text}
          onChangeText={edit}
          error={fieldError}
          // The address can't change while it is being saved, so the save always matches what is on screen.
          disabled={saving}
          autoFocus={initialText === ''}
          returnKeyType="go"
          onSubmitEditing={() => check.checkNow(text)}
        />
        {checkArea()}
        {unsaved === undefined ? null : (
          <Message
            kind="error"
            title={notSaved.title}
            body={notSaved.checked}
            actions={
              <Button kind="secondary" label="Try again" onPress={() => chooseAndOpen(unsaved)} />
            }
          />
        )}
      </ScrollView>
      {action === null ? null : <PinnedButton>{action}</PinnedButton>}
    </View>
  );
};

const KeptServerForm = () => {
  const kept = useKeptAddress();
  return kept === undefined ? <NothingYet /> : <ServerForm initialText={kept} />;
};

/**
 * The server step of connecting to a self-hosted server (prd-007, "Connect and sign in"): one page to type the
 * address, watch its three checks, correct it and continue. The address is checked before anything else is sent to it
 * and remembered only on Continue.
 */
export const SelfHostedScreen = () => (
  <BeforeSignIn>
    <KeptServerForm />
  </BeforeSignIn>
);

const styles = StyleSheet.create({
  screen: { flex: 1 },
  steps: { paddingHorizontal: space[4], paddingTop: space[2] },
  content: { padding: space[4], gap: space[4] },
});
