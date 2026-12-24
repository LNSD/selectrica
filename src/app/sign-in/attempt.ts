import { RegistryContext, useAtomSet, useAtomValue } from '@effect/atom-react';
import { DateTime, Duration, Effect, Exit, Option, Redacted, Schema } from 'effect';
import { Atom } from 'effect/reactivity';
import { useContext } from 'react';
import { readAccountWith } from '../../client/account';
import type { Failure } from '../../client/failure';
import { sendCode, verifyCode } from '../../client/sign-in';
import { appRuntime } from '../../runtime/runtime';
import { type Draft, Session } from '../../services/session';
import type { FailureMessage } from '../request-state/messages';
import {
  completeWith,
  type Ending,
  endingOf,
  type FormServer,
  failureIn,
  sessionOn,
} from './completion';
import { sendFailure } from './messages';

/**
 * How long after a code is asked for a new one may be: the server refuses another within a minute and says no wait
 * (adr-014, "Server evidence"), so the app keeps this one.
 */
export const resendWait = Duration.minutes(1);

/** An email a code can be sent to or checked for: never empty, and trimmed by `emailIn`. The server judges the rest. */
const EmailAddress = Schema.NonEmptyString.pipe(Schema.brand('EmailAddress'));
export type EmailAddress = typeof EmailAddress.Type;
const decodeEmail = Schema.decodeUnknownOption(EmailAddress);
export const emailIn = (text: string) => decodeEmail(text.trim());

/** A personal access token: every one starts with `mul_` (adr-014 decision 4). */
const AccessToken = Schema.String.check(Schema.isStartingWith('mul_')).pipe(
  Schema.brand('AccessToken'),
);
export type AccessToken = typeof AccessToken.Type;
export const accessTokenIn = Schema.decodeUnknownOption(AccessToken);

/** The time an email has to wait for a new code: from when one was asked for, until another may be. */
export interface Wait {
  readonly email: EmailAddress;
  readonly from: DateTime.Utc;
  readonly until: DateTime.Utc;
}

/** The wait after a code was asked for at `from`. */
const waitAfter = (email: EmailAddress, from: DateTime.Utc): Wait => ({
  email,
  from,
  until: DateTime.addDuration(from, resendWait),
});

/** Whether a new code may be asked for now; a clock moved back before the request allows it. */
export const isOver = ({ from, until }: Wait, now: DateTime.Utc) =>
  DateTime.isLessThan(now, from) || DateTime.isGreaterThanOrEqualTo(now, until);

type NotSaved = Extract<Ending, { readonly kind: 'not-saved' }>;

/**
 * A sign-in under way on one server, as its pages share it. It is in memory only, and holds neither the code nor the
 * token: each is in the page it is entered on, and goes when that page closes.
 */
interface Attempt {
  /** The request running. One at a time over every page, so none ends after another sign-in and replaces it. */
  readonly task?: 'asking' | 'checking-code' | 'checking-token' | 'saving';
  /** The email a code is entered for, with what to tell where it is entered; none until the person goes on to that. */
  readonly codeFor?: { readonly email: EmailAddress; readonly problem?: FailureMessage };
  /** The code page is to be opened, once the page that leads there is in front. A form with no code page ignores it. */
  readonly codeIsNext: boolean;
  readonly wait?: Wait;
  /** A sign-in the server accepted and the phone did not save. It is saved again as it is: a code works only once. */
  readonly notSaved?: NotSaved;
  /** The email of the account signed in, until the app has moved on to it. */
  readonly signedInAs?: string;
}

const notBegun: Attempt = { codeIsNext: false };

/**
 * The attempt on one server, by a key that no two servers have: every page and prompt that signs in to it shares it. It
 * ends when the last of them closes, or when its request does if that is later.
 */
const attemptOn = Atom.family((_server: string) => Atom.make(notBegun));

