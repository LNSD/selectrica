import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, screen, userEvent } from '@testing-library/react-native';
import { Duration, Effect } from 'effect';
import type { ReactNode } from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PagedFlatList } from '../../src/app/request-state/paged-list';
import { pagedList } from '../../src/app/request-state/paging-atoms';
import type { Pager } from '../../src/client/paging';
import { parameters } from '../../src/client/parameters';
import { type Answer, appClientLayer, json } from '../../src/client/test-transport';
import { ClientServicesContext } from '../../src/runtime/provider';
import { cursorPager, type Item, offsetPager } from './fixtures/paging-styles';
import { renderApp } from './render-app';
import { signedIn } from './signed-in';

// SC-008, FR-039, FR-041 and FR-084 over the two test-only adapters of SEL-114.

const stub = { answer: (() => Effect.never) as Answer, requests: 0 };
// The workspace list the signed-in app loads on start is answered apart, so only the list under test is counted.
const stubClient = appClientLayer((request) => {
  if (new URL(request.url).pathname === '/api/workspaces') return json(200, []);
  stub.requests += 1;
  return stub.answer(request);
});
const withStubClient = ({ children }: { readonly children: ReactNode }) => (
  <ClientServicesContext.Provider value={stubClient}>{children}</ClientServicesContext.Provider>
);

const item = (n: number): Item => ({ id: `i${n}`, name: `Item ${n}` });
const items = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, k) => item(from + k));
const tooMany = () => json(429, { error: 'slow down' });

const fixture = <Next,>(pager: Pager<Item, Next>) => {
  const list = pagedList(pager, (entry: Item) => entry.id);
  return () => (
    <PagedFlatList
      testID="list"
      list={list}
      renderItem={(entry) => <Text>{entry.name}</Text>}
      onSignInAgain={() => {}}
    />
  );
};

const open = (path: 'offset' | 'cursor') =>
  renderApp({
    initialUrl: `/fixtures/${path}`,
    wrapper: withStubClient,
    routes: {
      'fixtures/offset': fixture(offsetPager('/api/offset-list', 3)),
      'fixtures/cursor': fixture(cursorPager('/api/cursor-list')),
    },
  });

/**
 * Reaches the end of the loaded items, as the list reports it when the user scrolls there. The list's own threshold
 * is React Native's; under the tests' fake clock it never works out its rows, so the test sends the event itself.
 */
const scrollToEnd = async () => {
  await act(async () => {
    fireEvent(screen.getByTestId('list'), 'endReached', { distanceFromEnd: 0 });
  });
};

/** Pulls the list to refresh, as the refresh control reports it. */
const refresh = async () => {
  await act(async () => {
    fireEvent(screen.getByTestId('list'), 'refresh');
  });
};

/** Whether the refresh control around the list shows a reload. */
const refreshing = () => screen.getByTestId('list').parent?.props.refreshing;

const param = (request: Parameters<Answer>[0], name: string) =>
  request.urlParams.params.find(([key]) => key === name)?.[1];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  stub.requests = 0;
  await AsyncStorage.clear();
});

// The lists need a signed-in account; signing in is tested on its own.
beforeEach(() => signedIn());

