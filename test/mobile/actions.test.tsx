/** @module-tag integration */
import { CommonActions } from '@react-navigation/native';
import { act, screen, userEvent } from '@testing-library/react-native';
import { Effect } from 'effect';
import type * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  checkFirst,
  goBackLabel,
  sendAgainLabel,
  wasSavedLabel,
} from '../../src/app/actions/messages';
import { type Answer, json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { actionScreens, keyedPath, keylessPath, lookLabel } from './fixtures/rename';
import { press, routes } from './helpers';
import { navigation } from './render-app';
import { signedIn, testAccount } from './signed-in';

// A change made on a stub screen, over the app's own services and navigation (adr-004 decisions 9, 10, 25 and 26).

const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));

/** What the stub routes received, in order. */
let received: Array<{ readonly input: string; readonly key: string | undefined }> = [];
const onChange = (path: string, answer: Answer) =>
  phone.answer(path, (request: HttpClientRequest.HttpClientRequest) => {
    const { body, headers } = request;
    received.push({
      input: JSON.parse(new TextDecoder().decode((body as { body: Uint8Array }).body)).input,
      key: headers['idempotency-key'],
    });
    return answer(request);
  });
const never: Answer = () => Effect.never;
const saved: Answer = () => json(200, { ok: true });

const field = () => screen.findByLabelText('Name');
const enter = async (text: string) => {
  await userEvent.clear(await field());
  await userEvent.type(await field(), text);
};
const open = (path: keyof typeof actionScreens) =>
  act(async () => navigation.navigate(path as never));
const leave = () => act(async () => navigation.goBack());
const mayNot = 'Rename the agent: may not have been saved';