/** A replacement's key is its own, so the same address staged again starts anew. */
const keyOf = ({ on, url }: FormServer) =>
  on === 'active' ? `active ${url}` : `staged ${on.environment.key}`;

const askForCode = appRuntime.fn(
  ({ form, email }: { readonly form: FormServer; readonly email: EmailAddress }) =>
    Effect.gen(function* () {
      const requestedAt = yield* DateTime.now;
      yield* sendCode(yield* sessionOn(form), email);
      yield* (yield* Session).saveDraft(form.on, { email, requestedAt });
      return requestedAt;
    }).pipe(Effect.withSpan('sign-in.ask-for-code')),
);

const checkCode = appRuntime.fn(
  ({
    form,
    email,
    code,
  }: {
    readonly form: FormServer;
    readonly email: EmailAddress;
    readonly code: string;
  }) =>
    completeWith(form, (server) =>
      Effect.map(verifyCode(server, email, code), ({ token, user }) => ({
        secret: token,
        kind: 'session' as const,
        account: user,
      })),
    ).pipe(Effect.withSpan('sign-in.check-code')),
);

const checkToken = appRuntime.fn(
  ({ form, token }: { readonly form: FormServer; readonly token: AccessToken }) => {
    const secret = Redacted.make<string>(token);
    // Checked against the account before it is saved (adr-014 decision 4).
    return completeWith(form, (server) =>
      Effect.map(readAccountWith({ secret, server }), (account) => ({
        secret,
        kind: 'token' as const,
        account,
      })),
    ).pipe(Effect.withSpan('sign-in.check-token'));
  },
);

const saveAgain = appRuntime.fn(({ retry, email }: NotSaved) => endingOf(retry, email));

const saveDraft = appRuntime.fn(
  ({ form, draft }: { readonly form: FormServer; readonly draft: Draft }) =>
    Effect.gen(function* () {
      // Kept only for the server it was entered for.
      yield* sessionOn(form);
      yield* (yield* Session).saveDraft(form.on, draft);
    }),
);

/**
 * What a page can do with the attempt on the server of `form`, and to no other. Each request is refused while another
 * runs, and returns the failure to tell on the page that made it, if there is one.
 */
