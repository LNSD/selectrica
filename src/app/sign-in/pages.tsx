import { StackActions, useIsFocused, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import { CodeField } from '../../design/code-field';
import { TextAction } from '../../design/link';
import { Message } from '../../design/message';
import { Segmented } from '../../design/segmented';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { useToast } from '../../design/toast';
import type { StagedServer } from '../../services/environment/environments';
import { FormPage } from '../form-page';
import { tryAgainLabel } from '../request-state/messages';
import { attemptIn, attemptOn, type EmailAddress, type SignInAttempt, useAttempt } from './attempt';
import { codeLength, useCodeEntry } from './code-entry';
import type { FormServer } from './completion';
import { useEmailDraft, useKeptDraft } from './draft';
import { EmailForm } from './email-form';
import { ServerHeading } from './heading';
import {
  accessTokenLabel,
  cannotBeReached,
  changeLabel,
  checkingCodeText,
  codeLabel,
  emailedCodeLabel,
  emailHelper,
  enterCodeHeading,
  pathTitle,
  resendLabel,
  sendingText,
  sentTo,
  signedInAs,
  signInLabel,
  signInSteps,
  tokenHelper,
} from './messages';
import { NotSavedMessage } from './not-saved';
import { TokenForm } from './token';

// The pages of a first sign-in (prd-007, "Connect and sign in"): the email or a token on one, the code on the next, so
// a person who leaves to read their code comes back to the page that takes it. Each is a screen of its own, and Back
// goes one page. Signing in again is one form over the screen it interrupted, in `form.tsx`.

/** The server the pages sign in to: the active one at the address shown, or the staged replacement they opened for. */
export interface PageServer {
  readonly server: 'active' | StagedServer;
  readonly url: string;
}

/** The names of the two pages of each server a person can sign in to: the one place they are listed. */
export const pagesOf = {
  active: { email: 'SignIn', code: 'SignInCode' },
  replacement: { email: 'SignInToReplacement', code: 'SignInToReplacementCode' },
} as const;

const formOn = ({ server, url }: PageServer): FormServer => ({ on: server, url });

/** The attempt both pages of a server share. A replacement's key is its own, so the same address staged again starts anew. */
const usePageAttempt = (on: PageServer) => {
  const key = on.server === 'active' ? `active ${on.url}` : `staged ${on.server.environment.key}`;
  return useAttempt(formOn(on), attemptOn(key));
};

const usePathTitle = (url: string) => {
  const navigation = useNavigation();
  useLayoutEffect(() => navigation.setOptions({ title: pathTitle(url) }), [navigation, url]);
};

/**
 * Opens the workspace once signed in, from whichever page is in front, and says there who signed in. Nothing before it
 * applies any more, so Back never returns to sign-in. Under another screen it waits for the person to return, and after
 * they left both pages it never runs, so a late reply moves nobody.
 */
const useArrival = ({ signedInAs: email, end }: SignInAttempt) => {
  const navigation = useNavigation();
  const focused = useIsFocused();
  const toast = useToast();
  const arrive = useEffectEvent((account: string) => {
    end();
    navigation.reset({ index: 0, routes: [{ name: 'Workspace' }] });
    toast(signedInAs(account));
  });
  useEffect(() => {
    if (email !== undefined && focused) arrive(email);
  }, [email, focused]);
};

/** The email and token page. `before` and `after` are around the form, for what only one of its screens says. */
export const EmailPage = ({
  on,
  before,
  after,
}: {
  readonly on: PageServer;
  readonly before?: ReactNode;
  readonly after?: ReactNode;
}) => {
  const navigation = useNavigation();
  const focused = useIsFocused();
  const attempt = usePageAttempt(on);
  const [method, setMethod] = useState<'email' | 'token'>('email');
  const [typed, setTyped] = useState('');
  usePathTitle(on.url);
  useArrival(attempt);

  const keep = useEmailDraft(formOn(on), (kept) => {
    setTyped(kept.email);
    // Beneath the code page, as a start reopens them, that page is open already.
    const left = attemptIn(kept);
    attempt.resume({ ...left, codeIsNext: left.codeFor !== undefined && navigation.isFocused() });
  });

  // Opened from here and not where a code was sent, so a reply that comes while the person is elsewhere waits for them.
  const { codeIsNext, clearCodeNext, signedInAs: arriving } = attempt;
  const openCode = useEffectEvent(() => {
    clearCodeNext();
    navigation.navigate(on.server === 'active' ? pagesOf.active.code : pagesOf.replacement.code);
  });
  useEffect(() => {
    if (codeIsNext && focused && method === 'email') openCode();
  }, [codeIsNext, focused, method]);

  // Back from the code: a restart now opens this page, so the phone no longer says that a code is being entered.
  const backToEmail = useEffectEvent(() => {
    if (typed.trim() !== '' && arriving === undefined) keep(typed.trim());
  });
  useEffect(() => navigation.addListener('focus', () => backToEmail()), [navigation]);

  const formShown = attempt.notSaved === undefined;
  return (
    <FormPage steps={signInSteps(on.url, method)}>
      {before}
      <ServerHeading url={on.url} />
      <NotSavedMessage attempt={attempt} />
      {formShown ? (
        <Segmented
          options={[
            { value: 'email', label: emailedCodeLabel },
            { value: 'token', label: accessTokenLabel },
          ]}
          value={method}
          onChange={setMethod}
        />
      ) : null}
      <EmailForm
        attempt={attempt}
        shown={formShown && method === 'email'}
        typed={typed}
        onType={(next) => {
          setTyped(next);
          keep(next.trim());
        }}
        helper={emailHelper}
      />
      <TokenForm attempt={attempt} shown={formShown && method === 'token'} helper={tokenHelper} />
      {after}
    </FormPage>
  );
};

/**
 * The code page. A start opens it over the email page when a code was asked for before, with the email read from the phone.
 * With no email to enter a code for, as from a link, the email page takes its place.
 */
export const CodePage = ({ on }: { readonly on: PageServer }) => {
  const attempt = usePageAttempt(on);
  const kept = useKeptDraft(on.server);
  usePathTitle(on.url);
  useArrival(attempt);
  const { codeFor, resume, codeIsNext, clearCodeNext } = attempt;
  const left = kept === undefined ? undefined : Option.getOrUndefined(Option.map(kept, attemptIn));

  const resumes = codeFor === undefined && left?.codeFor !== undefined;
  const takeOver = useEffectEvent(() => {
    if (left !== undefined) resume(left);
  });
  useEffect(() => {
    if (resumes) takeOver();
  }, [resumes]);

  // The reply to asking for a code can come after the person went on to this page. It is open already, and must not open
  // again once they go back.
  const alreadyOpen = useEffectEvent(clearCodeNext);
  useEffect(() => {
    if (codeIsNext) alreadyOpen();
  }, [codeIsNext]);

  if (codeFor !== undefined)
    // A code belongs to the email it was sent to.
    return <CodeEntry key={codeFor.email} attempt={attempt} email={codeFor.email} on={on} />;
  if (kept === undefined || resumes) return null;
  return <ToEmailPage on={on} />;
};

/** Goes to the email page: the one beneath, or in this page's place when there is none. */
const useToEmailPage = (on: PageServer) => {
  const navigation = useNavigation();
  const { email } = on.server === 'active' ? pagesOf.active : pagesOf.replacement;
  return () => navigation.dispatch(StackActions.popTo(email));
};

const ToEmailPage = ({ on }: { readonly on: PageServer }) => {
  const focused = useIsFocused();
  const go = useEffectEvent(useToEmailPage(on));
  useEffect(() => {
    if (focused) go();
  }, [focused]);
  return null;
};

const CodeEntry = ({
  attempt,
  email,
  on,
}: {
  readonly attempt: SignInAttempt;
  readonly email: EmailAddress;
  readonly on: PageServer;
}) => {
  const entry = useCodeEntry(attempt, email);
  const change = useToEmailPage(on);
  const { task, notSaved } = attempt;
  const steps = signInSteps(on.url, 'code');
  if (notSaved !== undefined)
    return (
      <FormPage steps={steps}>
        <NotSavedMessage attempt={attempt} />
      </FormPage>
    );
  return (
    <FormPage
      steps={steps}
      // "Try again" in the card is the same action, so only one of them is offered.
      action={
        entry.unreachable ? undefined : (
          <Button
            kind="primary"
            label={signInLabel}
            onPress={entry.check}
            disabled={!entry.ready && task !== 'checking-code'}
            busy={task === 'checking-code'}
            taskText={checkingCodeText}
          />
        )
      }
    >
      <View>
        <Text variant="heading">{enterCodeHeading}</Text>
        <View style={styles.sentTo}>
          <Text style={styles.email}>{sentTo(email)}</Text>
          <TextAction label={changeLabel} onPress={change} />
        </View>
      </View>
      <CodeField
        label={codeLabel}
        length={codeLength}
        value={entry.code}
        onChangeCode={entry.edit}
        onSubmit={entry.check}
        error={entry.fieldError}
        // Not while a code is being sent: a field that opens disabled takes no focus, and the number pad stays closed.
        disabled={task === 'checking-code'}
        autoFocus
      />
      {entry.unreachable ? (
        <Message
          kind="error"
          title={cannotBeReached.what}
          body={cannotBeReached.codeKept}
          actions={<Button kind="primary" label={tryAgainLabel} onPress={entry.check} />}
        />
      ) : entry.problem === undefined ? null : (
        <Message kind="error" title={entry.problem.what} body={entry.problem.next} />
      )}
      {task === 'asking' ? (
        <Waiting mode="line" text={sendingText} />
      ) : entry.wait !== undefined ? (
        <Text variant="footnote" color="textSecondary">
          {entry.wait}
        </Text>
      ) : (
        <TextAction label={resendLabel} onPress={entry.askAgain} />
      )}
    </FormPage>
  );
};

const styles = StyleSheet.create({
  sentTo: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  email: { flex: 1 },
});