beforeEach(async () => {
  received = [];
  await signedIn();
  phone.answer('/api/workspaces', () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  phone.answer('/api/agents', () => json(200, []));
  await phone.start('/', actionScreens);
  await phone.pass('3 seconds');
});
afterEach(() => phone.reset());

describe('a change with no key, left while it runs', () => {
  beforeEach(async () => {
    onChange(keylessPath, never);
    await open('fixtures/rename');
    await enter('Atlas');
    await press('Save');
  });

  test('takes no second tap, there or on the screen opened again, and says that it runs', async () => {
    await phone.pass('2 seconds');
    await press('Saving');
    await leave();
    await open('fixtures/rename');
    await press(/^(Save|Saving)$/);
    await phone.pass('2 seconds');

    expect(screen.getByRole('button', { name: 'Saving' })).toBeOnTheScreen();
    expect(received).toHaveLength(1);
  });

  test('that times out is told on the current screen, which leads back to the input, still editable', async () => {
    await leave();
    await act(async () => navigation.navigate('About'));
    await phone.pass('31 seconds');
    expect(await screen.findByText(mayNot)).toBeOnTheScreen();
    expect(screen.getByText('The server took too long to answer.')).toBeOnTheScreen();
    expect(routes()?.at(-1)).toBe('About');

    await press(goBackLabel);
    expect(routes()?.at(-1)).toBe('fixtures/rename');
    expect(screen.queryByText(mayNot)).toBeNull();
    expect(await field()).toHaveDisplayValue('Atlas');
    expect(screen.getByText('This may not have been saved')).toBeOnTheScreen();
    expect(
      screen.getByText('The server took too long to answer. What you entered is still here.'),
    ).toBeOnTheScreen();
    await enter('Atlas 2');
    expect(await field()).toHaveDisplayValue('Atlas 2');
    expect(received).toHaveLength(1);
  });

  test('under another screen returns to its own, not to a second one', async () => {
    await act(async () => navigation.navigate('About'));
    await phone.pass('31 seconds');
    await press(goBackLabel);

    expect(routes()?.filter((name) => name === 'fixtures/rename')).toHaveLength(1);
    expect(routes()?.at(-1)).toBe('fixtures/rename');
  });

  test('a dismissed notice goes, and keeps the input', async () => {
    await leave();
    await phone.pass('31 seconds');
    expect(await screen.findByText(mayNot)).toBeOnTheScreen();
    const before = routes();
    await press('Dismiss');
    await phone.pass('1 second');

    expect(screen.queryByText(mayNot)).toBeNull();
    expect(routes()).toEqual(before);
    await open('fixtures/rename');
    expect(await field()).toHaveDisplayValue('Atlas');
    expect(received).toHaveLength(1);
  });

  test('is told in place, with no notice, when the person stayed', async () => {
    await phone.pass('31 seconds');

    expect(screen.getByText('This may not have been saved')).toBeOnTheScreen();
    expect(screen.queryByText(mayNot)).toBeNull();
  });
});

describe('a change with no key that may not have been saved', () => {
  beforeEach(async () => {
    onChange(keylessPath, () => json(500, {}));
    await open('fixtures/rename');
    await enter('Atlas');
    await press('Save');
    await screen.findByText('This may not have been saved');
    onChange(keylessPath, saved);
  });

  test('asks the person to check before it is sent again', async () => {
    await press('Save');
    expect(await screen.findByText(checkFirst.what)).toBeOnTheScreen();
    expect(received).toHaveLength(1);

    await press(sendAgainLabel);
    await phone.pass('1 second');
    expect(received).toHaveLength(2);
    expect(screen.queryByText(checkFirst.what)).toBeNull();
    expect(await field()).toHaveDisplayValue('');
  });

  test('says that the last try was refused and what to change, there and in the notice', async () => {
    onChange(keylessPath, () => Effect.delay(Effect.succeed(json(400, {})), '5 seconds'));
    await enter('Juno');
    await press('Save');
    await press(sendAgainLabel);
    await leave();
    await phone.pass('6 seconds');
    expect(await screen.findByText(mayNot)).toBeOnTheScreen();
    expect(
      screen.getByText('The last try was refused. An earlier one may have been saved.'),
    ).toBeOnTheScreen();

    await press(goBackLabel);
    expect(screen.getByText('This may not have been saved')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'The last try was refused. The request was not accepted. Change it, then try again. An earlier one may have been saved. What you entered is still here.',
      ),
    ).toBeOnTheScreen();
    expect(await field()).toHaveDisplayValue('Juno');
  });

  test('signing in again keeps the input and that it may have been saved', async () => {
    onChange(keylessPath, () => json(401, { error: 'invalid token' }));
    phone.answer('/api/me', () => json(200, testAccount));
    await press('Save');
    await press(sendAgainLabel);
    await phone.pass('1 second');
    await screen.findByRole('heading', { name: 'Sign in again' });
    await press('Use a personal access token instead');
    await userEvent.type(await screen.findByLabelText('Personal access token'), 'mul_again00000');
    await press('Sign in');
    await phone.pass('2 seconds');

    expect(await field()).toHaveDisplayValue('Atlas');
    expect(screen.getByText('This may not have been saved')).toBeOnTheScreen();
    onChange(keylessPath, saved);
    await press('Save');
    await phone.pass('1 second');
    expect(received).toHaveLength(2);
    expect(screen.getByText(checkFirst.what)).toBeOnTheScreen();
  });

  test('leads to where the person can look for it, and keeps the input meanwhile', async () => {
    await press(lookLabel);
    expect(routes()?.at(-1)).toBe('About');
    await leave();

    expect(await field()).toHaveDisplayValue('Atlas');
    expect(received).toHaveLength(1);
  });

  test('is over once the person found it saved', async () => {
    await press(wasSavedLabel);

    expect(screen.queryByText('This may not have been saved')).toBeNull();
    expect(await field()).toHaveDisplayValue('');
    expect(received).toHaveLength(1);
  });
});

test('a refused change says so and keeps the input to correct', async () => {
  onChange(keylessPath, () => json(400, {}));
  await open('fixtures/rename');
  await enter('Atlas');
  await press('Save');

  expect(await screen.findByText('Not saved')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: wasSavedLabel })).toBeNull();
  expect(await field()).toHaveDisplayValue('Atlas');
});

test('a notice leads back to a screen with the parameters it was opened with', async () => {
  onChange(keylessPath, never);
  await act(async () =>
    navigation.dispatch(CommonActions.navigate('fixtures/rename', { from: 'x' })),
  );
  await enter('Atlas');
  await press('Save');
  await leave();
  await phone.pass('31 seconds');
  await press(goBackLabel);

  expect(navigation.getCurrentRoute()).toMatchObject({
    name: 'fixtures/rename',
    params: { from: 'x' },
  });
  expect(await field()).toHaveDisplayValue('Atlas');
});

test('a change with a key is tried again under the same key, with no warning first', async () => {
  onChange(keyedPath, () => json(409, {}));
  await open('fixtures/note');
  await enter('Look here');
  await press('Save');
  await screen.findByText('This may not have been saved');
  onChange(keyedPath, saved);
  await press('Save');
  await phone.pass('1 second');

  expect(received).toHaveLength(2);
  expect(received[0]?.key).toBeDefined();
  expect(received[1]).toEqual(received[0]);
  expect(await field()).toHaveDisplayValue('');
});
