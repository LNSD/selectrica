import { act, cleanup, fireEvent, screen, userEvent } from '@testing-library/react-native';
import { DateTime, Duration, Effect, Layer } from 'effect';
import type { ReactNode } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { notSentYet, timeOfDay, tooOldText } from '../../src/app/request-state/messages';
import { FeatureOffCodes } from '../../src/client/failure';
import { parameters } from '../../src/client/parameters';
import {
  type Answer,
  appClientLayer,
  json,
  transportFailure,
} from '../../src/client/test-transport';
import { ClientServicesContext } from '../../src/runtime/provider';
import { navigation, renderApp } from './render-app';

// The stub transport every request of the app reaches; each test sets its own answer. Only the transport is
// replaced: the client, its failure mapping and the screen run as they ship (adr-004 decision 27).
const stub = { answer: (() => Effect.never) as Answer, asked: [] as Array<string> };

const stubClient = Layer.merge(
  appClientLayer((request) => {
    stub.asked.push(request.url);
    return stub.answer(request);
  }),
  // A feature-off list holding a test-only code, in place of the app's empty one (adr-004 decision 27).
  Layer.succeed(FeatureOffCodes, new Set(['test_feature_off'])),
);

const withStubClient = ({ children }: { readonly children: ReactNode }) => (
  <ClientServicesContext.Provider value={stubClient}>{children}</ClientServicesContext.Provider>
);

const configUrl = 'https://multica.test/api/config';

const config = (serverVersion: string) => ({
  server_version: serverVersion,
  local_worktree_supported: true,
  agent_conversation_starters_supported: true,
  webhook_payload_conditions_supported: true,
  issue_create_properties_supported: true,
  issue_blockers_supported: true,
  comment_delete_keep_replies_supported: true,
  issue_batch_ops_supported: true,
});

// Answers each request with the next of `answers`, then repeats the last.
const inTurn = (...answers: ReadonlyArray<Answer>): Answer => {
  let next = 0;
  return (request) => {
    const answer = answers[Math.min(next, answers.length - 1)];
    next += 1;
    return answer === undefined ? Effect.never : answer(request);
  };
};

const openServerCheck = () => renderApp({ initialUrl: '/dev/server', wrapper: withStubClient });

// Runs the client's repeats and delays to their end: the whole wait limit passes on the fake clock.
const settle = () =>
  act(() => vi.advanceTimersByTimeAsync(Duration.toMillis(parameters.waitLimit)));

// The platform's pull-to-refresh: the event reaches the RefreshControl around the screen's content.
const pullToRefresh = (inside: string) =>
  act(async () => fireEvent(screen.getByText(inside), 'refresh'));

// No failure text shows a status code or the server's wording (FR-013).
const expectNoServerWording = () => {
  expect(screen.queryByText(/\b[1-5]\d\d\b/)).toBeNull();
  expect(screen.queryByText(/server wording/)).toBeNull();
};

afterEach(() => cleanup());

beforeEach(() => {
  stub.asked = [];
  stub.answer = () => Effect.never;
});

describe('the server check screen', () => {
  test('shows loading while the read runs', async () => {
    await openServerCheck();

    expect(await screen.findByText('Loading…')).toBeOnTheScreen();
  });

  test('shows the server and what it supports when the read succeeds', async () => {
    //* Given
    stub.answer = () => json(200, config('0.9.1'));

    //* When
    await openServerCheck();

    //* Then
    expect(await screen.findByText('Version: 0.9.1')).toBeOnTheScreen();
    expect(screen.getByText('Server: https://multica.test')).toBeOnTheScreen();
    expect(screen.queryByText('Loading…')).toBeNull();
  });
});

