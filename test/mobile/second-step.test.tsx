/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent } from '@testing-library/react-native';
import { Effect } from 'effect';
import { AppState, DeviceEventEmitter } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  type Answer,
  appClientLayer,
  json,
  transportFailure,
} from '../../src/client/test-transport';
import challenged from '../exchanges/fixtures/v0.19.2/OUT-173.json' with { type: 'json' };
import wrongCode from '../exchanges/fixtures/v0.19.2/OUT-174.json' with { type: 'json' };
import stepOver from '../exchanges/fixtures/v0.19.2/OUT-176.json' with { type: 'json' };
import { press } from './helpers';
import { navigation, renderApp } from './render-app';
import { secureStore } from './secure-store.setup';
import { remembered, signedIn, testAccount } from './signed-in';

// Only the transport is replaced (adr-004 decision 27). The server's answers are those recorded from Multica v0.19.2.
const stub = {
  answers: new Map<string, Answer>(),
  sent: [] as Array<{ path: string; body: string }>,
};
const services = appClientLayer((request) => {
  const { pathname: path } = new URL(request.url);
  const body =
    request.body._tag === 'Uint8Array' ? new TextDecoder().decode(request.body.body) : '';
  stub.sent.push({ path, body });
  const answer = stub.answers.get(`${request.method} ${path}`);
  return answer === undefined ? transportFailure(request) : answer(request);
});

const recorded = ({ response }: { readonly response: { status: number; body: unknown } }) =>
  json(response.status, response.body);
const secondStep = 'POST /auth/two-factor';
const answerStep = (answer: Answer) => stub.answers.set(secondStep, answer);
const session = { token: 'eyJsession', user: testAccount };
/** What the app sent for the second step. */
const steps = () =>
  stub.sent.filter(({ path }) => path === '/auth/two-factor').map(({ body }) => JSON.parse(body));

const type = async (label: string, text: string) =>
  userEvent.type(await screen.findByLabelText(label), text);
const appCode = 'Code from your authenticator app';

/** Everything the phone keeps, in the protected store and in app storage. */
const keptOnPhone = async () =>
  JSON.stringify([
    ...secureStore.values(),
    ...(await AsyncStorage.multiGet(await AsyncStorage.getAllKeys())),
  ]);

/** Enters the right emailed code on the sign-in in front. */
const passFirstStep = async () => {
  await type('Email', testAccount.email);
  await press('Email me a code');
  await type('Code from the email', '123456');
};
const openSecondStep = async () => {
  await remembered();
  await renderApp({ initialUrl: '/sign-in', client: services });
  await passFirstStep();
  expect(await screen.findByText('Two-step verification')).toBeOnTheScreen();
};

beforeEach(() => {
  stub.sent = [];
  stub.answers = new Map<string, Answer>([
    ['GET /api/workspaces', () => json(200, [])],
    ['POST /auth/send-code', () => json(200, { message: 'sent' })],
    ['POST /auth/verify-code', () => recorded(challenged)],
  ]);
});
afterEach(async () => {
  await cleanup();
  DeviceEventEmitter.emit('keyboardDidHide');
  vi.restoreAllMocks();
  await AsyncStorage.clear();
});

