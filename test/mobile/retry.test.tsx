/** @module-tag integration */
import { act, screen } from '@testing-library/react-native';
import { afterEach, describe, expect, test } from 'vitest';
import { json } from '../../src/client/test-transport';
import { shortDelay } from '../../src/design/delay';
import workspacesReply from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import agentsReply from '../exchanges/fixtures/v0.17.0/OUT-035.json' with { type: 'json' };
import { controlledPhone } from './controlled-phone';
import { press } from './helpers';
import { navigation } from './render-app';
import { signedIn } from './signed-in';

// A press here reaches the control it names, wherever that is drawn. That the second of two taps on one spot of the
// glass meets the same control is a device check: `test/device/native-input.test.ts`.

const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));

const workspaces = {
  path: '/api/workspaces',
  reply: () => json(workspacesReply.response.status, workspacesReply.response.body),
};
const agents = {
  path: '/api/agents',
  reply: () => json(agentsReply.response.status, agentsReply.response.body),
};

afterEach(() => phone.reset());

describe.each([
  {
    name: 'the workspace list',
    failing: workspaces,
    loading: 'Loading your workspaces…',
    openAgents: () => press(/^Agents/),
  },
  {
    name: 'the agents',
    failing: agents,
    loading: 'Loading agents…',
    openAgents: async () => {},
  },
])('$name, never loaded and tried again', ({ failing, loading, openAgents }) => {
  test('takes a second press as the same try, and opens the workspace once answered', async () => {
    //* Given
    await signedIn();
    phone.answer(workspaces.path, workspaces.reply);
    phone.answer(agents.path, agents.reply);
    phone.answer(failing.path, () => json(503, {}));
    await phone.start('/workspace');
    await phone.pass('5 seconds');
    await screen.findByRole('button', { name: 'Try again' });
    const before = phone.sent().filter((path) => path === failing.path).length;
    const retry = phone.hold(failing.path);

    //* When
    await press('Try again');
    await act(() => retry.asked);
    // Still there to take the second press, which on a phone would otherwise land on what moved into its place.
    await press('Try again');
    await phone.pass(shortDelay);

    //* Then
    expect(await screen.findByRole('button', { name: loading })).toBeOnTheScreen();
    expect(screen.getByText('The server had a problem.')).toBeOnTheScreen();
    expect(phone.waiting()).toBe(1);
    await retry.release(failing.reply);
    // Without a workspace list, Home had taken the place of the agents.
    await openAgents();
    expect(
      await screen.findByTestId(`agent ${agentsReply.response.body[0].name}`),
    ).toBeOnTheScreen();
    expect(phone.sent().filter((path) => path === failing.path)).toHaveLength(before + 1);
    expect(navigation.getRootState()?.routes.map((route) => route.name)).toEqual([
      'Home',
      'Agents',
    ]);
  });
});
