/** @module-tag integration */
import { useAtomValue } from '@effect/atom-react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Clock, Deferred, Duration, Effect, Layer, Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { TestClock } from 'effect/testing';
import { type ReactNode, useState } from 'react';
import { AppState, DeviceEventEmitter, Keyboard, StyleSheet, Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { RequestView } from '../../src/app/request-state/request-view';
import { promptOpen } from '../../src/app/session';
import { resendWait } from '../../src/app/sign-in/attempt';
import { promptIntro } from '../../src/app/sign-in/messages';
import { ClientFailure, signedOut } from '../../src/client/failure';
import {
  type Answer,
  appClientLayer,
  json,
  testServerUrl,
  transportFailure,
} from '../../src/client/test-transport';
import { Button } from '../../src/design/button';
import * as DeviceSecrets from '../../src/runtime/device-secrets';
import { SecretStoreContext } from '../../src/runtime/provider';
import { SecretFailure, SecretStore } from '../../src/services/environment/secrets';
import { writeTo } from '../../src/trace/trace';
import {
  closePromptWithBack,
  confirmSignOut,
  press,
  record,
  scrollerOf,
  signInAgainOnAccount,
  signOut,
  titleBarShows,
} from './helpers';
import { phoneInsets } from './phone-insets';
import { navigation, openUrl, renderApp } from './render-app';
import { secureStore } from './secure-store.setup';
import { remembered, signedIn, testAccount } from './signed-in';

// Every request the app sends reaches this stub, by method and path; each test sets its own answers. Only the
// transport is replaced: the session, the stored sign-in and the screens run as they ship (adr-004 decision 27).
const stub = {
  answers: new Map<string, Answer>(),
  sent: [] as Array<{
    origin: string;
    method: string;
    path: string;
    headers: Record<string, string>;
    body: string;
  }>,
};

const services = appClientLayer((request) => {
  const { origin, pathname: path } = new URL(request.url);
  const body =
    request.body._tag === 'Uint8Array' ? new TextDecoder().decode(request.body.body) : '';
  stub.sent.push({ origin, method: request.method, path, headers: request.headers, body });
  const answer = stub.answers.get(`${request.method} ${path}`);
  return answer === undefined ? transportFailure(request) : answer(request);
});

/** The phone's protected store, which fails every read and write while `locked`. */
const protectedStore = { locked: false };
const secrets = Layer.effect(
  SecretStore,
  Effect.map(SecretStore, (store) => {
    const unlessLocked = <A,>(work: Effect.Effect<A, SecretFailure>) =>
      Effect.suspend(() =>
        protectedStore.locked ? Effect.fail(new SecretFailure({ cause: 'locked' })) : work,
      );
    return SecretStore.of({
      get: (id) => unlessLocked(store.get(id)),
      set: (id, secret) => unlessLocked(store.set(id, secret)),
      remove: (id) => unlessLocked(store.remove(id)),
      ids: unlessLocked(store.ids),
      relist: (inUse) =>
        protectedStore.locked
          ? Effect.fail(new SecretFailure({ cause: 'locked' }))
          : store.relist(inUse),
    });
  }),
).pipe(Layer.provide(DeviceSecrets.layer));

const withSecrets = ({ children }: { readonly children: ReactNode }) => (
  <SecretStoreContext.Provider value={secrets}>{children}</SecretStoreContext.Provider>
);

/** App storage refuses to write `refused` until the returned function is called. */
const refuseWrites = (refused: string) => {
  const setItem = AsyncStorage.setItem;
  const restore = () => {
    AsyncStorage.setItem = setItem;
  };
  AsyncStorage.setItem = async (key, value) => {
    if (key === refused) throw new Error('disk full');
    return setItem(key, value);
  };
  onTestFinished(restore);
  return restore;
};

const open = (initialUrl: string | Promise<string>) =>
  renderApp({ initialUrl, client: services, wrapper: withSecrets });

/** "Send a new code" while it waits, as a screen reader names it. */
const waitingName = /^Send a new code, available in /;
const waitingAction = () => screen.getByRole('button', { name: waitingName });

const pause = (millis: number) => act(() => vi.advanceTimersByTimeAsync(millis));

/** Lets seconds pass one by one, as a screen that draws each of them sees them. */
const passSeconds = async (seconds: number) => {
  for (let passed = 0; passed < seconds; passed += 1) await pause(1_000);
};

const sentTo = (method: string, path: string) =>
  stub.sent.filter((request) => request.method === method && request.path === path);

/** The requests for the account sent under a token: its check and, once it is signed in, the read that follows. */
const askedUnder = (token: string) =>
  sentTo('GET', '/api/me').filter(({ headers }) => headers.authorization === `Bearer ${token}`);

/** Picks one side of a page's two-way control. */
const choose = async (name: string) => userEvent.press(await screen.findByRole('radio', { name }));

const type = async (label: string, text: string) =>
  userEvent.type(await screen.findByLabelText(label), text);

/** Asks for a code, which the server sends, and gives the field it is entered in. */
const askForCode = async (email = testAccount.email) => {
  stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
  await type('Email', email);
  await press('Email me a code');
  return screen.findByLabelText('Code from the email');
};

/** Opens sign-in and asks for a code, and gives the field it is entered in. */
const openCodeEntry = async () => {
  await remembered();
  await open('/sign-in');
  return askForCode();
};

/** Lets the wait for a new code end. */
const waitForResend = () => pause(Duration.toMillis(resendWait));

/** Types and presses the number pad's go key. */
const typeAndGo = (field: Parameters<typeof userEvent.type>[0], text: string) =>
  userEvent.type(field, text, { submitEditing: true });

/** No message the person sees carries a status code (prd-007, "Refresh and recover"). */
const expectNoStatusCode = () =>
  expect(screen.queryByText(/\b(400|401|403|429|500|503)\b/)).not.toBeOnTheScreen();

const session = { token: 'eyJsession', user: testAccount };

const otherServer = 'https://api.multica.ai';
const sentToOther = () => stub.sent.filter((request) => request.origin === otherServer);

const goBack = () => act(async () => navigation.goBack());
const routeNames = () => navigation.getRootState()?.routes.map((route) => route.name);

/** Chooses another server over the open sign-in, which stays mounted beneath its setup and its own sign-in. */
const chooseAnother = async () => {
  await press('Choose another server');
  await press('Multica Cloud, multica.ai');
  expect(await screen.findByText('Sign in to Multica Cloud')).toBeOnTheScreen();
};

/** An answer held until the test gives it, so the person can move on while the request runs. */
const held = () => {
  const reply = Deferred.makeUnsafe<Response>();
  return {
    answer: () => Deferred.await(reply),
    give: (response: Response) => act(() => Effect.runPromise(Deferred.succeed(reply, response))),
  };
};

/** The kept email and request time, as a restart would read them. */
const keptDraft = async () =>
  JSON.parse((await AsyncStorage.getItem('environment/e0/sign-in/draft')) ?? 'null')?.value;

const stored = async () =>
  JSON.stringify(await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()));

afterEach(async () => {
  await cleanup();
  // The phone remembers an open keyboard, and the next test starts with none.
  DeviceEventEmitter.emit('keyboardDidHide');
  vi.restoreAllMocks();
  await AsyncStorage.clear();
});

beforeEach(() => {
  // A signed-in start loads the workspace list; an account with none unless a test says otherwise.
  stub.answers = new Map([['GET /api/workspaces', () => json(200, [])]]);
  stub.sent = [];
  protectedStore.locked = false;
});

