/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, userEvent } from '@testing-library/react-native';
import { afterEach, beforeEach, describe, expect, onTestFinished, test } from 'vitest';
import { json } from '../../src/client/test-transport';
import scopeRefusal from '../exchanges/fixtures/v0.17.0/OUT-007.json' with { type: 'json' };
import codeSent from '../exchanges/fixtures/v0.17.0/OUT-028.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import { press } from './helpers';
import { remembered, testAccount } from './signed-in';

const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));

beforeEach(remembered);
afterEach(() => phone.reset());

const typeEmail = async () => {
  await phone.start('/sign-in');
  await userEvent.type(await screen.findByLabelText('Email'), testAccount.email);
};

const openToken = async () => {
  await phone.start('/sign-in');
  await userEvent.press(await screen.findByRole('radio', { name: 'Access token' }));
  return screen.findByLabelText('Personal access token');
};

describe('asking for a code', () => {
  test('says that it is being sent until the server answers', async () => {
    //* Given
    const sending = phone.hold('/auth/send-code');
    await typeEmail();

    //* When
    await press('Email me a code');
    await act(() => sending.asked);
    await phone.pass('1 second');

    //* Then
    expect(screen.getByRole('button', { name: 'Sending the code…' })).toBeOnTheScreen();
    await sending.release(() => json(200, codeSent.response.body));
    expect(await screen.findByText(`Sent to ${testAccount.email}`)).toBeOnTheScreen();
    expect(screen.queryByText('Sending the code…')).not.toBeOnTheScreen();
  });

  /** Asks for a code that the server refuses with `status`; no such refusal is recorded. */
  const refusedWith = async (status: number) => {
    phone.answer('/auth/send-code', () => json(status, { error: 'refused' }));
    await typeEmail();
    await press('Email me a code');
  };
  const refusedEmail = 'The code could not be sent to this email.';

  test('says that the email was refused, and keeps it to be changed', async () => {
    await refusedWith(400);

    expect(await screen.findByText(refusedEmail)).toBeOnTheScreen();
    expect(screen.getByText('Check the email, then try again.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Email')).toHaveDisplayValue(testAccount.email);
  });

  // A defect, marked until it is fixed: a server closed to an email answers 403, which is told as "You are not allowed
  // to do this." with nothing to do next.
  test.fails('says that the email was refused by a server closed to it', async () => {
    await refusedWith(403);

    expect(await screen.findByText(refusedEmail)).toBeOnTheScreen();
  });
});

describe('signing in with a token', () => {
  test('asks for one when the field is empty, and sends nothing', async () => {
    await openToken();

    await press('Sign in');

    expect(await screen.findByText('Paste a token.')).toBeOnTheScreen();
    expect(phone.sent()).toEqual([]);
  });

  test('says that a token with too narrow a scope cannot be used here', async () => {
    //* Given
    // Recorded on the workspace list: the server refuses such a token before it looks at the route.
    phone.answer('/api/me', () => json(scopeRefusal.response.status, scopeRefusal.response.body));
    await userEvent.type(await openToken(), 'mul_narrow0000');

    //* When
    await press('Sign in');

    //* Then
    expect(
      await screen.findByText('This token does not allow use from the app.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Paste a token with full access to your account.')).toBeOnTheScreen();
  });
});

describe('a sign-in the server refuses with a stated wait', () => {
  const enterCode = async () => {
    phone.answer('/auth/send-code', () => json(200, codeSent.response.body));
    await typeEmail();
    await press('Email me a code');
    await userEvent.type(await screen.findByLabelText('Code from the email'), '123456');
  };
  const enterToken = async () => userEvent.type(await openToken(), 'mul_pasted0123');

  test.each([
    { kind: 'code', path: '/auth/verify-code', enter: enterCode },
    { kind: 'token', path: '/api/me', enter: enterToken },
  ])('says how long to wait before the $kind is tried again, and no clock time', async (method) => {
    //* Given
    phone.answer(
      method.path,
      () => new Response('{}', { status: 429, headers: { 'retry-after': '300' } }),
    );
    await method.enter();

    //* When
    await press('Sign in');

    //* Then
    expect(await screen.findByText('The server refused: too many requests.')).toBeOnTheScreen();
    expect(screen.getByText('Wait 5 minutes, then try again.')).toBeOnTheScreen();
    expect(screen.queryByText(/\d:\d\d/)).not.toBeOnTheScreen();
  });
});

describe('saving a sign-in again', () => {
  test('says that it is being saved until the phone has kept it', async () => {
    //* Given
    const write = AsyncStorage.setItem;
    onTestFinished(() => {
      AsyncStorage.setItem = write;
    });
    const saving = Promise.withResolvers<void>();
    let tries = 0;
    AsyncStorage.setItem = async (key, value) => {
      if (key === 'environment/e0/sign-in') {
        tries += 1;
        if (tries === 1) throw new Error('disk full');
        await saving.promise;
      }
      return write(key, value);
    };
    phone.answer('/api/me', () => json(200, testAccount));
    phone.answer('/api/workspaces', () => json(200, []));
    await userEvent.type(await openToken(), 'mul_pasted0123');
    await press('Sign in');
    expect(await screen.findByText('This phone could not save your sign-in.')).toBeOnTheScreen();

    //* When
    await press('Try again');
    await phone.pass('1 second');

    //* Then
    expect(screen.getByRole('button', { name: 'Saving your sign-in…' })).toBeOnTheScreen();
    await act(async () => saving.resolve());
    expect(await screen.findByText('No workspace on this server')).toBeOnTheScreen();
  });
});