describe('a failed read with nothing shown yet', () => {
  const error = { error: 'server wording' };
  test.each<[string, Answer, string, string, string | null]>([
    [
      'cannot be reached',
      transportFailure,
      'The server cannot be reached.',
      'Check your connection, then try again.',
      'Try again',
    ],
    [
      'took too long',
      () => json(408, error),
      'The server took too long to answer.',
      'Try again.',
      'Try again',
    ],
    [
      'signed out',
      () => json(401, { error: 'invalid token' }),
      'You are signed out.',
      'Sign in again to continue.',
      'Sign in again',
    ],
    [
      'account deleted',
      () => json(401, { ...error, code: 'account_deleted' }),
      'Your account has been deleted.',
      'Nothing you can do in the app will fix this.',
      null,
    ],
    [
      'not allowed on this server',
      () => json(403, { ...error, code: 'access_not_allowed' }),
      'Your account is not allowed on this server.',
      'Nothing you can do in the app will fix this.',
      null,
    ],
    [
      'not allowed',
      () => json(403, error),
      'You are not allowed to do this.',
      'Nothing you can do in the app will fix this.',
      null,
    ],
    [
      'feature turned off',
      () => json(403, { ...error, code: 'test_feature_off' }),
      'This feature is turned off on this server.',
      'Nothing you can do in the app will fix this.',
      null,
    ],
    [
      'not found',
      () => json(404, error),
      'This was not found, or is not available to you.',
      'Nothing you can do in the app will fix this.',
      null,
    ],
    [
      'not accepted',
      () => json(422, error),
      'The request was not accepted.',
      'Nothing you can do in the app will fix this.',
      null,
    ],
    [
      'too many requests with no stated wait',
      () => json(429, error),
      'The server refused: too many requests.',
      'Wait a moment, then try again.',
      'Try again',
    ],
    [
      'server problem',
      () => json(500, error),
      'The server had a problem.',
      'Try again.',
      'Try again',
    ],
    [
      'reply could not be read',
      () => json(200, { server_version: 7 }),
      "The server's reply could not be read.",
      'Try again.',
      'Try again',
    ],
  ])('shows "%s" with its next step in place of loading', async (_, answer, what, next, step) => {
    //* Given
    stub.answer = answer;

    //* When
    await openServerCheck();
    await settle();

    //* Then
    expect(screen.getByText(what)).toBeOnTheScreen();
    expect(screen.getByText(next)).toBeOnTheScreen();
    expect(screen.queryByText('Loading…')).toBeNull();
    for (const label of ['Try again', 'Sign in again']) {
      if (label === step) expect(screen.getByRole('button', { name: label })).toBeOnTheScreen();
      else expect(screen.queryByRole('button', { name: label })).toBeNull();
    }
    expectNoServerWording();
  });

  test('reads again on try again and shows the content', async () => {
    //* Given
    stub.answer = () => json(500, {});
    await openServerCheck();
    await settle();
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    stub.answer = () => json(200, config('0.9.1'));

    //* When
    await userEvent.press(tryAgain);

    //* Then
    expect(await screen.findByText('Version: 0.9.1')).toBeOnTheScreen();
  });

  test('shows loading, not the old failure, while try again runs', async () => {
    //* Given
    stub.answer = () => json(500, {});
    await openServerCheck();
    await settle();
    const tryAgain = screen.getByRole('button', { name: 'Try again' });
    stub.answer = () => Effect.never;

    //* When
    await userEvent.press(tryAgain);

    //* Then
    expect(await screen.findByText('Loading…')).toBeOnTheScreen();
    expect(screen.queryByText('The server had a problem.')).toBeNull();
  });

  test('offers try again on a control of at least the minimum touch target', async () => {
    //* Given
    stub.answer = () => json(500, {});

    //* When
    await openServerCheck();
    await settle();

    //* Then
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveStyle({
      minHeight: 48,
      minWidth: 48,
    });
  });

  test('speaks the failure once, through its live region', async () => {
    //* Given
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
    stub.answer = () => json(404, {});

    //* When
    await openServerCheck();
    let region = await screen.findByText('This was not found, or is not available to you.');
    await act(() => vi.advanceTimersByTimeAsync(0));
    while (region.props.accessibilityLiveRegion === undefined && region.parent)
      region = region.parent;

    //* Then
    expect(region).toHaveProp('accessibilityLiveRegion', 'assertive');
    expect(announce).not.toHaveBeenCalled();
  });

  test('shows and announces loading only once it has lasted the announce delay', async () => {
    //* Given
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await openServerCheck();

    //* When
    await act(() => vi.advanceTimersByTimeAsync(900));
    const before = announce.mock.calls.length;
    const shownBefore = screen.queryByText('Loading…');
    await act(() => vi.advanceTimersByTimeAsync(200));

    //* Then
    expect(before).toBe(0);
    expect(shownBefore).toBeNull();
    expect(screen.getByText('Loading…')).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith('Loading…');
  });
});