describe('signing in with an emailed code', () => {
  test('sends a code, explains a wrong one and signs in with the right one', async () => {
    const records: Array<Record<string, unknown>> = [];
    const previous = writeTo((line) => {
      records.push(JSON.parse(line));
      previous?.(line);
    });
    onTestFinished(() => void writeTo(previous));
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    // The stub records each request before answering it, so the last one sent is this one.
    stub.answers.set('POST /auth/verify-code', () =>
      sentTo('POST', '/auth/verify-code').at(-1)?.body.includes('"123456"')
        ? json(200, session)
        : json(400, { error: 'invalid or expired code' }),
    );
    await open('/sign-in');

    await type('Email', testAccount.email);
    await press('Email me a code');
    expect(await screen.findByText(`Sent to ${testAccount.email}`)).toBeOnTheScreen();
    await type('Code from the email', '000000');
    expect(await screen.findByText('This code is wrong or has expired.')).toBeOnTheScreen();
    expectNoStatusCode();

    await userEvent.clear(screen.getByLabelText(/^Code from the email/));
    await type('Code from the email', '123456');

    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Home');
    // The trace shows the refused code by the kind the person was told, then the sign-in that followed.
    const spans = records.filter((record) => record.type === 'span');
    expect(spans).toContainEqual(
      expect.objectContaining({
        name: 'sign-in.check-code',
        outcome: 'failed',
        failure: 'not-accepted',
      }),
    );
    expect(spans).toContainEqual(
      expect.objectContaining({ name: 'sign-in.check-code', outcome: 'ok' }),
    );
    expect(spans).toContainEqual(
      expect.objectContaining({ name: 'session.complete', outcome: 'ok' }),
    );
    expect(spans).toContainEqual(expect.objectContaining({ name: 'session.renew', outcome: 'ok' }));
    expect(JSON.parse(sentTo('POST', '/auth/send-code')[0]?.body ?? '{}')).toEqual({
      email: testAccount.email,
    });
  });

  test('turns "Sign in" on only for a whole code, and checks it again when the server had a problem', async () => {
    //* Given
    stub.answers.set('POST /auth/verify-code', () => json(500, { error: 'broken' }));
    await openCodeEntry();
    await type('Code from the email', '41830');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    await type('Code from the email', '2');
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);

    //* When
    stub.answers.set('POST /auth/verify-code', () => json(200, session));
    await press('Sign in');

    //* Then
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(2);
  });

  test('checks a code whose last digit was typed, deleted and typed again in quick succession', async () => {
    //* Given
    stub.answers.set('POST /auth/verify-code', () => json(200, session));
    const field = await openCodeEntry();
    await userEvent.type(field, '41830');

    //* When
    // Both before anything is drawn again.
    await act(async () => {
      await Promise.all([
        fireEvent.changeText(field, '418309'),
        fireEvent.changeText(field, '41830'),
      ]);
    });
    expect(sentTo('POST', '/auth/verify-code')).toEqual([]);
    await fireEvent.changeText(field, '418302');

    //* Then
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    const codes = sentTo('POST', '/auth/verify-code').map(({ body }) => JSON.parse(body).code);
    expect(codes).toEqual(['418302']);
  });

  test('sends a refused code no second time until its digits change', async () => {
    //* Given
    stub.answers.set('POST /auth/verify-code', () => json(400, { error: 'invalid code' }));
    const field = await openCodeEntry();
    await userEvent.type(field, '418302');
    expect(await screen.findByText('This code is wrong or has expired.')).toBeOnTheScreen();

    //* When
    await press('Sign in');
    await fireEvent(field, 'submitEditing');
    await userEvent.paste(field, '418302');
    await pause(60_000);

    //* Then
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);
    expect(screen.getByText('This code is wrong or has expired.')).toBeOnTheScreen();
    await userEvent.type(field, '555666');
    await screen.findByText('This code is wrong or has expired.');
    const codes = sentTo('POST', '/auth/verify-code').map(({ body }) => JSON.parse(body).code);
    expect(codes).toEqual(['418302', '555666']);
  });

  test('keeps a refused code at the boxes until a digit starts a new one', async () => {
    //* Given
    await remembered();
    stub.answers.set('POST /auth/verify-code', () => json(400, { error: 'invalid code' }));
    await open('/sign-in');
    await askForCode();
    await type('Code from the email', '418302');
    expect(await screen.findByText('This code is wrong or has expired.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Code from the email')).toHaveDisplayValue('418302');

    //* When
    await type('Code from the email', '9');

    //* Then
    expect(screen.getByLabelText('Code from the email')).toHaveDisplayValue('9');
    expect(screen.queryByText('This code is wrong or has expired.')).not.toBeOnTheScreen();
  });

  test('says when a pasted text holds no code, and keeps the digits', async () => {
    //* Given
    await remembered();
    await open('/sign-in');
    await askForCode();
    await type('Code from the email', '41');

    //* When
    await userEvent.paste(screen.getByLabelText('Code from the email'), 'hello there');

    //* Then
    expect(await screen.findByText("That isn't a 6-digit code.")).toBeOnTheScreen();
    expect(screen.getByLabelText('Code from the email')).toHaveDisplayValue('41');
  });

  test('takes a whole code pasted after one that missed its last digit', async () => {
    //* Given
    await remembered();
    await open('/sign-in');
    await askForCode();
    await userEvent.paste(screen.getByLabelText('Code from the email'), '41830');
    expect(await screen.findByText("That isn't a 6-digit code.")).toBeOnTheScreen();

    //* When
    await userEvent.paste(screen.getByLabelText('Code from the email'), '418302');

    //* Then
    expect(screen.getByLabelText('Code from the email')).toHaveDisplayValue('418302');
  });

  test('keeps a refused code refused when a new one could not be sent', async () => {
    //* Given
    await remembered();
    stub.answers.set('POST /auth/verify-code', () => json(400, { error: 'invalid code' }));
    await open('/sign-in');
    await askForCode();
    await type('Code from the email', '418302');
    await screen.findByText('This code is wrong or has expired.');
    await waitForResend();
    stub.answers.set('POST /auth/send-code', () => json(500, { error: 'smtp failed' }));

    //* When
    await press('Send a new code');
    await screen.findByText('The code could not be sent. The server had a problem delivering it.');

    //* Then
    expect(screen.getByText('This code is wrong or has expired.')).toBeOnTheScreen();
    await type('Code from the email', '7');
    expect(screen.getByLabelText('Code from the email')).toHaveDisplayValue('7');
  });

  test('clears a refused code and its message once a new one is sent', async () => {
    //* Given
    stub.answers.set('POST /auth/verify-code', () => json(400, { error: 'invalid code' }));
    const field = await openCodeEntry();
    await typeAndGo(field, '418302');
    await screen.findByText('This code is wrong or has expired.');
    await waitForResend();

    //* When
    await press('Send a new code');

    //* Then
    expect(screen.getByLabelText('Code from the email')).toHaveDisplayValue('');
    expect(screen.queryByText('This code is wrong or has expired.')).not.toBeOnTheScreen();
  });

  test.each([
    ['closes the number pad to show why a code could not be checked', 500, 1],
    ['keeps the number pad open for a refused code', 400, 0],
  ])('%s', async (_, status, closed) => {
    //* Given
    const dismiss = vi.spyOn(Keyboard, 'dismiss');
    stub.answers.set('POST /auth/verify-code', () => json(status, { error: 'refused' }));
    const field = await openCodeEntry();

    //* When
    await userEvent.type(field, '418302');

    //* Then
    await waitFor(() => expect(field).toBeEnabled());
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);
    expect(dismiss).toHaveBeenCalledTimes(closed);
  });

  test('draws each digit of the code in its own box', async () => {
    const field = await openCodeEntry();

    await userEvent.type(field, '418302');

    // The input itself is all but invisible, so the boxes are what the person reads. They are hidden from a screen reader.
    const drawn = screen.getAllByText(/^[0-9]$/, { includeHiddenElements: true });
    expect(drawn.map((digit) => digit.props.children)).toEqual(['4', '1', '8', '3', '0', '2']);
  });

  test('sends a whole code from the go key', async () => {
    stub.answers.set('POST /auth/verify-code', () => json(200, session));
    const field = await openCodeEntry();

    await typeAndGo(field, '418302');

    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);
  });

  test.each([
    ['with a dash', '418-302'],
    ['in a sentence', 'Your code is 418302, valid until 14:30.'],
  ])('sends once only the digits of a code pasted %s', async (_, text) => {
    //* Given
    stub.answers.set('POST /auth/verify-code', () => json(200, session));
    const field = await openCodeEntry();
    await userEvent.type(field, '41');

    //* When
    await userEvent.paste(field, text);

    //* Then
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(sentTo('POST', '/auth/verify-code').map(({ body }) => JSON.parse(body))).toEqual([
      { email: testAccount.email, code: '418302' },
    ]);
  });

  test.each([
    ['no code', 'hello there'],
    ['two codes', '418302 or 555666'],
    ['a longer number', '4183021'],
  ])('sends nothing after a paste that holds %s', async (_, text) => {
    //* Given
    const field = await openCodeEntry();

    //* When
    await userEvent.paste(field, text);
    await press('Sign in');
    await fireEvent(field, 'submitEditing');

    //* Then
    expect(screen.getByText("That isn't a 6-digit code.")).toBeOnTheScreen();
    expect(field).toHaveDisplayValue('');
    expect(sentTo('POST', '/auth/verify-code')).toEqual([]);
  });

  test('sends no partial code from the go key', async () => {
    const field = await openCodeEntry();

    await typeAndGo(field, '41830');

    expect(sentTo('POST', '/auth/verify-code')).toEqual([]);
  });

  test('takes a code pasted over the digits it begins with, once they are selected', async () => {
    //* Given
    const field = await openCodeEntry();
    await userEvent.type(field, '418');

    //* When
    // As Android reports it: the selection, its end just before the paste, then the text.
    await fireEvent(field, 'focus');
    for (const start of [0, 3])
      await fireEvent(field, 'selectionChange', { nativeEvent: { selection: { start, end: 3 } } });
    await fireEvent.changeText(field, '418302');

    //* Then
    expect(field).toHaveDisplayValue('418302');
  });

  test('ignores the keys while a code is checked', async () => {
    //* Given
    const checking = held();
    stub.answers.set('POST /auth/verify-code', checking.answer);
    const field = await openCodeEntry();
    // Focused throughout, as on the phone, where the number pad stays open during the check.
    await fireEvent(field, 'focus');
    await fireEvent.changeText(field, '418302');
    await fireEvent(field, 'submitEditing');
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);

    //* When
    await fireEvent.changeText(field, '41830');
    await checking.give(json(400, { error: 'invalid code' }));

    //* Then
    expect(await screen.findByText('This code is wrong or has expired.')).toBeOnTheScreen();
    expect(field).toHaveDisplayValue('418302');
  });

  test('offers a new code only after the wait, and sends it', async () => {
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    await open('/sign-in');
    await type('Email', testAccount.email);
    await press('Email me a code');

    expect(await screen.findByRole('button', { name: waitingName })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Send a new code' })).not.toBeOnTheScreen();
    await waitForResend();
    await press('Send a new code');

    expect(sentTo('POST', '/auth/send-code')).toHaveLength(2);
  });

  test('checks a code for the address it was sent to, not one edited meanwhile', async () => {
    await remembered();
    const sending = held();
    stub.answers.set('POST /auth/send-code', sending.answer);
    stub.answers.set('POST /auth/verify-code', () => json(200, session));
    await open('/sign-in');
    await type('Email', testAccount.email);
    await press('Email me a code');
    await type('Email', '.edited');
    expect(screen.getByLabelText('Email')).toHaveDisplayValue(`${testAccount.email}.edited`);

    await sending.give(json(200, { message: 'sent' }));
    await type('Code from the email', '123456');

    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(JSON.parse(sentTo('POST', '/auth/verify-code')[0]?.body ?? '{}')).toEqual({
      email: testAccount.email,
      code: '123456',
    });
  });

  test('has no token to withdraw at sign-out', async () => {
    await remembered();
    stub.answers.set('POST /auth/verify-code', () => json(200, session));
    await open('/sign-in');
    await askForCode();
    await type('Code from the email', '123456');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();

    await signOut();
    await pause(30_000);

    expect(await screen.findByText('Multica Cloud')).toBeOnTheScreen();
    expect(sentTo('GET', '/api/tokens')).toEqual([]);
  });

  test('asks for the email before asking for a code', async () => {
    await remembered();
    await open('/sign-in');

    await type('Email', '  ');
    await press('Email me a code');

    expect(await screen.findByText('Enter your email.')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Code from the email')).not.toBeOnTheScreen();
    expect(stub.sent).toEqual([]);
  });

  test('changes the email, keeping what was typed', async () => {
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    await open('/sign-in');
    await type('Email', testAccount.email);
    await press('Email me a code');

    await press('Change');

    expect(await screen.findByLabelText('Email')).toHaveDisplayValue(testAccount.email);
  });

  test('goes on with the corrected email, and checks the code for it', async () => {
    //* Given
    await remembered();
    await open('/sign-in');
    await askForCode('first@example.test');
    await press('Change');
    await userEvent.clear(await screen.findByLabelText('Email'));

    //* When
    await askForCode('second@example.test');

    //* Then
    expect(screen.getByText('Sent to second@example.test')).toBeOnTheScreen();
    stub.answers.set('POST /auth/verify-code', () => json(400, { error: 'invalid code' }));
    await type('Code from the email', '418302');
    expect(sentTo('POST', '/auth/verify-code').map(({ body }) => JSON.parse(body))).toEqual([
      { email: 'second@example.test', code: '418302' },
    ]);
  });

  test('tells a code asked for too soon and lets the person enter the one sent', async () => {
    await remembered();
    stub.answers.set('POST /auth/send-code', () =>
      json(429, { error: 'please wait before requesting another code' }),
    );
    await open('/sign-in');

    await type('Email', testAccount.email);
    await press('Email me a code');

    expect(await screen.findByText('A code was sent moments ago.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Code from the email')).toBeOnTheScreen();
    // The phone did not ask for that code, so it knows no time to wait until.
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
    expectNoStatusCode();
  });

  test('keeps the typed code when a new one is asked for too soon', async () => {
    await remembered();
    await open('/sign-in');
    await askForCode();
    await type('Code from the email', '123456');
    await waitForResend();
    stub.answers.set('POST /auth/send-code', () =>
      json(429, { error: 'please wait before requesting another code' }),
    );

    await press('Send a new code');

    expect(await screen.findByText('A code was sent moments ago.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Code from the email')).toHaveDisplayValue('123456');
  });

  test('explains a code that could not be delivered', async () => {
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(500, { error: 'smtp failed' }));
    await open('/sign-in');

    await type('Email', testAccount.email);
    await press('Email me a code');

    expect(
      await screen.findByText(
        'The code could not be sent. The server had a problem delivering it.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/smtp/)).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Email')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Code from the email')).not.toBeOnTheScreen();
  });

  test.each([
    { refused: 'the email', status: 400 },
    { refused: 'the account', status: 403 },
  ])('stays on the email when the server refuses $refused', async ({ status }) => {
    //* Given
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(status, { error: 'refused' }));
    await open('/sign-in');
    await type('Email', testAccount.email);

    //* When
    await press('Email me a code');
    await pause(500);

    //* Then
    expect(sentTo('POST', '/auth/send-code')).toHaveLength(1);
    expect(screen.getByLabelText('Email')).toHaveDisplayValue(testAccount.email);
    expect(screen.queryByLabelText('Code from the email')).not.toBeOnTheScreen();
  });

  test('keeps the email and when its code was asked for, and never the code', async () => {
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    await open('/sign-in');

    await type('Email', testAccount.email);
    expect(await keptDraft()).toEqual({ email: testAccount.email });
    await press('Email me a code');
    await type('Code from the email', '987654');

    expect(await keptDraft()).toEqual({
      email: testAccount.email,
      requestedAt: expect.any(Number),
    });
    expect(await stored()).not.toContain('987654');
    expect(JSON.stringify([...secureStore])).not.toContain('987654');
  });

  test('keeps the time of the Effect clock as when a code was asked for', async () => {
    const askedAt = Date.parse('2026-01-01T09:00:00.000Z');
    const clock = Layer.effect(
      Clock.Clock,
      Effect.tap(TestClock.make(), (testClock) => testClock.setTime(askedAt)),
    );
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    await renderApp({
      initialUrl: '/sign-in',
      client: Layer.merge(services, clock),
    });

    await type('Email', testAccount.email);
    await press('Email me a code');

    expect(await screen.findByLabelText('Code from the email')).toBeOnTheScreen();
    expect(await keptDraft()).toEqual({ email: testAccount.email, requestedAt: askedAt });
  });

  test('puts back an email typed before a restart, with no code asked for', async () => {
    await remembered();
    await AsyncStorage.setItem(
      'environment/e0/sign-in/draft',
      record({ email: testAccount.email }),
    );

    await open('/sign-in');

    expect(await screen.findByDisplayValue(testAccount.email)).toBe(screen.getByLabelText('Email'));
  });

  test('opens on the code step after a restart, with the kept email', async () => {
    await remembered();
    const requestedAt = Date.now();
    await AsyncStorage.setItem(
      'environment/e0/sign-in/draft',
      record({ email: testAccount.email, requestedAt }),
    );

    await open('/sign-in');

    expect(await screen.findByText(`Sent to ${testAccount.email}`)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Send a new code' })).not.toBeOnTheScreen();
    expect(waitingAction()).toBeDisabled();
    expect(stub.sent).toEqual([]);
  });

  test('turns a new code on when the original wait ends, after a restart partway through', async () => {
    await remembered();
    await AsyncStorage.setItem(
      'environment/e0/sign-in/draft',
      record({ email: testAccount.email, requestedAt: Date.now() - 45_000 }),
    );
    await open('/sign-in');
    expect(await screen.findByRole('button', { name: waitingName })).toBeDisabled();

    await pause(14_000);
    expect(screen.queryByRole('button', { name: 'Send a new code' })).not.toBeOnTheScreen();
    expect(waitingAction()).toBeDisabled();

    await pause(1_000);
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: waitingName })).not.toBeOnTheScreen();
  });

  test('allows a new code after the clock moved back, and stays usable when the server refuses it', async () => {
    await remembered();
    const requestedAt = Date.now() + 3_600_000;
    await AsyncStorage.setItem(
      'environment/e0/sign-in/draft',
      record({ email: testAccount.email, requestedAt }),
    );
    stub.answers.set('POST /auth/send-code', () =>
      json(429, { error: 'please wait before requesting another code' }),
    );
    await open('/sign-in');

    await press('Send a new code');

    expect(await screen.findByText('Enter that code.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
  });

  test.each([
    { edit: 'typed', cleared: false, shown: 'new@example.test' },
    { edit: 'typed and cleared', cleared: true, shown: '' },
  ])('keeps an email $edit before a slow kept one is read', async ({ cleared, shown }) => {
    await remembered();
    const kept = record({ email: testAccount.email, requestedAt: Date.now() });
    const reading = Deferred.makeUnsafe<string | null>();
    const getItem = AsyncStorage.getItem;
    const read = vi.fn<typeof getItem>((key) =>
      key === 'environment/e0/sign-in/draft'
        ? Effect.runPromise(Deferred.await(reading))
        : getItem(key),
    );
    AsyncStorage.getItem = read;
    onTestFinished(() => {
      AsyncStorage.getItem = getItem;
    });
    await open('/sign-in');
    await type('Email', 'new@example.test');
    if (cleared) await userEvent.clear(screen.getByLabelText('Email'));
    expect(read).toHaveBeenCalledWith('environment/e0/sign-in/draft');

    await act(() => Effect.runPromise(Deferred.succeed(reading, kept)));
    await pause(1_000);

    expect(screen.getByLabelText('Email')).toHaveDisplayValue(shown);
    expect(screen.queryByLabelText('Code from the email')).not.toBeOnTheScreen();
  });
});

