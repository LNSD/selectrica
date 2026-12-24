/** @module-tag integration */
import { screen, userEvent } from '@testing-library/react-native';
import { DateTime } from 'effect';
import { afterEach, expect, test } from 'vitest';
import { notSentYet } from '../../src/app/request-state/messages';
import { json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { press } from './helpers';
import { signedIn } from './signed-in';

const workspaces = '/api/workspaces';
const agents = '/api/agents';
const acme = { id: 'a', name: 'Acme', slug: 'acme' };
const builder = {
  id: 'b',
  workspace_id: 'a',
  name: 'Builder',
  status: 'idle',
  runtime_bound: true,
};

const now = new Date(2026, 11, 21, 9, 0);
const phone = controlledPhone(now);
afterEach(() => phone.reset());

const refusal = () => json(429, {}, { 'retry-after': '900' });
const statedTime = DateTime.makeUnsafe(now.getTime() + 900_000);
const notSent = () => screen.queryByText(notSentYet(statedTime));
const sentTo = (path: string) => phone.sent().filter((sent) => sent === path).length;

/** Home, for an account whose first list was refused. */
const refusedWorkspaces = async () => {
  await signedIn();
  phone.answer(workspaces, refusal);
  phone.answer(agents, () => json(200, [builder]));
  await phone.start('/workspace');
  await screen.findByText('The server refused: too many requests.');
};

/** The agents screen, whose agents were refused. */
const refusedAgents = async () => {
  await signedIn();
  phone.answer(workspaces, () => json(200, [acme]));
  phone.answer(agents, refusal);
  await phone.start('/workspace');
  await screen.findByText('The server refused: too many requests.');
};

/** The picker over a saved list, whose refresh on opening was refused. */
const refusedPicker = async () => {
  await signedIn();
  phone.answer(workspaces, () => json(200, [acme]));
  phone.answer(agents, () => json(200, [builder]));
  await phone.start('/workspace');
  await screen.findByTestId('agent Builder');
  phone.answer(workspaces, refusal);
  await press('Workspace: Acme. Switch workspace');
  await screen.findByRole('button', { name: 'Try again' });
};

test.each([
  ['the first workspace list', workspaces, refusedWorkspaces],
  ['the agents', agents, refusedAgents],
])('an early try again of %s sends nothing and says until when', async (_, path, refused) => {
  //* Given
  await refused();
  expect(notSent()).not.toBeOnTheScreen();

  //* When
  await press('Try again');

  //* Then
  expect(await screen.findByText(notSentYet(statedTime))).toBeOnTheScreen();
  expect(sentTo(path)).toBe(1);
});

test.each([
  [
    'the first workspace list',
    workspaces,
    refusedWorkspaces,
    () => json(200, [acme]),
    () => press(/^Agents/),
  ],
  ['the agents', agents, refusedAgents, () => json(200, [builder]), async () => {}],
])(
  'a try again of %s at the stated time loads it',
  async (_, path, refused, answer, openAgents) => {
    //* Given
    await refused();
    await press('Try again');
    await screen.findByText(notSentYet(statedTime));
    phone.answer(path, answer);
    await phone.pass('15 minutes');
    const sentByItself = sentTo(path) - 1;

    //* When
    await press('Try again');
    await openAgents();

    //* Then
    expect(await screen.findByTestId('agent Builder')).toBeOnTheScreen();
    expect(notSent()).not.toBeOnTheScreen();
    expect(sentByItself).toBe(0);
    expect(sentTo(path)).toBe(2);
  },
);

test('an early try again in the picker says until when, over a list still readable', async () => {
  //* Given
  await refusedPicker();

  //* When
  await press('Try again');

  //* Then
  expect(await screen.findByText(notSentYet(statedTime))).toBeOnTheScreen();
  expect(sentTo(workspaces)).toBe(2);
  expect(screen.getByRole('radio', { name: /^Acme/ })).toBeOnTheScreen();
  expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
});

test('the picker opened again before the stated time sends nothing, and answers no tap', async () => {
  //* Given
  await refusedPicker();
  await press('Close');

  //* When
  await press('Workspace: Acme. Switch workspace');

  //* Then
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  expect(sentTo(workspaces)).toBe(2);
  expect(notSent()).not.toBeOnTheScreen();
});

test('an early try again on an account with no workspace says until when', async () => {
  //* Given
  await signedIn();
  phone.answer(workspaces, () => json(200, []));
  await phone.start('/workspace');
  await screen.findByText('No workspace on this server');
  phone.answer(workspaces, refusal);
  await press('Check again');
  await screen.findByRole('button', { name: 'Try again' });
  const before = sentTo(workspaces);

  //* When
  await press('Try again');

  //* Then
  expect(await screen.findByText(notSentYet(statedTime))).toBeOnTheScreen();
  expect(sentTo(workspaces)).toBe(before);
});

test('what an early try again said of one workspace is gone over the agents of another', async () => {
  //* Given
  await signedIn();
  phone.answer(workspaces, () => json(200, [acme, { id: 'b', name: 'Beta', slug: 'beta' }]));
  phone.answer(agents, (request) =>
    request.headers['x-workspace-id'] === 'a' ? refusal() : json(200, [builder]),
  );
  await phone.start('/workspace');
  await press('Try again');
  await screen.findByText(notSentYet(statedTime));
  await press('Workspace: Acme. Switch workspace');
  await userEvent.press(await screen.findByRole('radio', { name: /^Beta/ }));

  //* When
  await press('Switch to Beta');
  await phone.pass('1 second');

  //* Then
  expect(await screen.findByTestId('agent Builder')).toBeOnTheScreen();
  expect(notSent()).not.toBeOnTheScreen();
});

test('what an early try again said in the picker is gone once it opens after the stated time', async () => {
  //* Given
  await refusedPicker();
  await press('Try again');
  await screen.findByText(notSentYet(statedTime));
  await press('Close');
  phone.answer(workspaces, () => json(200, [acme]));
  await phone.pass('15 minutes');
  const before = sentTo(workspaces);

  //* When
  await press('Workspace: Acme. Switch workspace');
  await phone.pass('1 second');

  //* Then
  expect(await screen.findByRole('radio', { name: /^Acme/ })).toBeOnTheScreen();
  expect(sentTo(workspaces)).toBe(before + 1);
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
  expect(notSent()).not.toBeOnTheScreen();
});
