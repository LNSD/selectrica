import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { Duration, Effect } from 'effect';
import type { HttpClientRequest } from 'effect/http';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { parameters } from '../../src/client/parameters';
import {
  type Answer,
  appClientLayer,
  json,
  transportFailure,
} from '../../src/client/test-transport';
import { ClientServicesContext } from '../../src/runtime/provider';
import { renderApp } from './render-app';
import { signedIn } from './signed-in';

// Only the transport is replaced: the session, the workspace choice, the agent list and the screens run as they ship.
type Reply = (request: HttpClientRequest.HttpClientRequest) => ReturnType<Answer>;
const stub = { agents: (() => Effect.never) as Reply, agentRequests: 0, offline: false };
const stubClient = appClientLayer((request) => {
  if (stub.offline) return transportFailure(request);
  if (!request.url.endsWith('/api/agents')) return json(200, [acme]);
  stub.agentRequests += 1;
  return stub.agents(request);
});
const withStubClient = ({ children }: { readonly children: ReactNode }) => (
  <ClientServicesContext.Provider value={stubClient}>{children}</ClientServicesContext.Provider>
);

const acme = { id: 'a', name: 'Acme', slug: 'acme' };
const agent = (name: string, fields: Record<string, unknown> = {}) => ({
  id: name,
  workspace_id: 'a',
  name,
  status: 'idle',
  runtime_bound: true,
  ...fields,
});

const agents = (...list: ReadonlyArray<unknown>) => {
  stub.agents = () => json(200, list);
};

const start = () => renderApp({ wrapper: withStubClient });
const restart = async () => {
  await cleanup();
  await start();
};
/** Lets a failed attempt's repeats run out, as their delays pass. */
const repeatsPass = () => act(() => vi.advanceTimersByTimeAsync(5_000));
const press = async (name: string) => userEvent.press(await screen.findByRole('button', { name }));
/** Waits until the agent's row shows `status`, and returns the row. */
const row = (name: string, status: string) =>
  waitFor(() => {
    const shown = screen.getByTestId(`agent ${name}`);
    expect(within(shown).getByText(status)).toBeOnTheScreen();
    return shown;
  });

afterEach(async () => {
  await cleanup();
  await AsyncStorage.clear();
});

beforeEach(async () => {
  stub.agentRequests = 0;
  stub.offline = false;
  stub.agents = () => Effect.never;
  await signedIn();
});

describe('the agents of the chosen workspace', () => {
  test('show each status in words, and one the app does not know as unknown', async () => {
    agents(
      agent('Builder', { status: 'working' }),
      agent('Critic'),
      agent('Scout', { status: 'blocked' }),
      agent('Verifier', { status: 'error' }),
      agent('Lens', { runtime_availability: 'offline' }),
      agent('Sage', { status: 'dreaming' }),
    );
    await start();
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
    expect(await row('Critic', 'Idle')).toBeOnTheScreen();
    expect(await row('Scout', 'Blocked')).toBeOnTheScreen();
    expect(await row('Verifier', 'Failed')).toBeOnTheScreen();
    expect(await row('Lens', 'Offline')).toBeOnTheScreen();
    expect(await row('Sage', 'Unknown')).toBeOnTheScreen();
    expect(
      screen.getByText(
        '6 agents · 1 working · 1 idle · 1 failed · 1 offline · 1 blocked · 1 unknown',
      ),
    ).toBeOnTheScreen();
  });

  test('reopen offline with the same agents and when they loaded', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    stub.offline = true;
    await restart();
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
    expect(screen.getByText(/^Updated /)).toBeOnTheScreen();
  });

  test('are replaced by a refresh by hand, its control visible beside the load time', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    agents(agent('Builder', { status: 'working' }));
    await press('Refresh agents');
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
  });

  test('are replaced on the next start', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    agents(agent('Critic'));
    await restart();
    expect(await row('Critic', 'Idle')).toBeOnTheScreen();
    expect(screen.queryByTestId('agent Builder')).not.toBeOnTheScreen();
  });

  test('show a placeholder for an entry that does not decode, and the others', async () => {
    agents(agent('Builder'), { id: 7 }, agent('Critic'));
    await start();
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
    expect(await row('Critic', 'Idle')).toBeOnTheScreen();
    expect(screen.getByText('This item could not be shown.')).toBeOnTheScreen();
  });

  test('show a placeholder, never an empty workspace, when no entry decodes', async () => {
    agents({ id: 7 });
    await start();
    expect(await screen.findByText('This item could not be shown.')).toBeOnTheScreen();
    expect(screen.queryByText('No agents in this workspace')).not.toBeOnTheScreen();
  });
});