describe('signing in with a pasted token', () => {
  test('trims the token and checks it against the account before saving it', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/sign-in');
    await choose('Access token');

    await type('Personal access token', '  mul_pasted0123  ');
    await press('Sign in');

    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    const [check] = sentTo('GET', '/api/me');
    expect(check?.headers.authorization).toBe('Bearer mul_pasted0123');
    // Sign-out does not reach the platform's HTTP cache.
    expect(check?.headers['cache-control']).toBe('no-store');
    expect([...secureStore.values()]).toContain('mul_pasted0123');
  });

  test('is saved, and kept by a restart, on a phone whose list of secret IDs is unreadable', async () => {
    await remembered();
    secureStore.set('secret-ids', 'not a list');
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/sign-in');
    await choose('Access token');

    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');

    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(screen.queryByText('This phone could not save your sign-in.')).not.toBeOnTheScreen();
    await restart();
    await open('/account');
    expect(await screen.findByText(testAccount.name)).toBeOnTheScreen();
    expect([...secureStore.values()]).toContain('mul_pasted0123');
  });

  test('leaves only the account behind it after a first sign-in, and only Welcome after signing out', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/');
    // Setup's Continue, which opens sign-in over setup.
    await act(async () => navigation.navigate('SignIn'));
    await choose('Access token');
    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual(['Home']);

    await signOut();
    await pause(30_000);
    expect(await screen.findByText('Multica Cloud')).toBeOnTheScreen();
    // The saved sign-in is known to be a token, so sign-out tried to withdraw it and says it could not.
    expect(sentTo('GET', '/api/tokens')).not.toEqual([]);
    expect(
      screen.getByText('Signed out on this phone, but a pasted token may still work.'),
    ).toBeOnTheScreen();
    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual(['Home']);
  });

  test('refuses a token without the prefix before sending anything', async () => {
    await remembered();
    await open('/sign-in');
    await choose('Access token');

    await type('Personal access token', 'abc123');
    await press('Sign in');

    expect(await screen.findByText('This is not a personal access token.')).toBeOnTheScreen();
    expect(stub.sent).toEqual([]);
  });

  test('explains a token the server refuses, saves nothing and takes another', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () => json(401, { error: 'invalid token' }));
    await open('/sign-in');
    await choose('Access token');

    await type('Personal access token', 'mul_refused0000');
    await press('Sign in');

    expect(await screen.findByText('The server refused this token.')).toBeOnTheScreen();
    expect(secureStore.size).toBe(0);
    expect(await stored()).not.toContain('mul_refused0000');
    expectNoStatusCode();

    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await userEvent.clear(screen.getByLabelText('Personal access token'));
    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
  });

  test('explains a deleted account directly, with no sign-in prompt', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () =>
      json(401, { error: 'account deleted', code: 'account_deleted' }),
    );
    await open('/sign-in');
    await choose('Access token');

    await type('Personal access token', 'mul_deleted0000');
    await press('Sign in');

    expect(await screen.findByText('This account has been deleted.')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SignIn');
  });
});

describe('switching between the sign-in methods', () => {
  test('leaves an email error behind and keeps what was entered in each', async () => {
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(500, { error: 'smtp failed' }));
    await open('/sign-in');
    await type('Email', testAccount.email);
    await press('Email me a code');
    const problem = 'The code could not be sent. The server had a problem delivering it.';
    expect(await screen.findByText(problem)).toBeOnTheScreen();

    await choose('Access token');
    expect(screen.queryByText(problem)).not.toBeOnTheScreen();
    expect(screen.queryByLabelText('Email')).not.toBeOnTheScreen();
    await type('Personal access token', 'mul_kept00000');
    await choose('Emailed code');

    expect(await screen.findByLabelText('Email')).toHaveDisplayValue(testAccount.email);
    expect(screen.queryByText(problem)).not.toBeOnTheScreen();
    await choose('Access token');
    expect(await screen.findByLabelText('Personal access token')).toHaveDisplayValue(
      'mul_kept00000',
    );
  });

  test('keeps the token open when a code sent before arrives, and offers its entry on return', async () => {
    await remembered();
    const sending = held();
    stub.answers.set('POST /auth/send-code', sending.answer);
    await open('/sign-in');
    await type('Email', testAccount.email);
    await press('Email me a code');
    await choose('Access token');

    await sending.give(json(200, { message: 'sent' }));

    expect(screen.getByLabelText('Personal access token')).toBeOnTheScreen();
    await choose('Emailed code');
    expect(await screen.findByText(`Sent to ${testAccount.email}`)).toBeOnTheScreen();
  });

  test('completes a token check that ends after switching to the email', async () => {
    await remembered();
    const checking = held();
    stub.answers.set('GET /api/me', checking.answer);
    await open('/sign-in');
    await choose('Access token');
    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');
    await choose('Emailed code');

    await checking.give(json(200, testAccount));

    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Home');
  });
});

describe('a request still running in the other method', () => {
  test('holds back asking for a code until the token check ends', async () => {
    await remembered();
    const checking = held();
    stub.answers.set('GET /api/me', checking.answer);
    await open('/sign-in');
    await choose('Access token');
    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');
    await choose('Emailed code');

    // The keyboard's Send, then the button.
    await typeAndGo(await screen.findByLabelText('Email'), testAccount.email);
    await press('Email me a code');
    expect(sentTo('POST', '/auth/send-code')).toEqual([]);

    await checking.give(json(200, testAccount));
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect([...secureStore.values()]).toContain('mul_pasted0123');
  });

  test('holds back a token until the code is sent, so no draft follows the sign-in', async () => {
    await remembered();
    const sending = held();
    stub.answers.set('POST /auth/send-code', sending.answer);
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/sign-in');
    await type('Email', testAccount.email);
    await press('Email me a code');
    await choose('Access token');
    await userEvent.type(await screen.findByLabelText('Personal access token'), 'mul_pasted0123', {
      submitEditing: true,
    });
    expect(sentTo('GET', '/api/me')).toEqual([]);

    await sending.give(json(200, { message: 'sent' }));
    await press('Sign in');

    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(await AsyncStorage.getItem('environment/e0/sign-in/draft')).toBeNull();
  });
});

describe('a token check that ends after choosing another server', () => {
  test('signs in to the server it was sent to, and leaves the new one to sign in to', async () => {
    await remembered();
    const checking = held();
    stub.answers.set('GET /api/me', checking.answer);
    await open('/sign-in');
    await choose('Access token');
    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');
    expect(sentTo('GET', '/api/me')).toHaveLength(1);

    await press('Choose another server');
    await press('Multica Cloud, multica.ai');
    expect(await screen.findByText('Sign in to Multica Cloud')).toBeOnTheScreen();
    await checking.give(json(200, testAccount));

    // The first server stays in use until signing in to the other succeeds, so its sign-in is saved there.
    expect(navigation.getCurrentRoute()?.name).toBe('SignInToReplacement');
    expect(screen.getByText('Sign in to Multica Cloud')).toBeOnTheScreen();
    expect([...secureStore.keys()].filter((key) => key.startsWith('secret.'))).toEqual([
      expect.stringMatching(/^secret\.e0\./),
    ]);
  });

  test('leaves the new sign-in as it was when another server is chosen during the save', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/sign-in');
    await choose('Access token');
    await type('Personal access token', 'mul_pasted0123');
    // The save reads this record of the old server first; held, it ends after the person has moved on.
    const reading = Deferred.makeUnsafe<void>();
    const getItem = AsyncStorage.getItem;
    const read = vi.fn<typeof getItem>(async (key) => {
      if (key === 'environment/e0/sign-out') await Effect.runPromise(Deferred.await(reading));
      return getItem(key);
    });
    AsyncStorage.getItem = read;
    onTestFinished(() => {
      AsyncStorage.getItem = getItem;
    });
    await press('Sign in');
    expect(read).toHaveBeenCalledWith('environment/e0/sign-out');

    await press('Choose another server');
    await press('Multica Cloud, multica.ai');
    expect(await screen.findByText('Sign in to Multica Cloud')).toBeOnTheScreen();
    await type('Email', testAccount.email);
    const routes = () => navigation.getRootState()?.routes.map((route) => route.key);
    const before = routes();
    await act(() => Effect.runPromise(Deferred.succeed(reading, undefined)));
    await pause(1_000);

    // The current route is sign-in even after a reset, so the whole stack is compared.
    expect(routes()).toEqual(before);
    expect(screen.getByLabelText('Email')).toHaveDisplayValue(testAccount.email);

    // Back gives the other server up and returns to the first, which is signed in by now.
    await act(async () => navigation.goBack());
    await act(async () => navigation.goBack());
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual(['Home']);
  });
});

describe('an emailed-code request still running when another server is chosen', () => {
  test.each([
    {
      request: 'a code check',
      path: '/auth/verify-code',
      reply: () => json(200, session),
      submit: async () => {
        stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
        await press('Email me a code');
        await type('Code from the email', '111111');
        await goBack();
      },
    },
    {
      request: 'asking for a code',
      path: '/auth/send-code',
      reply: () => json(200, { message: 'sent' }),
      submit: () => press('Email me a code'),
    },
  ])('sends the new server nothing, after $request', async ({ path, reply, submit }) => {
    await remembered();
    const running = held();
    stub.answers.set(`POST ${path}`, running.answer);
    await open('/sign-in');
    await type('Email', 'first@example.test');
    await submit();
    expect(sentTo('POST', path)).toHaveLength(1);

    await chooseAnother();
    await running.give(reply());
    await pause(1_000);

    expect(sentToOther()).toEqual([]);
    expect(screen.getByLabelText('Email')).toHaveDisplayValue('');
    // A code the first server accepted signs in there, since it is still the server in use.
    const secrets = [...secureStore.keys()].filter((key) => key.startsWith('secret.'));
    expect(secrets.filter((key) => !key.startsWith('secret.e0.'))).toEqual([]);
  });
});