export const useAttempt = (form: FormServer) => {
  const atom = attemptOn(keyOf(form));
  const registry = useContext(RegistryContext);
  const attempt = useAtomValue(atom);
  const ask = useAtomSet(askForCode, { mode: 'promiseExit' });
  const verify = useAtomSet(checkCode, { mode: 'promiseExit' });
  const present = useAtomSet(checkToken, { mode: 'promiseExit' });
  const save = useAtomSet(saveAgain, { mode: 'promiseExit' });
  const keep = useAtomSet(saveDraft);

  // Read where they are used, not from the last render: a second tap may come before the first one is drawn.
  const now = () => registry.get(atom);
  const change = (next: Partial<Attempt>) => registry.set(atom, { ...now(), ...next });
  const waitOf = (email: EmailAddress) => {
    const { wait } = now();
    return wait?.email === email ? wait : undefined;
  };

  const run = async <A>(task: NonNullable<Attempt['task']>, request: () => Promise<A>) => {
    if (now().task !== undefined) return undefined;
    // The request outlives its page, so the attempt does too: a page opened again finds it running (adr-004 decision 25).
    const release = registry.mount(atom);
    change({ task });
    try {
      return await request();
    } finally {
      change({ task: undefined });
      release();
    }
  };

  // A reply for a server that is no longer active saved nothing, so nothing follows it (adr-014 decision 14).
  const finish = (ending: Ending) =>
    change({
      notSaved: ending.kind === 'not-saved' ? ending : undefined,
      signedInAs: ending.kind === 'signed-in' ? ending.email : undefined,
    });

  /**
   * Goes on to entering a code for `email`, sending nothing. `refused` is what to tell there when a new code was just
   * asked for and refused because of one sent moments ago.
   */
  const enterCode = (email: EmailAddress, refused?: FailureMessage) => {
    const askedAt =
      waitOf(email)?.from ?? (refused === undefined ? undefined : DateTime.nowUnsafe());
    // The phone keeps the time a code was asked for while the code is being entered: that is how a restart knows.
    if (askedAt !== undefined) keep({ form, draft: { email, requestedAt: askedAt } });
    change({ codeFor: { email, problem: refused }, codeIsNext: true });
  };

  /**
   * Goes on to entering the code just asked for, unless the person went on with another email while it was asked for:
   * theirs stays, and is the one a restart fills in. `before` is what a code was entered for when it was asked for.
   */
  const enterAskedCode = (
    email: EmailAddress,
    before: Attempt['codeFor'],
    refused?: FailureMessage,
  ) => {
    const { codeFor } = now();
    if (codeFor !== undefined && codeFor !== before && codeFor.email !== email)
      return keep({ form, draft: { email: codeFor.email } });
    enterCode(email, refused);
  };

  const complete = async (
    task: 'checking-code' | 'checking-token',
    check: () => ReturnType<typeof verify>,
  ): Promise<Failure | undefined> => {
    const exit = await run(task, check);
    if (exit === undefined) return undefined;
    if (Exit.isFailure(exit)) return Option.getOrUndefined(failureIn(exit));
    finish(exit.value);
    return undefined;
  };

  return {
    ...attempt,
    waitOf,
    enterCode,
    enterAskedCode,
    /** The code page is open. */
    clearCodeNext: () => change({ codeIsNext: false }),
    /** Goes back to the email. The wait for a new code goes on. */
    leaveCode: () => change({ codeFor: undefined }),
    /** Takes over what an earlier run of the app left. */
    resume: (left: Pick<Attempt, 'codeFor' | 'wait'> & Partial<Pick<Attempt, 'codeIsNext'>>) =>
      change(left),
    /** Asks the server to email a code. Returns `sent`, or what to tell the person. */
    askForCode: async (
      email: EmailAddress,
    ): Promise<
      'sent' | { readonly failure: Failure; readonly told: FailureMessage } | undefined
    > => {
      const exit = await run('asking', () => ask({ form, email }));
      if (exit === undefined) return undefined;
      if (Exit.isSuccess(exit)) {
        change({ wait: waitAfter(email, exit.value) });
        return 'sent';
      }
      const failed = failureIn(exit);
      if (Option.isNone(failed)) return undefined;
      const failure = failed.value;
      if (failure.kind === 'too-many-requests' && Option.isSome(failure.retryAt))
        change({
          wait: { email, from: DateTime.nowUnsafe(), until: failure.retryAt.value },
        });
      return { failure, told: sendFailure(failure, Option.fromUndefinedOr(waitOf(email)?.until)) };
    },
    checkCode: (email: EmailAddress, code: string) =>
      complete('checking-code', () => verify({ form, email, code })),
    checkToken: (token: AccessToken) => complete('checking-token', () => present({ form, token })),
    saveAgain: async (unsaved: NotSaved) => {
      const exit = await run('saving', () => save(unsaved));
      if (exit !== undefined && Exit.isSuccess(exit)) finish(exit.value);
    },
    startOver: () => change({ notSaved: undefined }),
    /** The app has moved on to the account, so the attempt is over. */
    end: () => registry.set(atom, notBegun),
  };
};

export type SignInAttempt = ReturnType<typeof useAttempt>;

/** What a kept draft says of an attempt: a code asked for means the person was entering it. */
export const attemptIn = ({ email, requestedAt }: Draft): Pick<Attempt, 'codeFor' | 'wait'> => {
  const address = emailIn(email);
  if (requestedAt === undefined || Option.isNone(address)) return {};
  return { codeFor: { email: address.value }, wait: waitAfter(address.value, requestedAt) };
};
