import AsyncStorage from '@react-native-async-storage/async-storage';
import { cleanup, screen } from '@testing-library/react-native';
import { Effect } from 'effect';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { type Answer, appClientLayer, json } from '../../src/client/test-transport';
import { ClientServicesContext } from '../../src/runtime/provider';
import recorded from '../exchanges/fixtures/v0.17.0/OUT-002.json' with { type: 'json' };
import { renderApp } from './render-app';
import { signedIn } from './signed-in';

const stub = { answer: (() => Effect.never) as Answer };
const stubClient = appClientLayer((request) => stub.answer(request));
const withStubClient = ({ children }: { readonly children: ReactNode }) => (
  <ClientServicesContext.Provider value={stubClient}>{children}</ClientServicesContext.Provider>
);

const entry = (id: string, name: string) => ({
  id,
  name,
  slug: id,
  description: null,
  context: null,
  settings: {},
  repos: [],
  issue_prefix: 'WS',
  avatar_url: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
});

const openWorkspaces = () => renderApp({ initialUrl: '/dev/workspaces', wrapper: withStubClient });

afterEach(async () => {
  cleanup();
  await AsyncStorage.clear();
});

// The lists need a signed-in account; signing in is tested on its own.
beforeEach(() => signedIn());

describe('the workspace list screen', () => {
  test('shows each workspace', async () => {
    stub.answer = () => json(200, [entry('a', 'Acme'), entry('b', 'Beta')]);
    await openWorkspaces();
    expect(await screen.findByText('Acme')).toBeOnTheScreen();
    expect(screen.getByText('Beta')).toBeOnTheScreen();
  });

  test('shows the empty state for an empty list', async () => {
    stub.answer = () => json(200, []);
    await openWorkspaces();
    expect(await screen.findByText('There is nothing here.')).toBeOnTheScreen();
  });

  test('shows the others and a placeholder for an entry that does not decode', async () => {
    stub.answer = () =>
      json(200, [entry('a', 'Acme'), { id: 7 }, { ...entry('c', 'Gamma'), added_later: true }]);
    await openWorkspaces();
    expect(await screen.findByText('Acme')).toBeOnTheScreen();
    expect(screen.getByText('Gamma')).toBeOnTheScreen();
    expect(screen.getByText('This item could not be shown.')).toBeOnTheScreen();
  });

  test('shows a recorded reply with one added property and no failure (SC-003)', async () => {
    const [workspace] = recorded.response.body;
    stub.answer = () => json(200, [{ ...workspace, added_later: { kind: 'new' } }]);
    await openWorkspaces();
    expect(await screen.findByText(workspace.name)).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
    expect(screen.queryByText('This item could not be shown.')).not.toBeOnTheScreen();
  });

  test('tells a reply whose envelope does not decode as a reply that could not be read', async () => {
    stub.answer = () => json(200, { workspaces: [] });
    await openWorkspaces();
    expect(await screen.findByText("The server's reply could not be read.")).toBeOnTheScreen();
  });
});