describe('without a copy', () => {
  test('loading, the list says so', async () => {
    await start();
    expect(await screen.findByText('Loading agents…')).toBeOnTheScreen();
  });

  test('signed out before any load, the list says none has loaded yet', async () => {
    stub.agents = () => json(401, {});
    await start();
    // The sign-in prompt opens over the screen, which hides what the screen says from a query by role.
    await screen.findAllByText('You are signed out.', { includeHiddenElements: true });

    await restart();
    expect(await screen.findByText(/^Agents have not been loaded yet/)).toBeOnTheScreen();
    expect(screen.queryByText('Loading agents…')).not.toBeOnTheScreen();
  });

  test('an empty list says the workspace has no agents', async () => {
    agents();
    await start();
    expect(await screen.findByText('No agents in this workspace')).toBeOnTheScreen();
    expect(screen.queryByText(/ agents? · |^0 agents/)).not.toBeOnTheScreen();
  });

  test('a failed load tells the failure, never that there are no agents', async () => {
    agents(agent('Builder'));
    stub.agents = (request) => transportFailure(request);
    await start();
    await repeatsPass();
    expect(await screen.findByText('The server cannot be reached.')).toBeOnTheScreen();
    expect(screen.queryByText('No agents in this workspace')).not.toBeOnTheScreen();

    agents(agent('Builder'));
    await press('Try again');
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
  });

  test('trying again after a failure keeps the notice in place, busy, with one request', async () => {
    stub.agents = (request) => transportFailure(request);
    await start();
    await repeatsPass();
    await screen.findByText('The server cannot be reached.');
    stub.agents = () => Effect.never;
    stub.agentRequests = 0;

    await press('Try again');
    // Still there to take the second tap, which would otherwise land on what moved into its place.
    await press('Try again');

    await press('Loading agents…');
    expect(screen.getByText('The server cannot be reached.')).toBeOnTheScreen();
    expect(stub.agentRequests).toBe(1);
  });
});

describe('a failed refresh', () => {
  test('keeps the agents, marks them stale with what happened, and a success clears it', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    stub.agents = (request) => transportFailure(request);
    await press('Refresh agents');
    await repeatsPass();
    expect(await screen.findByText('These agents may be out of date.')).toBeOnTheScreen();
    expect(screen.getByText(/The server cannot be reached\./)).toBeOnTheScreen();
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();

    agents(agent('Builder', { status: 'working' }));
    await press('Try again');
    expect(await row('Builder', 'Working')).toBeOnTheScreen();
    expect(screen.queryByText('These agents may be out of date.')).not.toBeOnTheScreen();
  });

  test('of both lists shows one notice and one try again on the workspace screen', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    stub.offline = true;
    await press('Refresh agents');
    await repeatsPass();
    expect(await screen.findByText('These agents may be out of date.')).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
    expect(screen.queryByText('The server cannot be reached.')).not.toBeOnTheScreen();
  });

  test('that times out offers to try again, never to sign in', async () => {
    agents(agent('Builder'));
    await start();
    await row('Builder', 'Idle');

    stub.agents = () => Effect.never;
    await press('Refresh agents');
    await act(() => vi.advanceTimersByTimeAsync(Duration.toMillis(parameters.waitLimit)));
    expect(await screen.findByText(/The server took too long to answer\./)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeOnTheScreen();
    expect(await row('Builder', 'Idle')).toBeOnTheScreen();
  });
});
