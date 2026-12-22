import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Data, Effect, Result, Stream } from 'effect';
import { HttpClient } from 'effect/http';
import { AsyncResult, Atom } from 'effect/reactivity';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NoRedirectClient } from '../../client/no-redirect';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { space } from '../../design/space';
import { type CheckStep, Checks } from '../../design/status';
import { StepLine } from '../../design/step-line';
import { Text } from '../../design/text';
import { TextField } from '../../design/text-field';
import { appRuntime } from '../../runtime/runtime';
import { type ApiRoot, parseAddress, rootText } from './address';
import { check, type Progress, stepIds } from './check';
import { useConnect } from './connect';
import { saveDraft } from './draft';
import { useKeptAddress } from './kept-address';
import {
  addressProblemText,
  failedFact,
  notEncryptedText,
  notSaved,
  passedFacts,
  problemText,
  selfHostedSteps,
  stepNames,
  versionText,
} from './messages';

/** How long typing must pause before the address is checked (prd-007, "Connect and sign in"). */
export const typingPause = 700;

/** One run of the check of a root: a retry is a new attempt, so a new run. */
type Run = { readonly root: ApiRoot; readonly attempt: number };

/** A run as an atom key, equal by value so a re-render reads the same run. */
class RootKey extends Data.Class<ApiRoot> {}
class RunKey extends Data.Class<{ readonly root: RootKey; readonly attempt: number }> {}

const runKey = ({ root, attempt }: Run) => new RunKey({ root: new RootKey(root), attempt });

/** The check of one run; leaving it unread interrupts it. */
const checkRun = Atom.family(({ root }: RunKey) => {
  return appRuntime.atom(
    Stream.unwrap(
      Effect.gen(function* () {
        const client = yield* NoRedirectClient;
        return check(root).pipe(Stream.provideService(HttpClient.HttpClient, client));
      }),
    ),
  );
});

const keepDraft = appRuntime.fn(saveDraft);

type Final = Extract<Progress, { _tag: 'Passed' | 'Failed' }>;

const checksOf = (progress: Progress): ReadonlyArray<CheckStep> => {
  if (progress._tag === 'Passed') {
    const facts = passedFacts(progress.checked);
    const encrypted = progress.checked.root.scheme === 'https';
    return stepIds.map((step) => ({
      name: stepNames[step],
      state: step === 'secure' && !encrypted ? 'not-encrypted' : 'passed',
      fact: facts[step],
    }));
  }
  const failed = progress._tag === 'Failed';
  const reached = stepIds.indexOf(failed ? progress.problem.step : progress.step);
  return stepIds.map((step, index) => {
    const name = stepNames[step];
    if (index < reached) return { name, state: 'passed' };
    if (index > reached) return { name, state: failed ? 'not-run' : 'waiting' };
    return failed
      ? { name, state: 'failed', fact: failedFact(progress.problem) }
      : { name, state: 'running' };
  });
};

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

/** Reads one run of a check; tells the screen once when it ends. Unmounting it stops the run. */
const Running = ({
  run,
  onFinal,
  onCancel,
}: {
  readonly run: Run;
  readonly onFinal: (final: Final) => void;
  readonly onCancel: () => void;
}) => {
  const result = useAtomValue(checkRun(runKey(run)));
  const progress: Progress = AsyncResult.isSuccess(result)
    ? result.value
    : { _tag: 'At', step: 'reach' };
  const told = useRef(false);
  useEffect(() => {
    if (progress._tag === 'At' || told.current) return;
    told.current = true;
    onFinal(progress);
  }, [progress, onFinal]);
  return (
    <>
      <Checks title="Checks" steps={checksOf(progress)} />
      <Button kind="secondary" label="Cancel" onPress={onCancel} />
    </>
  );
};

/**
 * How much of the screen's bottom the keyboard and the system bar cover. The app draws edge to edge, so Android does
 * not resize the window for the keyboard; the screen lifts its footer itself. Android's keyboard height leaves out the
 * system bar beneath it, iOS's includes it.
 */
const useCoveredHeight = () => {
  const { bottom } = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) =>
      setKeyboard(event.endCoordinates.height),
    );
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return Platform.OS === 'android' ? keyboard + bottom : Math.max(keyboard, bottom);
};

