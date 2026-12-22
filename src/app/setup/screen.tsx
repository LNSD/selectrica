import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Data, Effect, Option, Result, Stream } from 'effect';
import { HttpClient } from 'effect/http';
import { AsyncResult, Atom } from 'effect/reactivity';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, View } from 'react-native';
import { NoRedirectClient } from '../../client/no-redirect';
import { cloudUrl } from '../../client/server';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { Step, type StepState } from '../../design/status';
import { Text } from '../../design/text';
import { TextField } from '../../design/text-field';
import { appRuntime } from '../../runtime/runtime';
import { type ApiRoot, parseAddress, rootText } from './address';
import { check, type Progress, type StepId, stepIds } from './check';
import { loadDraft, remember, rememberedUrl, saveDraft } from './draft';
import { addressProblemText, notEncryptedText, problemText, stepNames } from './messages';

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

const cloudRoot = Result.getOrThrow(parseAddress(cloudUrl));

const startState = appRuntime.atom(Effect.all({ draft: loadDraft, remembered: rememberedUrl }));
const keepDraft = appRuntime.fn(saveDraft);
const rememberServer = appRuntime.fn(remember);

type Final = Extract<Progress, { _tag: 'Passed' | 'Failed' }>;

const stepStates = (progress: Progress): ReadonlyArray<StepState> => {
  const reached =
    progress._tag === 'At'
      ? stepIds.indexOf(progress.step)
      : progress._tag === 'Failed'
        ? stepIds.indexOf(progress.problem.step)
        : stepIds.length;
  return stepIds.map((_step, index) => {
    if (index < reached) return 'passed';
    if (index > reached) return progress._tag === 'Failed' ? 'not-run' : 'waiting';
    return progress._tag === 'Failed' ? 'failed' : 'running';
  });
};

/** The steps of a check, then its outcome: the checked address and version, or what failed and how to fix it. */
const CheckView = ({
  progress,
  onCancel,
  onRetry,
}: {
  readonly progress: Progress;
  /** Offered while the check runs, when given. */
  readonly onCancel?: () => void;
  /** Offered after a failure, when given. */
  readonly onRetry?: () => void;
}) => {
  const states = stepStates(progress);
  const encrypted = progress._tag !== 'Passed' || progress.checked.root.scheme === 'https';
  return (
    <View style={styles.group}>
      {stepIds.map((step: StepId, index) => (
        <Step
          key={step}
          index={index + 1}
          count={stepIds.length}
          name={stepNames[step]}
          state={step === 'secure' && !encrypted ? 'not-encrypted' : (states[index] ?? 'waiting')}
        />
      ))}
      {progress._tag === 'At' && onCancel !== undefined ? (
        <Button kind="secondary" label="Cancel" onPress={onCancel} />
      ) : null}
      {progress._tag === 'Failed' ? (
        <Message
          kind="error"
          title={problemText(progress.problem).title}
          body={problemText(progress.problem).fix}
          actions={
            onRetry === undefined ? undefined : (
              <Button kind="secondary" label="Try again" onPress={onRetry} />
            )
          }
        />
      ) : null}
      {progress._tag === 'Passed' ? (
        <View style={styles.group}>
          <Text variant="headline">{rootText(progress.checked.root)}</Text>
          <Text color="textSecondary">
            {Option.match(progress.checked.version, {
              onNone: () => 'Multica, version not reported',
              onSome: (version) => `Multica ${version}`,
            })}
          </Text>
          {encrypted ? null : (
            <Message kind="warning" title={notEncryptedText.title} body={notEncryptedText.body} />
          )}
        </View>
      ) : null}
    </View>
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
  return <CheckView progress={progress} onCancel={onCancel} />;
};

/**
 * How much of the screen the keyboard covers. The app draws edge to edge, so Android does not resize the window for
 * the keyboard; the screen lifts its footer itself.
 */
const useKeyboardHeight = () => {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) =>
      setHeight(event.endCoordinates.height),
    );
    const hidden = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
};

type Choice = 'none' | 'cloud' | 'self';

