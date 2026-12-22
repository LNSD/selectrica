import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { resendWait } from '../../src/app/sign-in/form';
import {
  type Answer,
  appClientLayer,
  json,
  testServerUrl,
  transportFailure,
} from '../../src/client/test-transport';
import { ClientServicesContext } from '../../src/runtime/provider';
import { writeTo } from '../../src/trace/trace';
import { navigation, renderApp } from './render-app';
import { secureStore } from './secure-store.setup';
import { signedIn, testAccount } from './signed-in';

// Every request the app sends reaches this stub, by method and path; each test sets its own answers. Only the
// transport is replaced: the session, the stored sign-in and the screens run as they ship (adr-004 decision 27).
const stub = {
  answers: new Map<string, Answer>(),
  sent: [] as Array<{
    method: string;
    path: string;
    headers: Record<string, string>;
    body: string;
  }>,
};

const services = appClientLayer((request) => {
  const path = new URL(request.url).pathname;
  const body =
    request.body._tag === 'Uint8Array' ? new TextDecoder().decode(request.body.body) : '';
  stub.sent.push({ method: request.method, path, headers: request.headers, body });
  const answer = stub.answers.get(`${request.method} ${path}`);
  return answer === undefined ? transportFailure(request) : answer(request);
});

const withStub = ({ children }: { readonly children: ReactNode }) => (
  <ClientServicesContext.Provider value={services}>{children}</ClientServicesContext.Provider>
);

const record = (value: unknown) => JSON.stringify({ version: 1, value });

/** A phone that remembered the test server in setup and has not signed in. */
const remembered = () =>
  AsyncStorage.setItem(
    'environments',
    record({ active: { key: 'e0', url: testServerUrl }, pending: null, retiring: [] }),
  );

const open = (initialUrl: string) => renderApp({ initialUrl, wrapper: withStub });

const pause = (millis: number) => act(() => vi.advanceTimersByTimeAsync(millis));

const sentTo = (method: string, path: string) =>
  stub.sent.filter((request) => request.method === method && request.path === path);

const press = async (name: string) => userEvent.press(await screen.findByRole('button', { name }));

const type = async (label: string, text: string) =>
  userEvent.type(await screen.findByLabelText(label), text);

/** No message the person sees carries a status code (prd-007, "Refresh and recover"). */
const expectNoStatusCode = () =>
  expect(screen.queryByText(/\b(400|401|403|429|500|503)\b/)).not.toBeOnTheScreen();

const session = { token: 'eyJsession', user: testAccount };

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await AsyncStorage.clear();
});

beforeEach(() => {
  // A signed-in start loads the workspace list; an account with none unless a test says otherwise.
  stub.answers = new Map([['GET /api/workspaces', () => json(200, [])]]);
  stub.sent = [];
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
    expect(
      await screen.findByText(`Enter the code we sent to ${testAccount.email}.`),
    ).toBeOnTheScreen();
    await type('Code from the email', '000000');
    await press('Sign in');
    expect(await screen.findByText('This code is wrong or has expired.')).toBeOnTheScreen();
    expectNoStatusCode();

    await userEvent.clear(screen.getByLabelText(/^Code from the email/));
    await type('Code from the email', '123456');
    await press('Sign in');

    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Workspace');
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

  test('offers a new code only after the wait, and sends it', async () => {
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    await open('/sign-in');
    await type('Email', testAccount.email);
    await press('Email me a code');

    const resend = await screen.findByRole('button', { name: 'Send a new code' });
    expect(resend).toBeDisabled();
    await pause(resendWait);
    await press('Send a new code');

    expect(sentTo('POST', '/auth/send-code')).toHaveLength(2);
  });

  test('takes a code already sent without sending another', async () => {
    await remembered();
    await open('/sign-in');

    await type('Email', testAccount.email);
    await press('I already have a code');

    expect(await screen.findByLabelText('Code from the email')).toBeOnTheScreen();
    expect(stub.sent).toEqual([]);
  });

  test('changes the email, keeping what was typed', async () => {
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    await open('/sign-in');
    await type('Email', testAccount.email);
    await press('Email me a code');

    await press('Change the email');

    expect(await screen.findByLabelText('Email')).toHaveDisplayValue(testAccount.email);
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
    expectNoStatusCode();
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
  });

  test('keeps the email and when its code was asked for, and never the code', async () => {
    await remembered();
    stub.answers.set('POST /auth/send-code', () => json(200, { message: 'sent' }));
    await open('/sign-in');

    await type('Email', testAccount.email);
    await press('Email me a code');
    await type('Code from the email', '987654');

    const stored = JSON.stringify(await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()));
    expect(stored).toContain(testAccount.email);
    expect(stored).not.toContain('987654');
    expect(JSON.stringify([...secureStore])).not.toContain('987654');
  });

  test('opens on the code step after a restart, with the kept email', async () => {
    await remembered();
    await AsyncStorage.setItem(
      'environment/e0/sign-in/draft',
      record({ email: testAccount.email, requestedAt: Date.now() }),
    );

    await open('/sign-in');

    expect(
      await screen.findByText(`Enter the code we sent to ${testAccount.email}.`),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeDisabled();
    expect(stub.sent).toEqual([]);
  });
});