describe('signing in to an account with two-step verification', () => {
  test('asks for the second step, keeps nothing until it is passed, and then signs in', async () => {
    //* Given
    answerStep(() => json(200, session));
    await openSecondStep();
    expect(screen.queryByText(/not allowed/)).not.toBeOnTheScreen();
    expect(secureStore.size).toBe(0);
    expect(await keptOnPhone()).not.toContain('recorded-challenge');

    //* When
    await type(appCode, '654321');

    //* Then
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(steps()).toEqual([{ challenge: 'recorded-challenge', method: 'totp', code: '654321' }]);
    expect([...secureStore.values()]).toContain('eyJsession');
    expect(await keptOnPhone()).not.toContain('recorded-challenge');
  });

  test('explains a wrong code, saves nothing, and takes the next one', async () => {
    //* Given
    answerStep(() => recorded(wrongCode));
    await openSecondStep();

    //* When
    await type(appCode, '000000');

    //* Then
    expect(
      await screen.findByText(
        'This code is wrong or has expired. Enter the one your app shows now.',
      ),
    ).toBeOnTheScreen();
    expect(secureStore.size).toBe(0);
    answerStep(() => json(200, session));
    await type(appCode, '654321');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
  });

  test('starts again from the email, with a new code at once, when the sign-in is over', async () => {
    //* Given
    answerStep(() => recorded(stepOver));
    await openSecondStep();
    await type(appCode, '654321');
    expect(await screen.findByText('This sign-in has ended.')).toBeOnTheScreen();
    expect(secureStore.size).toBe(0);

    //* When
    await press('Start again');

    //* Then
    expect(await screen.findByLabelText('Email')).toHaveDisplayValue(testAccount.email);
    expect(navigation.getCurrentRoute()?.name).toBe('SignIn');
    await press('Email me a code');
    expect(await screen.findByLabelText('Code from the email')).toHaveDisplayValue('');
    expect(screen.queryByText('Two-step verification')).not.toBeOnTheScreen();
    expect(stub.sent.filter(({ path }) => path === '/auth/send-code')).toHaveLength(2);
  });

  test('takes a recovery code in place of the authenticator', async () => {
    //* Given
    answerStep(() => json(200, session));
    await openSecondStep();

    //* When
    await press('Use a recovery code');
    await type('Recovery code', ' abcd-efgh-jkmn-pqrs ');
    await press('Sign in');

    //* Then
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(steps()).toEqual([
      { challenge: 'recorded-challenge', method: 'recovery_code', code: 'abcd-efgh-jkmn-pqrs' },
    ]);
  });

  test('explains a wrong recovery code, saves nothing, and takes the next one', async () => {
    //* Given
    answerStep(() => recorded(wrongCode));
    await openSecondStep();
    await press('Use a recovery code');

    //* When
    await type('Recovery code', 'wrong-code');
    await press('Sign in');

    //* Then
    expect(await screen.findByText('This code is wrong or was used before.')).toBeOnTheScreen();
    expect(secureStore.size).toBe(0);
    answerStep(() => json(200, session));
    await userEvent.clear(screen.getByLabelText('Recovery code'));
    await type('Recovery code', 'abcd-efgh-jkmn-pqrs');
    await press('Sign in');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(steps().map(({ code }) => code)).toEqual(['wrong-code', 'abcd-efgh-jkmn-pqrs']);
    expect([...secureStore.values()]).toContain('eyJsession');
  });

  test('asks an account with only a passkey for a recovery code, and says why', async () => {
    //* Given
    stub.answers.set('POST /auth/verify-code', () =>
      json(403, { ...challenged.response.body, methods: ['passkey', 'recovery_code'] }),
    );

    //* When
    await openSecondStep();

    //* Then
    expect(screen.getByLabelText('Recovery code')).toBeOnTheScreen();
    expect(screen.getByText(/^This app cannot use your passkey\./)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Use your authenticator app' })).toBeNull();
  });

  test('points to a recovery code when the server cannot check the authenticator', async () => {
    //* Given
    answerStep(() => json(403, { code: 'two_factor_not_available', error: 'off' }));
    await openSecondStep();

    //* When
    await type(appCode, '654321');

    //* Then
    expect(
      await screen.findByText('This server cannot check authenticator codes now.'),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Use a recovery code' })).toBeEnabled();
  });

  test('keeps the code when the server cannot be reached, and sends it again', async () => {
    //* Given
    answerStep(transportFailure);
    await openSecondStep();
    await type(appCode, '654321');
    expect(await screen.findByText('The server cannot be reached.')).toBeOnTheScreen();
    expect(screen.getByLabelText(appCode)).toHaveDisplayValue('654321');

    //* When
    answerStep(() => json(200, session));
    await press('Sign in');

    //* Then
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(steps()).toHaveLength(2);
  });

  test('is still there after a visit to another app, with what was typed', async () => {
    //* Given
    const listen = vi.spyOn(AppState, 'addEventListener');
    answerStep(() => json(200, session));
    await openSecondStep();
    await type(appCode, '654');
    const move = (state: 'background' | 'active') =>
      act(async () => {
        for (const [event, listener] of listen.mock.calls) if (event === 'change') listener(state);
      });

    //* When
    await move('background');
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    await move('active');

    //* Then
    expect(screen.getByLabelText(appCode)).toHaveDisplayValue('654');
    await type(appCode, '321');
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(steps()[0]?.code).toBe('654321');
  });

  test('is asked for in the "Sign in again" prompt too, which closes once it is passed', async () => {
    //* Given
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    await renderApp({ initialUrl: '/', client: services });
    await passFirstStep();
    expect(await screen.findByText('Two-step verification')).toBeOnTheScreen();
    answerStep(() => json(200, session));
    stub.answers.set('GET /api/workspaces', () => json(200, []));

    //* When
    await type(appCode, '654321');

    //* Then
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
    expect(screen.queryByText('Two-step verification')).not.toBeOnTheScreen();
    expect([...secureStore.values()]).toContain('eyJsession');
  });

  test('starts again in the "Sign in again" prompt, with a new code at once, when the sign-in is over', async () => {
    //* Given
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    answerStep(() => recorded(stepOver));
    await renderApp({ initialUrl: '/', client: services });
    await passFirstStep();
    await type(appCode, '654321');
    expect(await screen.findByText('This sign-in has ended.')).toBeOnTheScreen();

    //* When
    await press('Start again');

    //* Then
    expect(await screen.findByLabelText('Email')).toHaveDisplayValue(testAccount.email);
    await press('Email me a code');
    expect(await screen.findByLabelText('Code from the email')).toHaveDisplayValue('');
    expect(screen.queryByText('Two-step verification')).not.toBeOnTheScreen();
    expect(stub.sent.filter(({ path }) => path === '/auth/send-code')).toHaveLength(2);
  });

  test('is not asked for after the person went back to the email while the code was checked', async () => {
    //* Given
    await signedIn();
    stub.answers.set('GET /api/workspaces', () => json(401, { error: 'invalid token' }));
    const reply = Promise.withResolvers<Response>();
    stub.answers.set('POST /auth/verify-code', () => Effect.promise(() => reply.promise));
    await renderApp({ initialUrl: '/', client: services });
    await passFirstStep();
    await press('Change the email');

    //* When
    await act(async () => reply.resolve(recorded(challenged)));

    //* Then
    await press('Email me a code');
    expect(await screen.findByLabelText('Code from the email')).toHaveDisplayValue('');
    expect(screen.queryByText('Two-step verification')).not.toBeOnTheScreen();
    expect(stub.sent.filter(({ path }) => path === '/auth/send-code')).toHaveLength(2);
  });
});