describe('a sign-in begun on one server when another is chosen', () => {
  const backToFirst = async () => {
    await act(async () => navigation.goBack());
    await act(async () => navigation.goBack());
    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual(['SignIn']);
    expect(screen.getByText(`Sign in to ${testServerUrl}`)).toBeOnTheScreen();
  };

  const expectEmptyFirstStep = async () => {
    expect(await screen.findByLabelText('Email')).toHaveDisplayValue('');
    expect(screen.queryByLabelText('Code from the email')).not.toBeOnTheScreen();
  };

  test('keeps a pasted token to its own server, and sends the new one only its own', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/sign-in');
    await choose('Access token');
    await type('Personal access token', 'mul_first00000');

    await chooseAnother();
    await expectEmptyFirstStep();
    await backToFirst();
    expect(screen.getByLabelText('Personal access token')).toHaveDisplayValue('mul_first00000');

    await chooseAnother();
    await choose('Access token');
    expect(await screen.findByLabelText('Personal access token')).toHaveDisplayValue('');
    await type('Personal access token', 'mul_other00000');
    await press('Sign in');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    // Read from each header: printed whole, a request shows its credential as redacted.
    const credentials = sentToOther().map((request) => request.headers.authorization);
    expect(credentials).toContain('Bearer mul_other00000');
    expect(credentials).not.toContain('Bearer mul_first00000');
  });

  test('keeps an email and code to their own server, and sends the new one only its own', async () => {
    await remembered();
    stub.answers.set('POST /auth/verify-code', () => json(200, session));
    await open('/sign-in');
    await askForCode('first@example.test');
    // One digit short, or it would be checked at once.
    await type('Code from the email', '11111');
    await goBack();

    await chooseAnother();
    await expectEmptyFirstStep();
    await backToFirst();
    expect(screen.getByLabelText('Email')).toHaveDisplayValue('first@example.test');

    await chooseAnother();
    await expectEmptyFirstStep();
    await askForCode();
    await type('Code from the email', '222222');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    const checks = sentToOther().filter(({ path }) => path === '/auth/verify-code');
    expect(checks.map(({ body }) => JSON.parse(body))).toEqual([
      { email: testAccount.email, code: '222222' },
    ]);
    expect(JSON.stringify(sentToOther())).not.toMatch(/first@example\.test|11111/);
  });

  test('offers to save an accepted sign-in again only on the server that accepted it', async () => {
    const notSaved = 'This phone could not save your sign-in.';
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/sign-in');
    await choose('Access token');
    await type('Personal access token', 'mul_first00000');
    protectedStore.locked = true;
    await press('Sign in');
    expect(await screen.findByText(notSaved)).toBeOnTheScreen();
    protectedStore.locked = false;

    await chooseAnother();
    await expectEmptyFirstStep();
    expect(screen.queryByText(notSaved)).not.toBeOnTheScreen();
    await backToFirst();

    expect(screen.getByText(notSaved)).toBeOnTheScreen();
    expect(sentToOther()).toEqual([]);
  });

  test('never offers the new server an email kept for the old one before a restart', async () => {
    await remembered();
    await AsyncStorage.setItem(
      'environment/e0/sign-in/draft',
      record({ email: 'first@example.test', requestedAt: Date.now() }),
    );
    await open('/sign-in');
    expect(await screen.findByText('Sent to first@example.test')).toBeOnTheScreen();
    await goBack();

    await chooseAnother();
    await expectEmptyFirstStep();
    await backToFirst();

    expect(screen.getByLabelText('Email')).toHaveDisplayValue('first@example.test');
    expect(stub.sent).toEqual([]);
  });

  test('is emptied when the switch ends only after Back', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/sign-in');
    await choose('Access token');
    await type('Personal access token', 'mul_first00000');
    await chooseAnother();
    const write = AsyncStorage.setItem;
    const writing = Promise.withResolvers<void>();
    const held = vi.fn<typeof write>(async (key, value) => {
      if (key === 'environments') await writing.promise;
      return write(key, value);
    });
    AsyncStorage.setItem = held;
    onTestFinished(() => {
      AsyncStorage.setItem = write;
    });
    await choose('Access token');
    await type('Personal access token', 'mul_other00000');
    await press('Sign in');
    await pause(200);
    expect(held).toHaveBeenCalledWith('environments', expect.anything());

    await backToFirst();
    await act(async () => writing.resolve());
    await pause(1_000);

    // The first screen now names the new server, so nothing typed for the old one may be left in it.
    expect(screen.getByText('Sign in to Multica Cloud')).toBeOnTheScreen();
    await expectEmptyFirstStep();
    await choose('Access token');
    expect(await screen.findByLabelText('Personal access token')).toHaveDisplayValue('');
  });
});

describe('the code page when another server is chosen over it', () => {
  test('gives way to an empty email page when the switch ends only after Back', async () => {
    //* Given
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    await open('/sign-in');
    await type('Email', 'first@example.test');
    await press('Email me a code');
    await type('Code from the email', '111111');
    await act(async () => openUrl('/setup'));
    await press('Multica Cloud, multica.ai');
    await screen.findByText('Sign in to Multica Cloud');
    const write = AsyncStorage.setItem;
    const switching = Promise.withResolvers<void>();
    AsyncStorage.setItem = async (key, value) => {
      if (key === 'environments') await switching.promise;
      return write(key, value);
    };
    onTestFinished(() => {
      AsyncStorage.setItem = write;
    });
    await choose('Access token');
    await type('Personal access token', 'mul_other00000');
    await press('Sign in');
    await pause(200);
    await goBack();
    await goBack();
    expect(navigation.getCurrentRoute()?.name).toBe('SignInCode');

    //* When
    await act(async () => switching.resolve());
    await pause(1_000);

    //* Then
    expect(screen.queryByText('Sent to first@example.test')).not.toBeOnTheScreen();
    expect(screen.getByText('Sign in to Multica Cloud')).toBeOnTheScreen();
    expect(screen.getByLabelText('Email')).toHaveDisplayValue('');
  });
});

describe('leaving setup without choosing another server', () => {
  test('returns to the sign-in with what was typed', async () => {
    await remembered();
    await open('/sign-in');
    await choose('Access token');
    await type('Personal access token', 'mul_kept00000');

    await press('Choose another server');
    expect(navigation.getCurrentRoute()?.name).toBe('Setup');
    await act(async () => navigation.goBack());

    expect(navigation.getCurrentRoute()?.name).toBe('SignIn');
    expect(screen.getByLabelText('Personal access token')).toHaveDisplayValue('mul_kept00000');
  });
});

describe('a sign-in that ends after the person left it', () => {
  const routes = () => navigation.getRootState()?.routes.map((route) => route.key);

  const submitToken = async () => {
    await choose('Access token');
    return submitPastedToken();
  };

  /** Sends a pasted token whose check stays held. */
  const submitPastedToken = async () => {
    const checking = held();
    stub.answers.set('GET /api/me', checking.answer);
    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');
    expect(askedUnder('mul_pasted0123')).toHaveLength(1);
    return async () => {
      await checking.give(json(200, testAccount));
      await pause(1_000);
      expect([...secureStore.values()]).toContain('mul_pasted0123');
    };
  };

  /** Sends an emailed code whose check stays held. */
  const submitCode = async () => {
    const checking = held();
    stub.answers.set('POST /auth/verify-code', checking.answer);
    await askForCode();
    await type('Code from the email', '123456');
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);
    return async () => {
      await checking.give(json(200, session));
      await pause(1_000);
      expect([...secureStore.values()]).toContain(session.token);
    };
  };

  test.each([
    { method: 'a pasted token', submit: submitToken },
    { method: 'an emailed code', submit: submitCode },
  ])('leaves the screen opened after Back as it is, with $method', async ({ submit }) => {
    // From home, as a start opens: it stays under the others and hands over to the workspace once signed in.
    await open('/');
    await press('Multica Cloud, multica.ai');
    const finish = await submit();
    await act(async () => navigation.goBack());
    await act(async () => navigation.navigate('About'));
    const before = routes();

    await finish();

    expect(routes()).toEqual(before);
    expect(navigation.getCurrentRoute()?.name).toBe('About');

    await act(async () => navigation.goBack());
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    // With a token, the same Home held Welcome, with its title bar, until now.
    expect(titleBarShows('Home')).toBe(false);
    expect(screen.queryByText('Selectrica')).not.toBeOnTheScreen();
  });

  test('waits under a screen opened over it, and goes on when the person returns', async () => {
    await remembered();
    await open('/sign-in');
    const finish = await submitToken();
    await act(async () => navigation.navigate('About'));

    await finish();
    expect(navigation.getCurrentRoute()?.name).toBe('About');

    await act(async () => navigation.goBack());
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual(['Home']);
  });

  test('leaves the screen opened after dismissing the prompt as it is', async () => {
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    await open('/');
    expect(await screen.findByText('Sign in again')).toBeOnTheScreen();
    await press('Use a personal access token instead');
    const finish = await submitPastedToken();
    await act(async () => navigation.goBack());
    await act(async () => navigation.navigate('About'));
    const before = routes();
    stub.answers.set('GET /api/workspaces', () => json(200, []));

    await finish();

    expect(routes()).toEqual(before);
  });
});

describe('a sign-in page left while its request runs, and opened again', () => {
  const emailedCode = {
    method: 'an emailed code',
    request: 'POST /auth/verify-code',
    sent: () => sentTo('POST', '/auth/verify-code'),
    tries: () => sentTo('POST', '/auth/verify-code').length,
    refused: () => json(400, { error: 'invalid code' }),
    field: 'Code from the email',
    another: '654321',
    // Its last digit sends it.
    submit: async () => {},
    accepted: session,
    // Off while the code is checked.
    running: 'Email me a code',
    enter: async () => {
      await askForCode();
      await type('Code from the email', '123456');
    },
    leave: async () => {
      await goBack();
      await goBack();
    },
    comeBack: () => act(async () => navigation.navigate('SignIn')),
    /** The code page opens again once the server says that a code was sent moments ago. */
    tryAgain: async () => {
      stub.answers.set('POST /auth/send-code', () => json(429, { error: 'too many requests' }));
      await press('Email me a code');
      expect(await screen.findByText('A code was sent moments ago.')).toBeOnTheScreen();
    },
  };
  const pastedToken = {
    method: 'a pasted token',
    request: 'GET /api/me',
    sent: () => askedUnder('mul_pasted0123'),
    // Each token is checked, and the one accepted then reads the account.
    tries: () => new Set(sentTo('GET', '/api/me').map(({ headers }) => headers.authorization)).size,
    refused: () => json(401, { error: 'invalid token' }),
    field: 'Personal access token',
    another: 'mul_second0123',
    accepted: testAccount,
    running: 'Checking the token…',
    enter: async () => {
      await choose('Access token');
      await type('Personal access token', 'mul_pasted0123');
      await press('Sign in');
    },
    submit: () => press('Sign in'),
    leave: goBack,
    comeBack: async () => {
      await act(async () => navigation.navigate('SignIn'));
      await choose('Access token');
    },
    tryAgain: async () => {},
  };

  /** Sends what `method` enters, with the reply held, then leaves for setup and comes back. */
  const leaveAndReturn = async (method: typeof emailedCode | typeof pastedToken) => {
    const checking = held();
    stub.answers.set(method.request, checking.answer);
    await remembered();
    await open('/');
    await act(async () => navigation.navigate('SignIn'));
    await method.enter();
    await method.leave();
    expect(routeNames()).not.toContain('SignIn');
    // Longer than a closed page's state is kept.
    await pause(1_000);
    await method.comeBack();
    return checking;
  };

  test.each([emailedCode, pastedToken])(
    'sends no second one while it runs and signs in, with $method',
    async (method) => {
      //* Given
      const checking = await leaveAndReturn(method);

      //* When
      await press(method.running);

      //* Then
      expect(method.sent()).toHaveLength(1);
      await checking.give(json(200, method.accepted));
      expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
      expect(routeNames()).toEqual(['Home']);
    },
  );

  test.each([emailedCode, pastedToken])(
    'takes another try once it is refused, with $method',
    async (method) => {
      //* Given
      const checking = await leaveAndReturn(method);
      await screen.findByRole('button', { name: method.running });

      //* When
      await checking.give(method.refused());
      await method.tryAgain();
      stub.answers.set(method.request, () => json(200, method.accepted));
      await type(method.field, method.another);
      await method.submit();

      //* Then
      expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
      expect(method.tries()).toBe(2);
    },
  );

  test('holds back a code while the token check runs', async () => {
    //* Given
    const checking = await leaveAndReturn(pastedToken);
    await choose('Emailed code');

    //* When
    await typeAndGo(await screen.findByLabelText('Email'), testAccount.email);

    //* Then
    expect(sentTo('POST', '/auth/send-code')).toEqual([]);
    await checking.give(json(200, testAccount));
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
  });

  test('sends no second one from the prompt over a screen, which closes once signed in', async () => {
    //* Given
    const checking = held();
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    await open('/');
    await screen.findByText('Sign in again');
    // Only now, so the account read at the start is not held too.
    stub.answers.set('GET /api/me', checking.answer);
    await press('Use a personal access token instead');
    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');
    await goBack();
    await act(async () => navigation.navigate('Account'));
    await pause(1_000);
    await signInAgainOnAccount();
    await press('Use a personal access token instead');

    //* When
    await press('Checking the token…');

    //* Then
    expect(askedUnder('mul_pasted0123')).toHaveLength(1);
    stub.answers.set('GET /api/workspaces', () => json(200, []));
    await checking.give(json(200, testAccount));
    await pause(1_000);
    expect(navigation.getCurrentRoute()?.name).toBe('Account');
    expect([...secureStore.values()]).toContain('mul_pasted0123');
  });
});