const SetupForm = ({
  initialText,
}: {
  /** The kept draft or the remembered self-hosted address: shown, and not checked until the person asks. */
  readonly initialText: string;
}) => {
  const [text, setText] = useState(initialText);
  const [choice, setChoice] = useState<Choice>(initialText === '' ? 'none' : 'self');
  // The text once typing has paused; a restored text is not settled, so it sends nothing by itself.
  const [settled, setSettled] = useState<string | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [cancelled, setCancelled] = useState(false);
  // The last outcome for each root, so returning to a checked address shows it without sending again.
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, Final>>(new Map());
  const [continuing, setContinuing] = useState(false);
  // The address whose saving failed, so the person can try saving it again.
  const [unsaved, setUnsaved] = useState<string | undefined>(undefined);
  const keep = useAtomSet(keepDraft);
  const keyboard = useKeyboardHeight();
  const rememberNow = useAtomSet(rememberServer, { mode: 'promise' });
  const navigation = useNavigation();

  useEffect(() => {
    if (choice !== 'self' || text === initialText) return;
    const timer = setTimeout(() => setSettled(text), typingPause);
    return () => clearTimeout(timer);
  }, [choice, text, initialText]);

  const parsed = settled === undefined ? undefined : parseAddress(settled);
  const root: ApiRoot | undefined =
    choice === 'cloud'
      ? cloudRoot
      : parsed !== undefined && Result.isSuccess(parsed)
        ? parsed.success
        : undefined;
  const outcome = root === undefined ? undefined : outcomes.get(rootText(root));
  // A kept or remembered address, shown as it was: it is checked only when the person asks.
  const restoredUnchecked =
    choice === 'self' && settled === undefined && text === initialText && text !== '';
  const fieldError =
    parsed !== undefined && Result.isFailure(parsed)
      ? addressProblemText[parsed.failure]
      : undefined;

  const goOn = (url: string) => {
    setContinuing(true);
    setUnsaved(undefined);
    rememberNow(url)
      .then(() => navigation.navigate('SignIn'))
      .catch(() => setUnsaved(url))
      .finally(() => setContinuing(false));
  };

  const onFinal = (final: Final) => {
    if (root === undefined) return;
    setOutcomes((previous) => new Map(previous).set(rootText(root), final));
    // Cloud opens sign-in once its check passes; a self-hosted server waits for Continue.
    if (choice === 'cloud' && final._tag === 'Passed') goOn(cloudUrl);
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
    setChoice(next.trim() === '' ? 'none' : 'self');
    setSettled(undefined);
    setCancelled(false);
    setUnsaved(undefined);
    keep(next);
  };

  // What the check area shows: nothing until there is a root, then its last outcome, a cancelled run, or the run.
  const checkArea = () => {
    if (root === undefined) return null;
    if (outcome !== undefined) return <CheckView progress={outcome} onRetry={retry} />;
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
  const selfPassed = choice === 'self' && outcome?._tag === 'Passed' ? outcome : undefined;

  return (
    <View style={[styles.screen, { paddingBottom: keyboard }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text variant="heading">Connect to Multica</Text>
        <Text>Use Multica Cloud, or enter the address of a server you host.</Text>
        <Button
          kind={choice === 'self' ? 'secondary' : 'primary'}
          label="Use Multica Cloud"
          disabled={continuing}
          onPress={() => {
            setChoice('cloud');
            setCancelled(false);
            setUnsaved(undefined);
            if (outcomes.get(rootText(cloudRoot))?._tag === 'Passed') goOn(cloudUrl);
            else retry();
          }}
        />
        {choice === 'cloud' ? checkArea() : null}
        <Text variant="headline" role="heading">
          Self-hosted server
        </Text>
        <TextField
          kind="url"
          label="Server address"
          helper="The API address, such as multica.example.com or 100.64.0.2:8080"
          value={text}
          onChangeText={edit}
          error={fieldError}
          // The address can't change while it is being saved, so the save always matches what is on screen.
          disabled={continuing}
          returnKeyType="go"
          onSubmitEditing={() => setSettled(text)}
        />
        {restoredUnchecked ? (
          <Button kind="secondary" label="Check this address" onPress={() => setSettled(text)} />
        ) : null}
        {choice === 'self' ? checkArea() : null}
        {unsaved !== undefined ? (
          <Message
            kind="error"
            title="Couldn't save the server"
            body="The check passed, but this phone couldn't store the address. Nothing was changed."
            actions={<Button kind="secondary" label="Try again" onPress={() => goOn(unsaved)} />}
          />
        ) : null}
        <NavigationRow title="About selectrica" onPress={() => navigation.navigate('About')} />
      </ScrollView>
      {selfPassed !== undefined ? (
        <View style={styles.footer}>
          <Button
            kind="primary"
            label="Continue"
            busy={continuing}
            taskText="Saving server"
            onPress={() => goOn(rootText(selfPassed.checked.root))}
          />
        </View>
      ) : null}
    </View>
  );
};

/**
 * First-run setup: Multica Cloud in one tap, or a self-hosted address in one field, checked before anything else is
 * sent to it and remembered only on Continue (prd-007, "Connect and sign in"). Nothing is sent until the person
 * chooses.
 */
export const SetupScreen = () => {
  const start = useAtomValue(startState);
  return (
    <>
      {AsyncResult.isSuccess(start) ? (
        <SetupForm
          initialText={Option.getOrElse(start.value.draft, () =>
            Option.getOrElse(
              Option.filter(start.value.remembered, (url) => url !== cloudUrl),
              () => '',
            ),
          )}
        />
      ) : null}
    </>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space[4], gap: space[4] },
  group: { gap: space[3] },
  footer: { padding: space[4] },
});
