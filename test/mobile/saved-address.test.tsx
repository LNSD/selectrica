/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, userEvent } from '@testing-library/react-native';
import { afterEach, describe, expect, test } from 'vitest';
import { type Answer, json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { confirmSignOut, press, record } from './helpers';
import { navigation } from './render-app';
import { signedIn, testAccount } from './signed-in';

// An earlier build saved this address as the private 10.0.0.1. The phone's URL code reads `010` as octal, so what is
// sent there goes to the public 8.0.0.1.
const padded = 'http://010.0.0.1';
const corrected = 'http://10.0.0.1';
const refused = 'The app no longer sends anything to this server address. Nothing was sent.';

const phone = controlledPhone(new Date(2026, 11, 28, 9, 0));
afterEach(() => phone.reset());

const back = () => act(async () => navigation.goBack());

const askForCode = async () => {
  const email = await screen.findByLabelText('Email');
  await userEvent.clear(email);
  await userEvent.type(email, testAccount.email);
  await press('Email me a code');
};

describe('a server saved under an address the app now refuses', () => {
  test('gets no sign-in email, also after a restart, and can be corrected', async () => {
    //* Given
    const askedAt: Array<string> = [];
    const noting =
      (answer: Answer): Answer =>
      (request) => {
        askedAt.push(request.url);
        return answer(request);
      };
    phone.answer(
      '/api/config',
      noting(() => json(200, { issue_blockers_supported: true, feature_flags: {} })),
    );
    phone.answer(
      '/readyz',
      noting(() => json(200, { status: 'ok', checks: {} })),
    );
    phone.answer(
      '/auth/send-code',
      noting(() => json(200, { message: 'sent' })),
    );
    await AsyncStorage.setItem(
      'environments',
      record({ active: { key: 'e0', url: padded }, pending: null, retiring: [] }),
    );
    await phone.start();

    //* When
    await askForCode();
    const first = await screen.findByText(refused);
    await phone.restart();
    await askForCode();

    //* Then
    expect(first).toBeDefined();
    expect(await screen.findByText(refused)).toBeOnTheScreen();
    expect(phone.sent()).toEqual([]);

    //* When
    await back();
    const address = await screen.findByLabelText('Server address');
    expect(address).toHaveDisplayValue(padded);
    await userEvent.clear(address);
    await userEvent.type(address, corrected);
    await press('Check address');
    await press('Continue without encryption');
    await screen.findByText(`Sign in to ${corrected}`);
    await askForCode();

    //* Then
    expect(await screen.findByLabelText('Code from the email')).toBeOnTheScreen();
    expect(new Set(askedAt.map((url) => new URL(url).origin))).toEqual(new Set([corrected]));
    expect(askedAt).toContain(`${corrected}/auth/send-code`);
  });

  test.each(['session', 'token'] as const)(
    'gets nothing from a phone signed in to it with a %s, which can sign out',
    async (kind) => {
      await signedIn({ url: padded, kind });
      await phone.start();
      await phone.pass('1 minute');

      await act(async () => navigation.navigate('Connection'));
      expect((await screen.findAllByText(refused)).length).toBeGreaterThan(0);
      expect(
        screen.getByText(/sign out first\. Then connect to the server again/),
      ).toBeOnTheScreen();
      await press('Sign out');
      await confirmSignOut();

      expect(await screen.findByText('Connect to Multica')).toBeOnTheScreen();
      expect(phone.sent()).toEqual([]);
    },
  );
});
