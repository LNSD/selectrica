/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent } from '@testing-library/react-native';
import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { typingPause } from '../../src/app/setup/address-check';
import {
  type Answer,
  appClientLayer,
  json,
  testServerUrl,
  transportFailure,
} from '../../src/client/test-transport';
import { press, record } from './helpers';
import { navigation, renderApp } from './render-app';
import { secureStore } from './secure-store.setup';
import { leftSignedOut, signedIn, testAccount } from './signed-in';

// Two servers behind one stub, told apart by address: the one the phone was left signed out on, and Multica Cloud, chosen
// to replace it. Signed in, no screen leads to another server.
const cloudServer = 'https://api.multica.ai';
const newToken = 'mul_new0123456';

const stub = {
  answers: new Map<string, Answer>(),
  sent: [] as Array<{ origin: string; path: string; authorization: string | undefined }>,
};

const services = appClientLayer((request) => {
  const { origin, pathname: path } = new URL(request.url);
  stub.sent.push({ origin, path, authorization: request.headers.authorization });
  const answer = stub.answers.get(`${origin}${path}`);
  return answer === undefined ? transportFailure(request) : answer(request);
});

const open = (initialUrl = '/') => renderApp({ initialUrl, client: services });
const type = async (label: string, text: string) =>
  userEvent.type(await screen.findByLabelText(label), text);
const pause = (millis: number) => act(() => vi.advanceTimersByTimeAsync(millis));
const back = () => act(async () => navigation.goBack());
const routes = () => navigation.getRootState()?.routes.map((route) => route.name);

const cloud = 'Multica Cloud, multica.ai';
const selfHosted = 'Self-hosted, A server you or your team run';
const noWorkspace = 'No workspace on this server';

/** Everything the phone holds in app storage for the server it was left on. */
const heldForOldServer = async () => {
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith('environment/e0/'));
  return Object.fromEntries(await AsyncStorage.multiGet(keys.sort()));
};

/** What the phone holds for any other server. */
const heldForOthers = async () => [
  ...(await AsyncStorage.getAllKeys()).filter(
    (key) => key.startsWith('environment/') && !key.startsWith('environment/e0/'),
  ),
  ...[...secureStore.keys()].filter(
    (key) => key.startsWith('secret.') && !key.startsWith('secret.e0.'),
  ),
];

const oldEmail = 'old@example.test';

/** The app on the sign-in of the server it was left on, with an email typed there, and what the phone holds for it. */
const inUse = async () => {
  await leftSignedOut();
  await AsyncStorage.setItem('environment/e0/sign-in/draft', record({ email: oldEmail }));
  await open();
  await screen.findByText(`Sign in to ${testServerUrl}`);
  const held = await heldForOldServer();
  expect(held).not.toEqual({});
  return held;
};

const openSetup = () => press('Choose another server');

const chooseCloud = async () => {
  await openSetup();
  await press(cloud);
  await screen.findByText('Sign in to Multica Cloud');
};

const expectOldSignIn = async () => {
  expect(await screen.findByText(`Sign in to ${testServerUrl}`)).toBeOnTheScreen();
  expect(routes()).toEqual(['SignIn']);
};

const signInWithToken = async () => {
  await userEvent.press(await screen.findByRole('radio', { name: 'Access token' }));
  await type('Personal access token', newToken);
  await press('Sign in');
};

const codeField = 'Code from the email';

const askForCode = async () => {
  stub.answers.set(`${cloudServer}/auth/send-code`, () => json(200, { message: 'sent' }));
  await type('Email', testAccount.email);
  await press('Email me a code');
  await screen.findByLabelText(codeField);
};

afterEach(async () => {
  await cleanup();
  await AsyncStorage.clear();
});

beforeEach(() => {
  stub.answers = new Map([
    [`${testServerUrl}/api/workspaces`, () => json(200, [])],
    [`${cloudServer}/api/workspaces`, () => json(200, [])],
    [`${cloudServer}/api/me`, () => json(200, testAccount)],
  ]);
  stub.sent = [];
});