describe('a refresh over content', () => {
  test('keeps the content readable and shows the failure beside it when it fails', async () => {
    //* Given
    stub.answer = inTurn(
      () => json(200, config('0.9.1')),
      () => json(404, {}),
    );
    await openServerCheck();
    await screen.findByText('Version: 0.9.1');

    //* When
    await pullToRefresh('Version: 0.9.1');

    //* Then
    expect(
      await screen.findByText('This was not found, or is not available to you.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Version: 0.9.1')).toBeOnTheScreen();
    expectNoServerWording();
  });

  test('shows refreshing over the readable content while the refresh runs', async () => {
    //* Given
    stub.answer = inTurn(
      () => json(200, config('0.9.1')),
      () => Effect.never,
    );
    await openServerCheck();
    await screen.findByText('Version: 0.9.1');

    //* When
    await pullToRefresh('Version: 0.9.1');

    //* Then
    expect(await screen.findByText('Refreshing…')).toBeOnTheScreen();
    expect(screen.getByText('Version: 0.9.1')).toBeOnTheScreen();
  });

  test('announces refreshing once it has lasted the announce delay', async () => {
    //* Given
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
    stub.answer = inTurn(
      () => json(200, config('0.9.1')),
      () => Effect.never,
    );
    await openServerCheck();
    await screen.findByText('Version: 0.9.1');

    //* When
    await pullToRefresh('Version: 0.9.1');
    await act(() => vi.advanceTimersByTimeAsync(1_100));

    //* Then
    expect(announce).toHaveBeenCalledWith('Refreshing…');
  });

  test('replaces the content when the refresh succeeds', async () => {
    //* Given
    stub.answer = inTurn(
      () => json(200, config('0.9.1')),
      () => json(200, config('0.9.2')),
    );
    await openServerCheck();
    await screen.findByText('Version: 0.9.1');

    //* When
    await pullToRefresh('Version: 0.9.1');

    //* Then
    expect(await screen.findByText('Version: 0.9.2')).toBeOnTheScreen();
    expect(screen.queryByText('Version: 0.9.1')).toBeNull();
    expect(screen.queryByText('Refreshing…')).toBeNull();
  });
});

describe('a refusal for too many requests with a stated wait', () => {
  const refusedFor60s = () => json(429, {}, { 'Retry-After': '60' });
  const retryAt = () => DateTime.add(DateTime.makeUnsafe(Date.now()), { seconds: 60 });

  test('shows when the user can try again', async () => {
    //* Given
    stub.answer = refusedFor60s;

    //* When
    await openServerCheck();
    const at = retryAt();

    //* Then
    expect(
      await screen.findByText(`Wait. You can try again at ${timeOfDay(at)}.`),
    ).toBeOnTheScreen();
  });

  test('sends no try again or refresh before the time, and shows the time again', async () => {
    //* Given
    stub.answer = refusedFor60s;
    await openServerCheck();
    const at = retryAt();
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });

    //* When
    await userEvent.press(tryAgain);
    await pullToRefresh('The server refused: too many requests.');

    //* Then
    expect(await screen.findByText(notSentYet(at))).toBeOnTheScreen();
    expect(stub.asked).toEqual([configUrl]);
  });

  test('speaks a held-back press once, through its live region', async () => {
    //* Given
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
    stub.answer = refusedFor60s;
    await openServerCheck();
    const at = retryAt();
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });

    //* When
    await userEvent.press(tryAgain);
    await act(() => vi.advanceTimersByTimeAsync(0));
    let region = screen.getByText(notSentYet(at));
    while (region.props.accessibilityLiveRegion === undefined && region.parent)
      region = region.parent;

    //* Then
    expect(region).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(announce).not.toHaveBeenCalled();
  });

  test('on iOS, which has no live region, announces the failure and the held-back press once each', async () => {
    //* Given
    const ios = vi.spyOn(Platform, 'OS', 'get').mockReturnValue('ios');
    try {
      const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
      stub.answer = refusedFor60s;
      await openServerCheck();
      const at = retryAt();
      const tryAgain = await screen.findByRole('button', { name: 'Try again' });

      //* When
      await userEvent.press(tryAgain);
      await act(() => vi.advanceTimersByTimeAsync(0));

      //* Then
      expect(announce.mock.calls).toEqual([
        [expect.stringMatching(/^The server refused: too many requests\. /)],
        [notSentYet(at)],
      ]);
    } finally {
      ios.mockRestore();
    }
  });

  test('clears the held-back notice once a later try again is sent', async () => {
    //* Given
    stub.answer = refusedFor60s;
    await openServerCheck();
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    await userEvent.press(tryAgain);
    await screen.findByText(/^Not sent\./);
    stub.answer = () => json(200, config('0.9.1'));
    await act(() => vi.advanceTimersByTimeAsync(61_000));

    //* When
    await userEvent.press(tryAgain);

    //* Then
    expect(await screen.findByText('Version: 0.9.1')).toBeOnTheScreen();
    expect(screen.queryByText(/^Not sent\./)).toBeNull();
  });

  test('sends nothing by itself when the time passes, and sends try again after it', async () => {
    //* Given
    stub.answer = refusedFor60s;
    await openServerCheck();
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    stub.answer = () => json(200, config('0.9.1'));

    //* When
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    const askedWhenTimePassed = [...stub.asked];
    await userEvent.press(tryAgain);

    //* Then
    expect(askedWhenTimePassed).toEqual([configUrl]);
    expect(await screen.findByText('Version: 0.9.1')).toBeOnTheScreen();
    expect(stub.asked).toEqual([configUrl, configUrl]);
  });
});