const ServerForm = ({
  initialText,
}: {
  /** The kept draft or the remembered self-hosted address: shown, and not checked until the person asks. */
  readonly initialText: string;
}) => {
  const [text, setText] = useState(initialText);
  // The text once typing has paused; a restored text is not settled, so it sends nothing by itself.
  const [settled, setSettled] = useState<string | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [cancelled, setCancelled] = useState(false);
  // The last outcome for each root, so returning to a checked address shows it without sending again.
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, Final>>(new Map());
  const { saving, unsaved, connect, clearUnsaved } = useConnect();
  const keep = useAtomSet(keepDraft);
  const covered = useCoveredHeight();

  useEffect(() => {
    if (text === initialText) return;
    const timer = setTimeout(() => setSettled(text), typingPause);
    return () => clearTimeout(timer);
  }, [text, initialText]);

  const parsed = settled === undefined ? undefined : parseAddress(settled);
  const root = parsed !== undefined && Result.isSuccess(parsed) ? parsed.success : undefined;
  const outcome = root === undefined ? undefined : outcomes.get(rootText(root));
  const checked = outcome?._tag === 'Passed' ? outcome.checked : undefined;
  const fieldError =
    parsed !== undefined && Result.isFailure(parsed)
      ? addressProblemText[parsed.failure]
      : undefined;

  const onFinal = (final: Final) => {
    if (root !== undefined) setOutcomes((previous) => new Map(previous).set(rootText(root), final));
  };
  const retry = () => {
    if (root !== undefined)
      setOutcomes((previous) => {
        const next = new Map(previous);
        next.delete(rootText(root));
        return next;
      });
    setCancelled(false);
    setAttempt((previous) => previous + 1);
  };
  const edit = (next: string) => {
    setText(next);
    setSettled(undefined);
    setCancelled(false);
    clearUnsaved();
    keep(next);
  };

  // What is under the field: nothing until there is a root, then its last outcome, a cancelled run, or the run.
  const checkArea = () => {
    if (root === undefined) return null;
    if (outcome !== undefined)
      return (
        <>
          <Verdict final={outcome} onRetry={retry} />
          <Checks title="Checks" steps={checksOf(outcome)} />
        </>
      );
    if (cancelled)
      return (
        <Message
          kind="notice"
          title="Check cancelled"
          body="Nothing was saved."
          actions={<Button kind="secondary" label="Try again" onPress={retry} />}
        />
      );
    return (
      <Running
        key={`${rootText(root)}#${attempt}`}
        run={{ root, attempt }}
        onFinal={onFinal}
        onCancel={() => setCancelled(true)}
      />
    );
  };

  // The one action above the keyboard: check what is typed, then continue with what passed.
  const footer = () => {
    if (checked !== undefined)
      return (
        <Button
          kind="primary"
          label={checked.root.scheme === 'https' ? 'Continue' : 'Continue without encryption'}
          busy={saving}
          taskText="Saving server"
          onPress={() => connect(rootText(checked.root))}
        />
      );
    if (root !== undefined) return null;
    return (
      <Button
        kind="secondary"
        label="Check address"
        disabled={text.trim() === ''}
        onPress={() => {
          // The keyboard would cover the checks the person just asked for.
          Keyboard.dismiss();
          setSettled(text);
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
            root === undefined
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
          onSubmitEditing={() => setSettled(text)}
        />
        {checkArea()}
        {unsaved === undefined ? null : (
          <Message
            kind="error"
            title={notSaved.title}
            body={notSaved.checked}
            actions={<Button kind="secondary" label="Try again" onPress={() => connect(unsaved)} />}
          />
        )}
      </ScrollView>
      {action === null ? null : <View style={styles.footer}>{action}</View>}
    </View>
  );
};

/**
 * The server step of connecting to a self-hosted server (prd-007, "Connect and sign in"): one page to type the
 * address, watch its three checks, correct it and continue. The address is checked before anything else is sent to it
 * and remembered only on Continue.
 */
export const SelfHostedScreen = () => {
  const kept = useKeptAddress();
  return kept === undefined ? null : <ServerForm initialText={kept} />;
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  steps: { paddingHorizontal: space[4], paddingTop: space[2] },
  content: { padding: space[4], gap: space[4] },
  footer: { padding: space[4] },
});