/** A read the server answers as signed out once told to, counting how often it was sent. */
const RefusedRead = () => {
  const [reads, setReads] = useState(1);
  const [refused, setRefused] = useState(false);
  return (
    <>
      <Text>{`Reads: ${reads}`}</Text>
      <Button kind="secondary" label="Refuse the read" onPress={() => setRefused(true)} />
      <RequestView
        result={
          refused
            ? AsyncResult.fail(new ClientFailure({ failure: signedOut }))
            : AsyncResult.initial(true)
        }
        gate={{ refreshUnlessWaiting: () => setReads(reads + 1), heldUntil: Option.none() }}
        onSignInAgain={() => {}}
      >
        {() => null}
      </RequestView>
    </>
  );
};

describe('a refused credential', () => {
  test('offers sign-in once and returns to the same screen, which loads again', async () => {
    await signedIn();
    let accepted = false;
    stub.answers.set('GET /api/workspaces', () =>
      accepted
        ? json(200, [{ id: 'w1', name: 'Acme', slug: 'acme' }])
        : json(401, { error: 'invalid token' }),
    );
    stub.answers.set('GET /api/me', ({ headers }) => {
      if (headers.authorization === 'Bearer mul_again00000') accepted = true;
      return json(200, testAccount);
    });
    await open('/');

    expect(await screen.findByText('Sign in again')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SignInAgain');
    await press('Use a personal access token instead');
    await type('Personal access token', 'mul_again00000');
    await press('Sign in');

    expect(await screen.findByText('Acme')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Home');
  });

  test('has a read that showed the person signed out sent again once they sign in', async () => {
    //* Given
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await renderApp({
      initialUrl: '/fixtures/refused-read',
      client: services,
      wrapper: withSecrets,
      routes: { 'fixtures/refused-read': RefusedRead },
    });
    await screen.findByRole('heading', { name: 'Sign in again' });
    const reads = () => screen.getByText(/^Reads: /, { includeHiddenElements: true });
    await userEvent.press(
      screen.getByRole('button', { name: 'Refuse the read', includeHiddenElements: true }),
    );
    expect(reads()).toHaveTextContent('Reads: 1');

    //* When
    await press('Use a personal access token instead');
    await type('Personal access token', 'mul_again00000');
    await press('Sign in');
    await pause(1_000);

    //* Then
    expect(reads()).toHaveTextContent('Reads: 2');
  });

  /** A start whose sign-in is refused while the phone still reads the link it opens at; gives the link's answer. */
  const refusedBeforeNavigation = async () => {
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    const link = Promise.withResolvers<string>();
    await open(link.promise);
    await pause(1_000);
    expect(sentTo('GET', '/api/workspaces')).toHaveLength(1);
    expect(navigation.isReady()).toBe(false);
    return () => act(async () => link.resolve('/'));
  };
  const screens = () => navigation.getRootState()?.routes.map((route) => route.name);

  test('before any screen is up offers sign-in over the first one', async () => {
    //* Given
    const showFirstScreen = await refusedBeforeNavigation();

    //* When
    await showFirstScreen();

    //* Then
    expect(await screen.findByRole('heading', { name: 'Sign in again' })).toBeOnTheScreen();
    expect(screens()).toEqual(['Home', 'SignInAgain']);
  });

  test('before any screen is up is not offered again once dismissed', async () => {
    //* Given
    const showFirstScreen = await refusedBeforeNavigation();
    await showFirstScreen();
    expect(await screen.findByRole('heading', { name: 'Sign in again' })).toBeOnTheScreen();

    //* When
    await act(async () => navigation.goBack());
    await pause(1_000);

    //* Then
    expect(screens()).toEqual(['Home']);
  });
});

describe('the email step of the "Sign in again" prompt', () => {
  test('goes back to the code when the same email is sent again within the wait', async () => {
    //* Given
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    await open('/');
    await askForCode();
    await press('Change the email');
    await pause(20_000);
    stub.answers.set('POST /auth/send-code', () => json(429, { error: 'too many requests' }));

    //* When
    await press('Email me a code');

    //* Then
    expect(await screen.findByText('A code was sent moments ago.')).toBeOnTheScreen();
    expect(screen.getByText(`Enter the code we sent to ${testAccount.email}.`)).toBeOnTheScreen();
    expect(screen.getByLabelText('Code from the email')).toBeEnabled();
    expect(waitingAction()).toBeDisabled();
    expect(
      screen.getByText(/^Send a new code in 0:(3\d|40)$/, { includeHiddenElements: true }),
    ).toBeOnTheScreen();
  });
});

/** Whether the session still asks for the prompt, which no screen of the app tells. */
const Asked = () => (
  <Text>{`Asked: ${AsyncResult.getOrElse(useAtomValue(promptOpen), () => 'unread')}`}</Text>
);

describe('a dismissed sign-in prompt', () => {
  test('leaves "Sign in again" on the account, which opens the prompt again', async () => {
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    await open('/');
    expect(await screen.findByText('Sign in again')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SignInAgain');

    await act(async () => navigation.goBack());
    await act(async () => navigation.navigate('Account'));
    expect(await screen.findByText('Signed out')).toBeOnTheScreen();
    await signInAgainOnAccount();

    expect(navigation.getCurrentRoute()?.name).toBe('SignInAgain');
  });

  test('is closed for the session too when left by Back', async () => {
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    await renderApp({
      initialUrl: '/fixtures/asked',
      client: services,
      wrapper: withSecrets,
      routes: { 'fixtures/asked': Asked },
    });
    await screen.findByText('Sign in again');
    expect(screen.getByText('Asked: true', { includeHiddenElements: true })).toBeOnTheScreen();

    await goBack();

    expect(await screen.findByText('Asked: false')).toBeOnTheScreen();
  });
});

describe('signing out', () => {
  const removes =
    'This removes your account, the server and what was loaded from this phone. Nothing changes on the server.';
  const mayWork = 'Signed out on this phone, but a pasted token may still work.';

  test('of a code session promises no withdrawal', async () => {
    await signedIn({ kind: 'session' });
    await open('/account');

    await press('Sign out');
    expect(await screen.findByText(removes)).toBeOnTheScreen();
    await confirmSignOut();

    expect(await screen.findByText('You are signed out.')).toBeOnTheScreen();
    expect(screen.queryByText(mayWork)).not.toBeOnTheScreen();
  });

  test('keeps the warning over a restart until it is dismissed', async () => {
    await signedIn({ kind: 'token' });
    await open('/account');
    await signOut();
    await pause(30_000);
    expect(await screen.findByText(mayWork)).toBeOnTheScreen();
    // The warning says it, so no toast does too.
    expect(screen.queryByText('You are signed out.')).not.toBeOnTheScreen();

    await restart();
    expect(await screen.findByText(mayWork)).toBeOnTheScreen();
    expect(screen.queryByText('You are signed out.')).not.toBeOnTheScreen();
    await press('Dismiss');
    await waitFor(() => expect(screen.queryByText(mayWork)).not.toBeOnTheScreen());

    await restart();
    expect(await screen.findByText('Multica Cloud')).toBeOnTheScreen();
    expect(screen.queryByText(mayWork)).not.toBeOnTheScreen();
  });

  test.each([
    ['cannot be decoded', () => AsyncStorage.setItem('environment/e0/sign-in', '{"version":99}')],
    ['has lost its secret', async () => void secureStore.delete('secret.e0.s0')],
  ])('names the server and a possible token when the saved sign-in %s', async (_, damage) => {
    //* Given
    await signedIn({ kind: 'token' });
    await damage();
    await open('/account');

    //* When
    await signOut();

    //* Then
    expect(await screen.findByText(mayWork)).toBeOnTheScreen();
    expect(screen.getByText(/If you signed in with a pasted access token/)).toHaveTextContent(
      new RegExp(testServerUrl),
    );
    expect(screen.queryByText('You are signed out.')).not.toBeOnTheScreen();
    await restart();
    expect(await screen.findByText(mayWork)).toBeOnTheScreen();
  });

  test('fills in nothing typed for the old server at the next', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    stub.answers.set('GET /api/tokens', () => json(401, {}));
    await AsyncStorage.setItem('setup/address', record('typed.example.test'));
    await open('/sign-in');
    await type('Email', 'typed@example.test');
    await choose('Access token');
    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();

    await signOut();
    await press(/^Self-hosted/);

    expect(await screen.findByLabelText('Server address')).toHaveDisplayValue('');
    await goBack();
    await press(/^Multica Cloud/);
    expect(await screen.findByLabelText('Email')).toHaveDisplayValue('');
    await choose('Access token');
    expect(await screen.findByLabelText('Personal access token')).toHaveDisplayValue('');
  });

  test('confirms, works offline and says how to withdraw a token it could not', async () => {
    await signedIn({ kind: 'token' });
    await open('/account');
    expect(await screen.findByText(testAccount.name)).toBeOnTheScreen();

    await press('Sign out');
    expect(
      await screen.findByText(
        `${removes} The app also asks the server to withdraw your access token.`,
      ),
    ).toBeOnTheScreen();
    await confirmSignOut();
    await pause(30_000);

    expect(
      await screen.findByText('Signed out on this phone, but a pasted token may still work.'),
    ).toBeOnTheScreen();
    expect(
      screen.getByText(
        /^https?:.* did not confirm that a token was withdrawn\. If you signed in with a pasted access token, withdraw it/,
      ),
    ).toHaveTextContent(new RegExp(testServerUrl));
    expect(routeNames()).toEqual(['Home']);
    expect(secureStore.size).toBeLessThanOrEqual(1);
    expect(await AsyncStorage.getItem('environment/e0/account')).toBeNull();
  });

  test('from the account over the workspace leaves only Welcome, which says it is done', async () => {
    await signedIn({ kind: 'session' });
    await open('/workspace');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    await act(async () => navigation.navigate('Account'));
    expect(await screen.findByText(testAccount.name)).toBeOnTheScreen();

    await signOut();

    expect(await screen.findByText('You are signed out.')).toBeOnTheScreen();
    expect(routeNames()).toEqual(['Home']);
  });

  test('that is still running is not told as unfinished', async () => {
    await signedIn({ kind: 'token' });
    stub.answers.set('GET /api/tokens', () => Effect.never);
    await open('/workspace');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    await act(async () => navigation.navigate('Account'));
    await signOut();

    expect(await screen.findByText('Multica Cloud')).toBeOnTheScreen();
    expect(screen.queryByText('Signing out is not finished.')).not.toBeOnTheScreen();
    expect(screen.queryByText(/signed out/i)).not.toBeOnTheScreen();
    await pause(30_000);
    expect(
      await screen.findByText('Signed out on this phone, but a pasted token may still work.'),
    ).toBeOnTheScreen();
  });

  test.each([
    ['Cancel', () => press('Cancel')],
    ['Back', closePromptWithBack],
    ['a tap on the dimmed screen', () => userEvent.press(screen.getByTestId('scrim'))],
  ])('changes nothing when the person closes the prompt with %s', async (_, close) => {
    await signedIn();
    await open('/account');
    // The list of the start is saved in real time, and is no change of the prompt's.
    await waitFor(async () => expect(await stored()).toContain('account-1/workspaces'));
    const before = await stored();
    await press('Sign out');
    expect(await screen.findByRole('heading', { name: 'Sign out?' })).toBeOnTheScreen();

    await close();

    expect(screen.queryByRole('heading', { name: 'Sign out?' })).not.toBeOnTheScreen();
    expect(screen.getByText(testAccount.name)).toBeOnTheScreen();
    expect(await stored()).toBe(before);
    expect(secureStore.has('secret.e0.s0')).toBe(true);
    expect(stub.sent.some(({ path }) => path === '/api/tokens')).toBe(false);
  });

  test('that the phone cannot record leaves the account signed in, and works on a second try', async () => {
    await signedIn({ kind: 'token' });
    const allowWrites = refuseWrites('environment/e0/sign-out');
    await open('/account');

    await signOut();

    expect(
      await screen.findByText('This phone could not start signing out. Nothing changed.'),
    ).toBeOnTheScreen();
    expect(screen.getByText(testAccount.name)).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Account');

    allowWrites();
    await signOut();
    await pause(30_000);
    expect(await screen.findByText('Multica Cloud')).toBeOnTheScreen();
    expect([...secureStore.values()]).not.toContain('mul_test');
  });

  test('that the phone cannot record says so where the account has no workspace', async () => {
    await signedIn({ kind: 'token' });
    refuseWrites('environment/e0/sign-out');
    await open('/workspace');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();

    await signOut();

    expect(
      await screen.findByText('This phone could not start signing out. Nothing changed.'),
    ).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Home');
  });

  test('that the locked phone cannot end says so, and ends on the next start with its warning', async () => {
    await signedIn({ kind: 'token' });
    await open('/account');
    expect(await screen.findByText(testAccount.name)).toBeOnTheScreen();
    protectedStore.locked = true;

    await signOut();

    expect(await screen.findByText('Signing out is not finished.')).toBeOnTheScreen();
    expect(screen.queryByText(/signed out/i)).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Multica Cloud/ })).toBeDisabled();
    expect([...secureStore.values()]).toContain('mul_test');

    await cleanup();
    protectedStore.locked = false;
    await open('/');
    await pause(30_000);
    expect(
      await screen.findByText('Signed out on this phone, but a pasted token may still work.'),
    ).toBeOnTheScreen();
    expect(routeNames()).toEqual(['Home']);
    expect([...secureStore.values()]).not.toContain('mul_test');
  });

  test('ends, and the person can sign in again, on a phone whose list of secret IDs is unreadable', async () => {
    await signedIn({ kind: 'session' });
    secureStore.set('secret-ids', 'not a list');
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/account');
    expect(await screen.findByText(testAccount.name)).toBeOnTheScreen();

    await signOut();

    expect(await screen.findByText('You are signed out.')).toBeOnTheScreen();
    expect([...secureStore]).toEqual([['secret-ids', '[]']]);
    await restart();
    await remembered();
    await open('/sign-in');
    await choose('Access token');
    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
  });

  test('that the phone cannot finish on an unreadable list removes the secret by trying again', async () => {
    await signedIn({ kind: 'session' });
    secureStore.set('secret-ids', 'not a list');
    await open('/account');
    expect(await screen.findByText(testAccount.name)).toBeOnTheScreen();
    vi.spyOn(secureStore, 'delete').mockImplementationOnce(() => {
      throw new Error('the phone refused the removal');
    });
    await signOut();
    expect(await screen.findByText('Signing out is not finished.')).toBeOnTheScreen();
    expect([...secureStore.values()]).toContain('mul_test');

    await press('Try again');

    expect(await screen.findByText('You are signed out.')).toBeOnTheScreen();
    expect([...secureStore]).toEqual([['secret-ids', '[]']]);
  });

  test('that the locked phone cannot end is finished by trying again', async () => {
    await signedIn({ kind: 'session' });
    await open('/account');
    expect(await screen.findByText(testAccount.name)).toBeOnTheScreen();
    protectedStore.locked = true;
    await signOut();
    expect(await screen.findByText('Signing out is not finished.')).toBeOnTheScreen();

    protectedStore.locked = false;
    await press('Try again');

    expect(await screen.findByText('You are signed out.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Multica Cloud/ })).toBeEnabled();
    expect([...secureStore.values()]).not.toContain('mul_test');
  });
});

/** The app closed by the phone and opened again from its icon. */
const restart = async () => {
  await cleanup();
  stub.sent = [];
  await open('/');
};

describe('a sign-in left before it is finished', () => {
  const server = (key: string, url = testServerUrl) => ({ key, url });
  const asked = () => ({ email: testAccount.email, requestedAt: Date.now() - 20_000 });
  const selfHosted = ['Setup', 'SelfHosted'];

  test.each([
    {
      left: 'the email page of a self-hosted server',
      environments: { active: server('e0'), pending: null },
      draft: { key: 'e0', value: () => ({ email: testAccount.email }) },
      pages: [...selfHosted, 'SignIn'],
    },
    {
      left: 'the code page of a self-hosted server',
      environments: { active: server('e0'), pending: null },
      draft: { key: 'e0', value: asked },
      pages: [...selfHosted, 'SignIn', 'SignInCode'],
    },
    {
      left: 'the code page of Multica Cloud',
      environments: { active: server('e0', otherServer), pending: null },
      draft: { key: 'e0', value: asked },
      pages: ['Setup', 'SignIn', 'SignInCode'],
    },
    {
      left: 'the code page of a server chosen after another',
      environments: { active: server('e0', otherServer), pending: server('e1') },
      draft: { key: 'e1', value: asked },
      pages: [...selfHosted, 'SignInToReplacement', 'SignInToReplacementCode'],
    },
  ])('reopens $left, sends nothing, and Back goes one page', async (kept) => {
    //* Given
    await AsyncStorage.setItem('environments', record({ ...kept.environments, retiring: [] }));
    await AsyncStorage.setItem(
      `environment/${kept.draft.key}/sign-in/draft`,
      record(kept.draft.value()),
    );

    //* When
    await open('/');
    const onCode = kept.pages.at(-1)?.endsWith('Code');
    await screen.findByLabelText(onCode ? 'Code from the email' : 'Email');

    //* Then
    expect(routeNames()).toEqual(kept.pages);
    if (onCode) {
      expect(screen.getByText(`Sent to ${testAccount.email}`)).toBeOnTheScreen();
      expect(waitingAction()).toBeDisabled();
      await goBack();
    }
    expect(screen.getByLabelText('Email')).toHaveDisplayValue(testAccount.email);
    await goBack();
    expect(routeNames()).toEqual(kept.pages.filter((page) => !page.startsWith('SignIn')));
    await pause(1_000);
    expect(stub.sent).toEqual([]);
  });

  test('comes back to the code page with the wait still counting and no digit kept', async () => {
    //* Given
    await remembered();
    await open('/');
    await askForCode();
    await type('Code from the email', '41830');
    await pause(20_000);

    //* When
    await restart();

    //* Then
    expect(await screen.findByLabelText('Code from the email')).toHaveDisplayValue('');
    await pause(39_000);
    expect(screen.queryByRole('button', { name: 'Send a new code' })).not.toBeOnTheScreen();
    await pause(2_000);
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeOnTheScreen();
    expect(stub.sent).toEqual([]);
  });

  test('comes back to the email page after going back to it from the code', async () => {
    //* Given
    await remembered();
    await open('/');
    await askForCode();
    await goBack();

    //* When
    await restart();

    //* Then
    expect(await screen.findByLabelText('Email')).toHaveDisplayValue(testAccount.email);
    expect(navigation.getCurrentRoute()?.name).toBe('SignIn');
    expect(stub.sent).toEqual([]);
  });

  test('comes back to the code page opened again after going back from it', async () => {
    //* Given
    await remembered();
    await open('/');
    await askForCode();
    await goBack();
    stub.answers.set('POST /auth/send-code', () => json(429, { error: 'too many requests' }));
    await press('Email me a code');
    await screen.findByText('A code was sent moments ago.');

    //* When
    await restart();

    //* Then
    expect(await screen.findByText(`Sent to ${testAccount.email}`)).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SignInCode');
    expect(stub.sent).toEqual([]);
  });

  test('comes back to the code page opened because a code was sent moments ago', async () => {
    //* Given
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(429, { error: 'too many requests' }));
    await open('/');
    await type('Email', testAccount.email);
    await press('Email me a code');
    expect(await screen.findByText('A code was sent moments ago.')).toBeOnTheScreen();

    //* When
    await restart();

    //* Then
    expect(await screen.findByText(`Sent to ${testAccount.email}`)).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SignInCode');
    expect(stub.sent).toEqual([]);
  });

  test('comes back to Cloud, chosen again after an address was typed and given up', async () => {
    //* Given
    await open('/');
    await press('Multica Cloud, multica.ai');
    await goBack();
    await press('Self-hosted, A server you or your team run');
    await type('Server address', 'multica.example.com');
    await goBack();
    await press('Multica Cloud, multica.ai');
    await screen.findByText('Sign in to Multica Cloud');

    //* When
    await restart();

    //* Then
    expect(await screen.findByText('Sign in to Multica Cloud')).toBeOnTheScreen();
    expect(routeNames()).toEqual(['Setup', 'SignIn']);
  });

  test('comes back to the code page after signing out of a server and asking it for a code', async () => {
    //* Given
    await remembered();
    await AsyncStorage.setItem('first-connection', record(true));
    await open('/');
    await askForCode();

    //* When
    await restart();

    //* Then
    expect(await screen.findByLabelText('Code from the email')).toBeOnTheScreen();
    expect(routeNames()).toEqual(['SignIn', 'SignInCode']);
  });
});