describe('a long list', () => {
  test.each(['offset', 'cursor'] as const)(
    'paged by %s shows the loading, try again and end states, keeps its items and shows none twice',
    async (style) => {
      let failed = false;
      let release = () => {};
      const parts: ReadonlyArray<ReadonlyArray<Item>> = [items(0, 3), items(3, 6), items(6, 7)];
      stub.answer = (request) => {
        const index =
          style === 'offset'
            ? Number(param(request, 'offset') ?? 0) / 3
            : Number(param(request, 'cursor') ?? 0);
        if (index === 1 && !failed) {
          failed = true;
          return tooMany();
        }
        const body = { items: parts[index] };
        const reply =
          style === 'offset'
            ? json(200, body)
            : json(200, {
                ...body,
                next_cursor: index < 2 ? String(index + 1) : null,
                has_more: index < 2,
              });
        // The last part waits, so the loading state can be seen.
        return index === 2
          ? Effect.callback<Response>((resume) => {
              release = () => resume(Effect.succeed(reply));
            })
          : reply;
      };
      await open(style);
      expect(await screen.findByText('Item 0')).toBeOnTheScreen();

      await scrollToEnd();
      expect(await screen.findByText('The server refused: too many requests.')).toBeOnTheScreen();
      expect(screen.getByText('Item 2')).toBeOnTheScreen();
      const requested = stub.requests;
      await scrollToEnd();
      expect(stub.requests).toBe(requested);

      await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('Item 5')).toBeOnTheScreen();

      await scrollToEnd();
      expect(await screen.findByText('Loading more…')).toBeOnTheScreen();
      release();
      expect(await screen.findByText('That is everything.')).toBeOnTheScreen();
      for (const entry of items(0, 7)) expect(screen.getAllByText(entry.name)).toHaveLength(1);

      const total = stub.requests;
      await scrollToEnd();
      expect(stub.requests).toBe(total);
    },
  );

  test('moves focus to the loading line at its end after try again (L-07)', async () => {
    //* Given
    let failed = false;
    stub.answer = (request) => {
      const index = Number(param(request, 'offset') ?? 0) / 3;
      if (index === 0) return json(200, { items: items(0, 3) });
      if (!failed) {
        failed = true;
        return tooMany();
      }
      return Effect.never;
    };
    const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
    await open('offset');
    await screen.findByText('Item 0');
    await scrollToEnd();
    await screen.findByText('The server refused: too many requests.');

    //* When
    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));

    //* Then
    expect(await screen.findByLabelText('Loading more…')).toBeOnTheScreen();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus.mock.calls[0]?.[0]).toHaveProperty('props.accessibilityLabel', 'Loading more…');
    expect(focus.mock.calls[0]?.[1]).toBe('focus');
  });

  test('moves focus once, not again when a later part loads (L-07)', async () => {
    //* Given
    let failed = false;
    stub.answer = (request) => {
      const index = Number(param(request, 'offset') ?? 0) / 3;
      if (index === 0) return json(200, { items: items(0, 3) });
      if (index === 1 && !failed) {
        failed = true;
        return tooMany();
      }
      if (index === 1) return json(200, { items: items(3, 6) });
      return Effect.never;
    };
    const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
    await open('offset');
    await screen.findByText('Item 0');
    await scrollToEnd();
    await screen.findByText('The server refused: too many requests.');
    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('Item 5');

    //* When
    await scrollToEnd();

    //* Then
    expect(await screen.findByLabelText('Loading more…')).toBeOnTheScreen();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  test('paged by offset shows no item twice when the items shift between parts', async () => {
    // An item added at the start shifts the second part by one, so it repeats item 2.
    stub.answer = (request) => {
      const offset = Number(param(request, 'offset'));
      return json(200, { items: offset === 0 ? items(0, 3) : items(2, 4) });
    };
    await open('offset');
    expect(await screen.findByText('Item 0')).toBeOnTheScreen();
    await scrollToEnd();
    expect(await screen.findByText('Item 3')).toBeOnTheScreen();
    expect(screen.getAllByText('Item 2')).toHaveLength(1);
  });

  test('refreshed three parts down shows its start', async () => {
    stub.answer = (request) => {
      const offset = Number(param(request, 'offset'));
      return json(200, { items: items(offset, offset + 3) });
    };
    await open('offset');
    expect(await screen.findByText('Item 0')).toBeOnTheScreen();
    await scrollToEnd();
    expect(await screen.findByText('Item 5')).toBeOnTheScreen();
    await scrollToEnd();
    expect(await screen.findByText('Item 8')).toBeOnTheScreen();

    // The pull to refresh reaches the list's refresh control.
    await act(async () => {
      fireEvent(screen.getByTestId('list'), 'refresh');
    });
    expect(await screen.findByText('Item 0')).toBeOnTheScreen();
    expect(screen.queryByText('Item 3')).not.toBeOnTheScreen();
    expect(screen.queryByText('Item 8')).not.toBeOnTheScreen();
  });

  test('refreshed and failed, shows the failure at its start, above the loaded items', async () => {
    let refused = false;
    stub.answer = (request) => {
      const offset = Number(param(request, 'offset'));
      return refused && offset === 0 ? tooMany() : json(200, { items: items(offset, offset + 3) });
    };
    await open('offset');
    expect(await screen.findByText('Item 0')).toBeOnTheScreen();
    await scrollToEnd();
    expect(await screen.findByText('Item 5')).toBeOnTheScreen();

    refused = true;
    await refresh();
    const failure = await screen.findByText('The server refused: too many requests.');
    expect(refreshing()).toBe(false);
    const shown = screen.getAllByText(/^(Item \d|The server refused: too many requests\.)$/);
    expect(shown[0]).toBe(failure);
    expect(screen.getByText('Item 5')).toBeOnTheScreen();
    expect(screen.queryByText('Loading more…')).not.toBeOnTheScreen();
  });

  test('refreshed and failed, replaces its items with the first part after try again', async () => {
    let refused = false;
    stub.answer = (request) => {
      const offset = Number(param(request, 'offset'));
      return refused && offset === 0 ? tooMany() : json(200, { items: items(offset, offset + 3) });
    };
    await open('offset');
    expect(await screen.findByText('Item 0')).toBeOnTheScreen();
    await scrollToEnd();
    expect(await screen.findByText('Item 5')).toBeOnTheScreen();
    refused = true;
    await refresh();
    expect(await screen.findByText('The server refused: too many requests.')).toBeOnTheScreen();

    refused = false;
    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Item 0')).toBeOnTheScreen();
    expect(screen.queryByText('Item 5')).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
  });

  test('while refreshing, keeps its items and tells the reload by the refresh control alone', async () => {
    let held = false;
    let release = () => {};
    stub.answer = (request) => {
      const offset = Number(param(request, 'offset'));
      const reply = json(200, { items: items(offset, offset + 3) });
      return held && offset === 0
        ? Effect.callback<Response>((resume) => {
            release = () => resume(Effect.succeed(reply));
          })
        : reply;
    };
    await open('offset');
    expect(await screen.findByText('Item 0')).toBeOnTheScreen();
    await scrollToEnd();
    expect(await screen.findByText('Item 5')).toBeOnTheScreen();

    held = true;
    await refresh();
    expect(screen.getByText('Item 5')).toBeOnTheScreen();
    expect(refreshing()).toBe(true);
    expect(screen.queryByText('Loading more…')).not.toBeOnTheScreen();

    await act(async () => release());
    expect(await screen.findByText('Item 0')).toBeOnTheScreen();
    expect(screen.queryByText('Item 5')).not.toBeOnTheScreen();
    expect(refreshing()).toBe(false);
  });

  test('announces that more is loading and that the end is reached', async () => {
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
    let release = () => {};
    stub.answer = (request) => {
      const offset = Number(param(request, 'offset'));
      return offset === 0
        ? json(200, { items: items(0, 3) })
        : Effect.callback<Response>((resume) => {
            release = () => resume(Effect.succeed(json(200, { items: items(3, 4) })));
          });
    };
    await open('offset');
    expect(await screen.findByText('Item 0')).toBeOnTheScreen();
    await scrollToEnd();
    await act(() => vi.advanceTimersByTimeAsync(Duration.toMillis(parameters.announceDelay)));
    expect(announce).toHaveBeenCalledWith('Loading more…');

    await act(async () => release());
    expect(await screen.findByText('That is everything.')).toBeOnTheScreen();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(announce).toHaveBeenCalledWith('That is everything.');
  });

  test('with no items, shows loading, then its failure once, then that it is empty', async () => {
    let answer: (response: Response) => void = () => {};
    stub.answer = () =>
      Effect.callback<Response>((resume) => {
        answer = (response) => resume(Effect.succeed(response));
      });
    await open('offset');
    expect(await screen.findByText('Loading…')).toBeOnTheScreen();

    await act(async () => answer(tooMany()));
    expect(await screen.findByText('The server refused: too many requests.')).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);

    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await act(async () => answer(json(200, { items: [] })));
    expect(await screen.findByText('There is nothing here.')).toBeOnTheScreen();
  });
});