describe('signing in with a pasted token', () => {
  test('trims the token and checks it against the account before saving it', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    await open('/sign-in');
    await press('Use a personal access token instead');

    await type('Personal access token', '  mul_pasted0123  ');
    await press('Sign in');

    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(sentTo('GET', '/api/me')[0]?.headers.authorization).toBe('Bearer mul_pasted0123');
    expect([...secureStore.values()]).toContain('mul_pasted0123');
  });

  test('leaves only the account behind it after a first sign-in, and only sign-in after signing out', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () => json(200, testAccount));
    vi.spyOn(Alert, 'alert').mockImplementation((_title, _body, buttons) =>
      buttons?.find((button) => button.style === 'destructive')?.onPress?.(),
    );
    await open('/');
    // Setup's Continue, which opens sign-in over setup.
    await act(async () => navigation.navigate('SignIn'));
    await press('Use a personal access token instead');
    await type('Personal access token', 'mul_pasted0123');
    await press('Sign in');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual(['Workspace']);

    await press('Sign out');
    await pause(30_000);
    expect(await screen.findByText(`Sign in to ${testServerUrl}`)).toBeOnTheScreen();
    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual(['SignIn']);
    expect(screen.getByText('Choose another server')).toBeOnTheScreen();
  });

  test('refuses a token without the prefix before sending anything', async () => {
    await remembered();
    await open('/sign-in');
    await press('Use a personal access token instead');

    await type('Personal access token', 'abc123');
    await press('Sign in');

    expect(await screen.findByText('This is not a personal access token.')).toBeOnTheScreen();
    expect(stub.sent).toEqual([]);
  });

  test('explains a token the server refuses and saves nothing', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () => json(401, { error: 'invalid token' }));
    await open('/sign-in');
    await press('Use a personal access token instead');

    await type('Personal access token', 'mul_refused0000');
    await press('Sign in');

    expect(await screen.findByText('The server refused this token.')).toBeOnTheScreen();
    expect(secureStore.size).toBe(0);
    expectNoStatusCode();
  });

  test('explains a deleted account directly, with no sign-in prompt', async () => {
    await remembered();
    stub.answers.set('GET /api/me', () =>
      json(401, { error: 'account deleted', code: 'account_deleted' }),
    );
    await open('/sign-in');
    await press('Use a personal access token instead');

    await type('Personal access token', 'mul_deleted0000');
    await press('Sign in');

    expect(await screen.findByText('This account has been deleted.')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SignIn');
  });
});

describe('a refused credential', () => {
  test('offers sign-in once and returns to the same screen, which loads again', async () => {
    await signedIn();
    let accepted = false;
    stub.answers.set('GET /api/workspaces', () =>
      accepted
        ? json(200, [{ id: 'w1', name: 'Acme', slug: 'acme' }])
        : json(401, { error: 'invalid token' }),
    );
    stub.answers.set('GET /api/me', () => {
      accepted = true;
      return json(200, testAccount);
    });
    await open('/');

    expect(await screen.findByText('Sign in again')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SignInAgain');
    await press('Use a personal access token instead');
    await type('Personal access token', 'mul_again00000');
    await press('Sign in');

    expect(await screen.findByText('Acme')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('Workspace');
  });
});

describe('a dismissed sign-in prompt', () => {
  test('leaves "Sign in again" on the account, which opens the prompt again', async () => {
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    await open('/');
    expect(await screen.findByText('Sign in again')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SignInAgain');

    await act(async () => navigation.goBack());
    await act(async () => navigation.navigate('Account'));
    expect(await screen.findByText('You are signed out.')).toBeOnTheScreen();
    await press('Sign in again');

    expect(navigation.getCurrentRoute()?.name).toBe('SignInAgain');
  });
});

describe('signing out', () => {
  test('confirms, works offline and says how to withdraw a token it could not', async () => {
    await signedIn({ kind: 'token' });
    vi.spyOn(Alert, 'alert').mockImplementation((_title, _body, buttons) =>
      buttons?.find((button) => button.style === 'destructive')?.onPress?.(),
    );
    await open('/account');
    expect(await screen.findByText(testAccount.name)).toBeOnTheScreen();

    await press('Sign out');
    await pause(30_000);

    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText('Signed out on this phone, but the token may still work.'),
    ).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SignIn');
    expect(screen.getByText(`Sign in to ${testServerUrl}`)).toBeOnTheScreen();
    expect(secureStore.size).toBeLessThanOrEqual(1);
    expect(await AsyncStorage.getItem('environment/e0/account')).toBeNull();
  });

  test('does nothing when the person cancels', async () => {
    await signedIn();
    vi.spyOn(Alert, 'alert').mockImplementation(() => {});
    await open('/account');

    await press('Sign out');

    expect(screen.getByText(testAccount.name)).toBeOnTheScreen();
    expect(await AsyncStorage.getItem('environment/e0/account')).not.toBeNull();
  });
});