describe.each([
  {
    where: 'the code page',
    openEmail: async () => {
      await remembered();
      await open('/sign-in');
    },
  },
  {
    where: 'the "Sign in again" prompt',
    openEmail: async () => {
      await signedIn();
      stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
      await open('/');
      expect(await screen.findByText('Sign in again')).toBeOnTheScreen();
    },
  },
])('"Send a new code" on $where', ({ openEmail }) => {
  const sent = () => sentTo('POST', '/auth/send-code');
  const refuse = (headers: Record<string, string> = {}) =>
    new Response('{}', { status: 429, headers });

  const askForCode = async () => {
    await openEmail();
    await type('Email', testAccount.email);
    await press('Email me a code');
    await screen.findByLabelText('Code from the email');
  };

  /** The seconds left, as the label shows them. */
  const shownLeft = () => {
    const [, minutes, seconds] =
      /^Send a new code in (\d+):(\d\d)$/.exec(
        String(
          screen.getByText(/^Send a new code in /, { includeHiddenElements: true }).props.children,
        ),
      ) ?? [];
    return Number(minutes) * 60 + Number(seconds);
  };

  beforeEach(() => {
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
  });

  test('counts down each second, ignores a tap, and turns on by itself', async () => {
    //* Given
    await askForCode();
    const start = shownLeft();
    expect(start).toBeGreaterThan(50);
    expect(start).toBeLessThanOrEqual(60);

    //* When
    await userEvent.press(waitingAction());
    const afterTap = shownLeft();
    await pause(1_000);
    const next = shownLeft();
    await pause(1_000);

    //* Then
    expect(sent()).toHaveLength(1);
    expect([next, shownLeft()]).toEqual([afterTap - 1, afterTap - 2]);
    expect(screen.queryByText(/\d:\d\d:\d\d|You can ask/)).not.toBeOnTheScreen();
    await passSeconds(shownLeft());
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
    expect(sent()).toHaveLength(1);
  });

  test('keeps its spoken name while the seconds shown change, so TalkBack does not count aloud', async () => {
    //* Given
    await askForCode();
    const spoken = new Set<unknown>();

    //* When
    for (let passed = 0; passed < 10; passed += 1) {
      spoken.add(waitingAction().props.accessibilityLabel);
      await pause(1_000);
    }

    //* Then
    expect(spoken.size).toBeLessThanOrEqual(2);
    // Its text, which changes each second, is no part of what is read.
    expect(screen.queryByText(/^Send a new code in /)).not.toBeOnTheScreen();
  });

  test('starts the count again when a new code is sent', async () => {
    //* Given
    await askForCode();
    await pause(Duration.toMillis(resendWait));

    //* When
    await press('Send a new code');

    //* Then
    expect(sent()).toHaveLength(2);
    expect(waitingAction()).toBeDisabled();
    expect(shownLeft()).toBeGreaterThan(50);
  });

  test.each([
    { away: 20, ended: false },
    { away: 90, ended: true },
  ])('is right at once after $away seconds in the background', async ({ away, ended }) => {
    //* Given
    const listen = vi.spyOn(AppState, 'addEventListener');
    await askForCode();
    const before = shownLeft();

    //* When
    // The clock moves and no timer fires, as in the background.
    vi.setSystemTime(Date.now() + away * 1_000);
    await act(() => {
      for (const [event, listener] of listen.mock.calls) if (event === 'change') listener('active');
    });

    //* Then
    if (ended) expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
    else expect(shownLeft()).toBe(before - away);
  });

  test('counts down the time the server gives with a refusal', async () => {
    //* Given
    await askForCode();
    await pause(Duration.toMillis(resendWait));
    stub.answers.set('POST /auth/send-code', () => refuse({ 'retry-after': '300' }));

    //* When
    await press('Send a new code');

    //* Then
    expect(await screen.findByText('A code was sent moments ago.')).toBeOnTheScreen();
    expect(screen.getByText('Enter that code.')).toBeOnTheScreen();
    expect(shownLeft()).toBeGreaterThan(290);
    await passSeconds(shownLeft() - 1);
    expect(waitingAction()).toBeDisabled();
    await passSeconds(1);
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
  });

  test('says that a new code is being sent, then counts again', async () => {
    //* Given
    await askForCode();
    await pause(Duration.toMillis(resendWait));
    const asking = held();
    stub.answers.set('POST /auth/send-code', asking.answer);

    //* When
    await press('Send a new code');
    await pause(1_000);

    //* Then
    expect(screen.getByText('Sending the code…')).toBeOnTheScreen();
    await asking.give(json(200, { message: 'sent' }));
    expect(waitingAction()).toBeDisabled();
  });

  test('stays usable after a refusal that gives no time', async () => {
    //* Given
    await askForCode();
    await pause(Duration.toMillis(resendWait));
    stub.answers.set('POST /auth/send-code', () => refuse());

    //* When
    await press('Send a new code');

    //* Then
    expect(await screen.findByText('Enter that code.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
  });
});

describe('the code page', () => {
  /** Asks again for a code, with the reply held, and opens the code page from a link meanwhile. */
  const openBeforeReply = async () => {
    const asking = held();
    await openCodeEntry();
    await goBack();
    stub.answers.set('POST /auth/send-code', asking.answer);
    await press('Email me a code');
    await act(async () => openUrl('/sign-in/code'));
    await screen.findByLabelText('Code from the email');
    return asking;
  };

  test('left and opened again shows the time left now', async () => {
    //* Given
    await openCodeEntry();
    await goBack();
    await pause(20_000);

    //* When
    stub.answers.set('POST /auth/send-code', () => json(429, { error: 'too many requests' }));
    await press('Email me a code');

    //* Then
    expect(
      await screen.findByText(/^Send a new code in 0:(3\d|40)$/, { includeHiddenElements: true }),
    ).toBeOnTheScreen();
  });

  test('counts a wait the server gives after the page was opened', async () => {
    //* Given
    const asking = await openBeforeReply();
    await pause(3_000);

    //* When
    await asking.give(new Response('{}', { status: 429, headers: { 'retry-after': '300' } }));

    //* Then
    expect(
      await screen.findByText('Send a new code in 5:00', { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    expect(waitingAction()).toBeDisabled();
  });

  test.each(['Change', 'Back'])(
    'returns to the email with %s, and goes on with the same wait',
    async (way) => {
      //* Given
      await remembered();
      await open('/');
      await askForCode();

      //* When
      if (way === 'Change') await press('Change');
      else await goBack();

      //* Then
      expect(navigation.getCurrentRoute()?.name).toBe('SignIn');
      expect(screen.getByLabelText('Email')).toHaveDisplayValue(testAccount.email);
      await pause(20_000);
      stub.answers.set('POST /auth/send-code', () => json(429, { error: 'too many requests' }));
      await press('Email me a code');
      expect(await screen.findByText('A code was sent moments ago.')).toBeOnTheScreen();
      expect(screen.getByText(`Sent to ${testAccount.email}`)).toBeOnTheScreen();
      await pause(39_000);
      expect(waitingAction()).toBeDisabled();
      await pause(2_000);
      expect(screen.getByRole('button', { name: 'Send a new code' })).toBeOnTheScreen();
    },
  );

  test.each([
    {
      reply: 'the code is sent',
      answer: () => json(200, { message: 'sent' }),
      told: /^Send a new code in/,
      way: 'Back',
    },
    {
      reply: 'one was sent moments ago',
      answer: () => json(429, { error: 'too many requests' }),
      told: 'A code was sent moments ago.',
      way: 'Change',
    },
  ])('stays left with $way when it was opened before the reply that $reply', async (late) => {
    //* Given
    const asking = await openBeforeReply();
    await asking.give(late.answer());
    expect(await screen.findByText(late.told, { includeHiddenElements: true })).toBeOnTheScreen();

    //* When
    if (late.way === 'Change') await press('Change');
    else await goBack();
    await pause(500);

    //* Then
    expect(routeNames()).toEqual(['SignIn']);
    expect(screen.getByLabelText('Email')).toHaveDisplayValue(testAccount.email);
  });

  test('takes digits at once when opened before the code is sent, and keeps them', async () => {
    //* Given
    const asking = await openBeforeReply();

    //* When
    const field = await screen.findByLabelText('Code from the email');

    //* Then
    // A disabled field takes no focus, so the number pad would stay closed.
    expect(field).toHaveProp('autoFocus', true);
    expect(field).toBeEnabled();
    await type('Code from the email', '418302');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(0);
    await asking.give(json(200, { message: 'sent' }));
    expect(await screen.findByText('The server cannot be reached')).toBeOnTheScreen();
    expect(field).toHaveDisplayValue('418302');
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);
  });

  test.each([
    { ending: 'is sent', reply: () => json(200, { message: 'sent' }) },
    { ending: 'could not be sent', reply: () => json(500, { error: 'smtp failed' }) },
  ])('checks digits completed while a new code is asked for once it $ending', async ({ reply }) => {
    //* Given
    const asking = held();
    const checking = held();
    stub.answers.set('POST /auth/verify-code', checking.answer);
    const field = await openCodeEntry();
    await waitForResend();
    stub.answers.set('POST /auth/send-code', asking.answer);
    await press('Send a new code');
    await userEvent.type(field, '418302');
    expect(sentTo('POST', '/auth/verify-code')).toEqual([]);

    //* When
    await asking.give(reply());
    await pause(1_000);

    //* Then
    const codes = sentTo('POST', '/auth/verify-code').map(({ body }) => JSON.parse(body).code);
    expect(codes).toEqual(['418302']);
    expect(field).toHaveDisplayValue('418302');
    await checking.give(json(200, session));
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);
  });

  describe('with the same digits put in again while a new code is asked for', () => {
    /** Leaves a code the server had a problem with, and asks for a new one with the reply held. */
    const askAfterProblem = async () => {
      const asking = held();
      stub.answers.set('POST /auth/verify-code', () => json(500, { error: 'broken' }));
      const field = await openCodeEntry();
      await userEvent.type(field, '418302');
      await waitForResend();
      stub.answers.set('POST /auth/send-code', asking.answer);
      await press('Send a new code');
      return { field, asking };
    };

    test.each([
      { ending: 'is refused', status: 400, told: 'This code is wrong or has expired.' },
      { ending: 'meets a server problem', status: 500, told: /^The server had a problem/ },
    ])('keeps them while they are checked and when the check $ending', async (check) => {
      //* Given
      const checking = held();
      const { field, asking } = await askAfterProblem();
      stub.answers.set('POST /auth/verify-code', checking.answer);

      //* When
      await fireEvent.changeText(field, '41830');
      await userEvent.type(field, '2');
      await asking.give(json(200, { message: 'sent' }));
      await pause(1_000);

      //* Then
      expect(field).toHaveDisplayValue('418302');
      await checking.give(json(check.status, { error: 'refused' }));
      expect(await screen.findByText(check.told)).toBeOnTheScreen();
      expect(field).toHaveDisplayValue('418302');
      // The one before the new code was asked for, and this one.
      expect(sentTo('POST', '/auth/verify-code')).toHaveLength(2);
    });

    test('keeps them when they were pasted over themselves, ready to be sent', async () => {
      //* Given
      const { field, asking } = await askAfterProblem();

      //* When
      await userEvent.paste(field, '418302');
      await asking.give(json(200, { message: 'sent' }));

      //* Then
      expect(await screen.findByRole('button', { name: 'Sign in' })).toBeEnabled();
      expect(field).toHaveDisplayValue('418302');
    });
  });

  test('keeps digits typed while a new code is asked for', async () => {
    //* Given
    await openCodeEntry();
    await waitForResend();
    const asking = held();
    stub.answers.set('POST /auth/send-code', asking.answer);
    await press('Send a new code');

    //* When
    await type('Code from the email', '418');
    await asking.give(json(200, { message: 'sent' }));

    //* Then
    expect(await screen.findByRole('button', { name: waitingName })).toBeDisabled();
    expect(screen.getByLabelText('Code from the email')).toHaveDisplayValue('418');
  });

  test('sends one check at the sixth digit, with no tap, and none for a tap while it runs', async () => {
    //* Given
    const checking = held();
    stub.answers.set('POST /auth/verify-code', checking.answer);
    const field = await openCodeEntry();

    //* When
    await userEvent.type(field, '41830');
    const afterFifth = sentTo('POST', '/auth/verify-code').length;
    await userEvent.type(field, '2');
    const afterSixth = sentTo('POST', '/auth/verify-code').length;
    await pause(1_100);
    await press('Checking the code…');

    //* Then
    expect(afterFifth).toBe(0);
    expect(afterSixth).toBe(1);
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);
    expect(field).toBeDisabled();
    await checking.give(json(400, { error: 'invalid code' }));
    expect(await screen.findByText('This code is wrong or has expired.')).toBeOnTheScreen();
  });

  test('keeps the code when the signal is lost, and "Try again" sends the same one', async () => {
    //* Given
    const field = await openCodeEntry();

    //* When
    await userEvent.type(field, '418302');

    //* Then
    expect(await screen.findByText('The server cannot be reached')).toBeOnTheScreen();
    expect(screen.getByText(/^Your code is still here and has not been used\./)).toBeOnTheScreen();
    expect(field).toHaveDisplayValue('418302');
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeOnTheScreen();
    await pause(60_000);
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);
    stub.answers.set('POST /auth/verify-code', () => json(200, session));
    await press('Try again');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    const codes = sentTo('POST', '/auth/verify-code').map(({ body }) => JSON.parse(body).code);
    expect(codes).toEqual(['418302', '418302']);
  });

  test('does not say the code is unused when the server took too long to answer', async () => {
    stub.answers.set('POST /auth/verify-code', () => Effect.never);
    const field = await openCodeEntry();

    await typeAndGo(field, '418302');
    await pause(60_000);

    expect(await screen.findByText('The server took too long to answer.')).toBeOnTheScreen();
    expect(screen.queryByText(/has not been used/)).not.toBeOnTheScreen();
  });

  test('waits as long as the server says', async () => {
    //* Given
    await openCodeEntry();
    await waitForResend();
    stub.answers.set(
      'POST /auth/send-code',
      () => new Response('{}', { status: 429, headers: { 'retry-after': '300' } }),
    );

    //* When
    await press('Send a new code');

    //* Then
    expect(await screen.findByText('A code was sent moments ago.')).toBeOnTheScreen();
    await passSeconds(298);
    expect(screen.queryByRole('button', { name: 'Send a new code' })).not.toBeOnTheScreen();
    await passSeconds(3);
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeOnTheScreen();
  });

  test('opened from a link with no email to enter a code for gives way to the email page', async () => {
    await remembered();

    await open('/sign-in/code');

    expect(await screen.findByLabelText('Email')).toBeOnTheScreen();
    expect(routeNames()).toEqual(['SignIn']);
  });

  test('left while its code is checked still opens the workspace, from the email', async () => {
    //* Given
    const checking = held();
    stub.answers.set('POST /auth/verify-code', checking.answer);
    await typeAndGo(await openCodeEntry(), '418302');
    await goBack();
    await press('Email me a code');

    //* When
    await checking.give(json(200, session));

    //* Then
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    // The one that was asked for before.
    expect(sentTo('POST', '/auth/send-code')).toHaveLength(1);
    expect(await AsyncStorage.getItem('environment/e0/sign-in/draft')).toBeNull();
  });
});

describe('the email page', () => {
  test('warns that the connection to a server on plain HTTP is not encrypted', async () => {
    //* Given
    await AsyncStorage.setItem(
      'environments',
      record({ active: { key: 'e0', url: 'http://192.168.1.10' }, pending: null, retiring: [] }),
    );

    //* When
    await open('/sign-in');

    //* Then
    expect(await screen.findByLabelText('Email')).toBeOnTheScreen();
    expect(screen.getByText('Not encrypted')).toBeOnTheScreen();
    // The server page, the only way here, gave the warning in full.
    expect(screen.queryByText(/could read what you send/)).not.toBeOnTheScreen();
  });

  test('does not mark a server on HTTPS as not encrypted', async () => {
    //* Given
    await AsyncStorage.setItem(
      'environments',
      record({
        active: { key: 'e0', url: 'https://multica.example.com' },
        pending: null,
        retiring: [],
      }),
    );

    //* When
    await open('/sign-in');

    //* Then
    expect(await screen.findByLabelText('Email')).toBeOnTheScreen();
    expect(screen.queryByText('Not encrypted')).not.toBeOnTheScreen();
  });

  test('keeps the email when the phone is offline, and "Try again" asks for the code', async () => {
    //* Given
    await remembered();
    await open('/sign-in');
    await type('Email', testAccount.email);
    const closeKeyboard = vi.spyOn(Keyboard, 'dismiss');

    //* When
    await press('Email me a code');

    //* Then
    expect(await screen.findByText('The server cannot be reached')).toBeOnTheScreen();
    // The card is below the field, where the keyboard could cover it.
    expect(closeKeyboard).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Email')).toHaveDisplayValue(testAccount.email);
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    await press('Try again');
    expect(await screen.findByText(`Sent to ${testAccount.email}`)).toBeOnTheScreen();
  });

  test('asks for one code however often it is tapped', async () => {
    //* Given
    const sending = held();
    stub.answers.set('POST /auth/send-code', sending.answer);
    await remembered();
    await open('/sign-in');
    await type('Email', testAccount.email);

    //* When
    const ask = screen.getByRole('button', { name: 'Email me a code' });
    await act(async () => {
      await Promise.all([fireEvent.press(ask), fireEvent.press(ask)]);
    });
    await sending.give(json(200, { message: 'sent' }));

    //* Then
    expect(await screen.findByLabelText('Code from the email')).toBeOnTheScreen();
    expect(sentTo('POST', '/auth/send-code')).toHaveLength(1);
    expect(routeNames()).toEqual(['SignIn', 'SignInCode']);
  });
});

describe('the title and step line of a sign-in', () => {
  test.each([
    {
      url: testServerUrl,
      title: 'Self-hosted',
      email: 'Step 2 of 3, Email',
      code: 'Step 3 of 3, Code',
      token: 'Step 2 of 2, Token',
    },
    {
      url: otherServer,
      title: 'Multica Cloud',
      email: 'Step 1 of 2, Email',
      code: 'Step 2 of 2, Code',
      token: null,
    },
  ])('on $title', async ({ url, title, email, code, token }) => {
    await AsyncStorage.setItem(
      'environments',
      record({ active: { key: 'e0', url }, pending: null, retiring: [] }),
    );
    await open('/sign-in');
    await type('Email', testAccount.email);

    expect(screen.getByRole('heading', { name: title })).toBeOnTheScreen();
    expect(screen.getByLabelText(email)).toHaveTextContent(
      `${token === null ? '' : 'Server'}EmailCode`,
    );

    await choose('Access token');
    if (token === null) expect(screen.queryByLabelText(/^Step \d/)).not.toBeOnTheScreen();
    else expect(screen.getByLabelText(token)).toHaveTextContent('ServerToken');

    await choose('Emailed code');
    expect(screen.getByLabelText('Email')).toHaveDisplayValue(testAccount.email);
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    await press('Email me a code');
    expect(await screen.findByLabelText(code)).toBeOnTheScreen();
    expect(screen.getByRole('heading', { name: title })).toBeOnTheScreen();
    // The step is read out, and no count is drawn.
    expect(screen.queryByText(/\d of \d/)).not.toBeOnTheScreen();
  });
});

describe('the "Signed in" notice', () => {
  const notice = `Signed in as ${testAccount.email}`;

  test.each([
    {
      method: 'an emailed code',
      signIn: async () => {
        stub.answers.set('POST /auth/verify-code', () => json(200, session));
        // Typed another way than the server spells the account.
        await askForCode(testAccount.email.toUpperCase());
        await type('Code from the email', '123456');
      },
    },
    {
      method: 'a token',
      signIn: async () => {
        stub.answers.set('GET /api/me', () => json(200, testAccount));
        await choose('Access token');
        await type('Personal access token', 'mul_pasted0123');
        await press('Sign in');
      },
    },
  ])('names the account over the workspace after $method, once', async ({ signIn }) => {
    await remembered();
    await open('/');
    await signIn();

    expect(await screen.findByText(notice)).toBeOnTheScreen();
    expect(routeNames()).toEqual(['Home']);
    for (let passed = 0; passed < 5_000; passed += 50) await pause(50);
    expect(screen.queryByText(notice)).not.toBeOnTheScreen();

    await restart();
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(screen.queryByText(notice)).not.toBeOnTheScreen();
  });

  test('is not shown when the prompt over a screen closes', async () => {
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/');
    await press('Use a personal access token instead');
    await type('Personal access token', 'mul_again00000');
    stub.answers.set('GET /api/workspaces', () => json(200, []));
    await press('Sign in');

    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Home');
    expect(screen.queryByText(notice)).not.toBeOnTheScreen();
  });
});

describe('a sign-in the phone cannot save', () => {
  test('names the phone and is saved again without using the code twice', async () => {
    await remembered();
    stub.answers.set('POST /auth/verify-code', () => json(200, session));
    await open('/sign-in');
    await askForCode();
    protectedStore.locked = true;

    await type('Code from the email', '123456');

    expect(await screen.findByText('This phone could not save your sign-in.')).toBeOnTheScreen();
    expect(screen.queryByText("The server's reply could not be read.")).not.toBeOnTheScreen();
    protectedStore.locked = false;
    await press('Try again');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(sentTo('POST', '/auth/verify-code')).toHaveLength(1);
  });

  test('gives the form back when the person starts over', async () => {
    //* Given
    const notSaved = 'This phone could not save your sign-in.';
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/sign-in');
    await choose('Access token');
    await type('Personal access token', 'mul_pasted0123');
    protectedStore.locked = true;
    await press('Sign in');
    expect(await screen.findByText(notSaved)).toBeOnTheScreen();

    //* When
    await press('Start sign-in over');

    //* Then
    expect(await screen.findByLabelText('Personal access token')).toBeOnTheScreen();
    expect(screen.queryByText(notSaved)).not.toBeOnTheScreen();
  });
});

describe('the room around the sign-in content', () => {
  type View = ReturnType<typeof screen.getByText>;
  const heading = (url = testServerUrl) => screen.getByText(`Sign in to ${url}`);

  /** The room kept free on each side of a view, the heading when none is given, over everything it sits in. */
  const room = (from: View | null = heading()) => {
    const kept = { top: 0, bottom: 0, left: 0, right: 0 };
    let view = from;
    while (view !== null) {
      const style = StyleSheet.flatten(view.props.style) ?? {};
      kept.top += Number(style.paddingTop ?? 0);
      kept.bottom += Number(style.paddingBottom ?? 0);
      kept.left += Number(style.paddingLeft ?? 0);
      kept.right += Number(style.paddingRight ?? 0);
      view = view.parent;
    }
    return kept;
  };

  test('clears the system bar, and the keyboard while it is open', async () => {
    //* Given
    phoneInsets({ bottom: 48 });
    await remembered();
    await open('/sign-in');
    await screen.findByLabelText('Email');
    const atRest = room();

    //* When
    await act(() =>
      DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 300 } }),
    );
    const overKeyboard = room();
    await act(() => DeviceEventEmitter.emit('keyboardDidHide'));

    //* Then
    expect(atRest).toEqual({ top: 16, bottom: 48 + 16, left: 16, right: 16 });
    expect(overKeyboard.bottom).toBe(300 + 48 + 16);
    expect(room()).toEqual(atRest);
  });

  test('clears the camera and the system bar at the sides in landscape', async () => {
    //* Given
    phoneInsets({ left: 52, right: 48 });
    await remembered();

    //* When
    await open('/sign-in');
    await screen.findByLabelText('Email');

    //* Then
    expect(room()).toEqual({ top: 16, bottom: 16, left: 52 + 16, right: 48 + 16 });
  });

  // The renderer has no keyboard and no editor of Android's, so the next cases read what the phone acts on.

  test('ends above the open keyboard, so Android brings the field being typed in into view', async () => {
    //* Given
    phoneInsets({ bottom: 48 });
    await remembered();
    await open('/sign-in');
    await screen.findByLabelText('Email');

    //* When
    await act(() =>
      DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 300 } }),
    );

    //* Then
    expect(room(scrollerOf(heading()).parent).bottom).toBe(300 + 48);
  });

  test('keeps "Sign in" above a keyboard that was open before the code page', async () => {
    //* Given
    phoneInsets({ bottom: 48 });
    await remembered();
    await open('/sign-in');
    await screen.findByLabelText('Email');
    // Android tells of the keyboard when it opens or changes height, and not again when the next page's field takes it.
    await act(() =>
      DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 300 } }),
    );

    //* When
    const field = await askForCode();

    //* Then
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
    expect(room(scrollerOf(field).parent).bottom).toBe(300 + 48);
  });

  test('is the same when the sign-in is to a server that will replace the one chosen before', async () => {
    //* Given
    phoneInsets({ bottom: 48 });
    await remembered();
    await open('/sign-in');
    await chooseAnother();
    const atRest = room(heading('Multica Cloud'));

    //* When
    await act(() =>
      DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 300 } }),
    );

    //* Then
    expect(navigation.getCurrentRoute()?.name).toBe('SignInToReplacement');
    expect(atRest.bottom).toBe(48 + 16);
    expect(room(scrollerOf(heading('Multica Cloud')).parent).bottom).toBe(300 + 48);
    expect(scrollerOf(heading('Multica Cloud')).props.keyboardShouldPersistTaps).toBe('handled');
  });

  test('is the same when signing in again', async () => {
    //* Given
    phoneInsets({ bottom: 48 });
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    await open('/');
    const intro = await screen.findByText(promptIntro);
    const atRest = room(intro);

    //* When
    await act(() =>
      DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 300 } }),
    );

    //* Then
    const around = scrollerOf(screen.getByText(promptIntro));
    expect(navigation.getCurrentRoute()?.name).toBe('SignInAgain');
    expect(atRest.bottom).toBe(48 + 16);
    expect(room(around.parent).bottom).toBe(300 + 48);
    expect(around.props.keyboardShouldPersistTaps).toBe('handled');
  });

  test('takes a tap on "Sign in" while the keyboard is open, not only closing the keyboard', async () => {
    //* Given
    await remembered();

    //* When
    await open('/sign-in');
    await screen.findByLabelText('Email');

    //* Then
    expect(scrollerOf(heading()).props.keyboardShouldPersistTaps).toBe('handled');
  });

  test.each([
    ['email', 'Email', async () => {}],
    [
      'code',
      'Code from the email',
      async () => {
        await askForCode();
      },
    ],
    [
      'token',
      'Personal access token',
      async () => {
        await choose('Access token');
      },
    ],
  ])('stays in sight in landscape while the %s is typed', async (_, label, reach) => {
    //* Given
    await remembered();
    await open('/sign-in');

    //* When
    await reach();

    //* Then
    expect((await screen.findByLabelText(label)).props.disableFullscreenUI).toBe(true);
  });
});