describe('a refusal for too many requests with no stated wait', () => {
  test('sends try again at once', async () => {
    //* Given
    stub.answer = () => json(429, {});
    await openServerCheck();
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    stub.answer = () => json(200, config('0.9.1'));

    //* When
    await userEvent.press(tryAgain);

    //* Then
    expect(await screen.findByText('Version: 0.9.1')).toBeOnTheScreen();
  });
});

describe('leaving the screen while its read runs', () => {
  test('stops the read and shows no result or failure afterwards', async () => {
    //* Given
    let stopped = false;
    let finish: (response: Response) => void = () => {};
    stub.answer = () =>
      Effect.callback<Response>((resume) => {
        finish = (response) => resume(Effect.succeed(response));
        return Effect.sync(() => {
          stopped = true;
        });
      });
    await renderApp({ initialUrl: '/', wrapper: withStubClient });
    await act(() => navigation.navigate('ServerCheck'));
    await screen.findByText('Loading…');

    //* When
    await act(() => navigation.goBack());
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    await act(async () => finish(json(404, {})));
    await act(() => vi.advanceTimersByTimeAsync(1_000));

    //* Then
    expect(stopped).toBe(true);
    expect(screen.getByText('Connect to Multica')).toBeOnTheScreen();
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.queryByText('This was not found, or is not available to you.')).toBeNull();
  });
});

describe('a server missing one declaration', () => {
  test('shows the too old refusal for that feature and sends no request for it', async () => {
    //* Given
    const { issue_blockers_supported: _, ...withoutBlockers } = config('0.9.1');
    stub.answer = () => json(200, withoutBlockers);

    //* When
    await openServerCheck();
    await screen.findByText('Version: 0.9.1');

    //* Then
    expect(screen.getAllByText(tooOldText)).toHaveLength(1);
    expect(screen.getByText('Issue blockers')).toBeOnTheScreen();
    expect(stub.asked).toEqual([configUrl]);
  });
});

describe('a server whatever version it reports', () => {
  test.each([
    ['a release below the supported range', '0.14.0', 'Version: 0.14.0'],
    ['a release above the supported range', '0.99.0', 'Version: 0.99.0'],
    ['no version', undefined, 'Version: not reported'],
  ])('is accepted when it reports %s', async (_, serverVersion, shown) => {
    //* Given
    const {
      server_version: _version,
      issue_blockers_supported: _blockers,
      ...declarations
    } = config('0.0.0');
    stub.answer = () =>
      json(
        200,
        serverVersion === undefined
          ? declarations
          : { ...declarations, server_version: serverVersion },
      );

    //* When
    await openServerCheck();

    //* Then
    expect(await screen.findByText(shown)).toBeOnTheScreen();
    expect(screen.getAllByText(tooOldText)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