describe('choosing another server on a phone left signed out', () => {
  test('removes nothing of the old one, and Back returns to its sign-in', async () => {
    const held = await inUse();

    await chooseCloud();
    expect(await heldForOldServer()).toEqual(held);
    await type('Email', 'new@example.test');
    expect(await heldForOthers()).not.toEqual([]);

    await back();
    await back();
    await pause(1_000);
    await expectOldSignIn();
    expect(screen.getByLabelText('Email')).toHaveDisplayValue(oldEmail);
    expect(await heldForOldServer()).toEqual(held);
    expect(await heldForOthers()).toEqual([]);
  });

  test('keeps it when the new server refuses the sign-in, which can be tried again', async () => {
    const held = await inUse();
    stub.answers.set(`${cloudServer}/api/me`, () => json(401, { error: 'invalid token' }));
    await chooseCloud();

    await signInWithToken();

    expect(await screen.findByText('The server refused this token.')).toBeOnTheScreen();
    expect(await heldForOldServer()).toEqual(held);
    await back();
    await back();
    await pause(1_000);
    await expectOldSignIn();
    expect(await heldForOldServer()).toEqual(held);
    expect(await heldForOthers()).toEqual([]);
  });

  test.each([
    { when: 'fails', answer: () => json(200, {}), told: "This isn't a Multica server" },
    { when: 'is cancelled', answer: () => Effect.never, told: 'Check cancelled' },
  ])('keeps it when the check of the new address $when', async ({ when, answer, told }) => {
    const held = await inUse();
    stub.answers.set('https://new.example.com/api/config', answer);
    await openSetup();
    await press(selfHosted);
    await userEvent.clear(await screen.findByLabelText('Server address'));
    await type('Server address', 'new.example.com');
    await pause(typingPause);
    if (when === 'is cancelled') await press('Cancel');

    expect(await screen.findByText(told)).toBeOnTheScreen();
    expect(await heldForOldServer()).toEqual(held);
    expect(await heldForOthers()).toEqual([]);
    await back();
    await back();
    await expectOldSignIn();
  });

  test('keeps a new self-hosted server apart from its Continue on', async () => {
    const held = await inUse();
    stub.answers.set('https://new.example.com/api/config', () =>
      json(200, { issue_blockers_supported: true }),
    );
    stub.answers.set('https://new.example.com/readyz', () => json(200, { status: 'ok' }));
    await openSetup();
    await press(selfHosted);
    await userEvent.clear(await screen.findByLabelText('Server address'));
    await type('Server address', 'new.example.com');
    await pause(typingPause);

    await press('Continue');

    expect(await screen.findByText('Sign in to https://new.example.com')).toBeOnTheScreen();
    expect(await heldForOldServer()).toEqual(held);
  });

  test('gives the new one up when the person goes back while it is being stored', async () => {
    await inUse();
    await openSetup();
    const write = AsyncStorage.setItem;
    onTestFinished(() => {
      AsyncStorage.setItem = write;
    });
    const held = Promise.withResolvers<void>();
    AsyncStorage.setItem = async (key, value) => held.promise.then(() => write(key, value));
    await press(cloud);

    await back();
    await act(async () => held.resolve());
    await pause(1_000);

    await expectOldSignIn();
    const index = JSON.parse((await AsyncStorage.getItem('environments')) ?? 'null');
    expect(index.value).toMatchObject({ active: { key: 'e0' }, pending: null, retiring: [] });
  });

  test('opens on the old one after a restart, and goes on with the new one when chosen again', async () => {
    const held = await inUse();
    await chooseCloud();
    await type('Email', 'new@example.test');

    await cleanup();
    await open();

    await expectOldSignIn();
    expect(await heldForOldServer()).toEqual(held);
    await chooseCloud();
    expect(await screen.findByLabelText('Email')).toHaveDisplayValue('new@example.test');
  });

  test('goes on at the code step when chosen again after a restart', async () => {
    await inUse();
    await chooseCloud();
    await askForCode();

    await cleanup();
    await open();
    await expectOldSignIn();
    stub.sent = [];
    await openSetup();
    await press(cloud);

    expect(await screen.findByLabelText(codeField)).toBeOnTheScreen();
    expect(stub.sent.filter(({ origin }) => origin === cloudServer)).toEqual([]);
    await back();
    expect(await screen.findByLabelText('Email')).toHaveDisplayValue(testAccount.email);
    expect(screen.getByText('Sign in to Multica Cloud')).toBeOnTheScreen();
  });

  test('sends the email and code only to the new server', async () => {
    await inUse();
    stub.answers.set(`${cloudServer}/auth/verify-code`, () =>
      json(200, { token: 'session-new', user: testAccount }),
    );
    await chooseCloud();

    await askForCode();
    await type(codeField, '123456');
    await press('Sign in');

    expect(await screen.findByText(noWorkspace)).toBeOnTheScreen();
    await pause(1_000);
    const signInRequests = stub.sent.filter(({ path }) => path.startsWith('/auth/'));
    expect(signInRequests.map(({ origin, path }) => `${origin}${path}`)).toEqual([
      `${cloudServer}/auth/send-code`,
      `${cloudServer}/auth/verify-code`,
    ]);
    const index = JSON.parse((await AsyncStorage.getItem('environments')) ?? 'null');
    expect(index.value).toMatchObject({ active: { url: cloudServer }, pending: null });
  });

  test('replaces it once signed in, with nothing before Home to go back to', async () => {
    await inUse();
    await chooseCloud();

    await signInWithToken();

    expect(await screen.findByText(noWorkspace)).toBeOnTheScreen();
    await pause(1_000);
    expect(routes()).toEqual(['Home']);
    expect(await heldForOldServer()).toEqual({});
    const index = JSON.parse((await AsyncStorage.getItem('environments')) ?? 'null');
    expect(index.value).toMatchObject({ active: { url: cloudServer }, pending: null });
    const tokensSentTo = (server: string) =>
      new Set(
        stub.sent
          .filter(({ origin, authorization }) => origin === server && authorization !== undefined)
          .map(({ authorization }) => authorization),
      );
    expect(tokensSentTo(testServerUrl)).toEqual(new Set());
    expect(tokensSentTo(cloudServer)).toEqual(new Set([`Bearer ${newToken}`]));
  });
});

test('A link to the new sign-in with no server chosen opens the app as a start does', async () => {
  await signedIn();
  await open('/setup/sign-in');

  expect(await screen.findByText(noWorkspace)).toBeOnTheScreen();
});
