/** @module-tag integration */
import { screen } from '@testing-library/react-native';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { Text } from 'react-native';
import { describe, expect, test } from 'vitest';
import { RequestView } from '../../src/app/request-state/request-view';
import type { ClientFailure } from '../../src/client/failure';
import { renderApp } from './render-app';

// The shared request states given a result directly, for the empty state, which the server check screen cannot
// reach: its read is not a list.

const renderResult = (result: AsyncResult.AsyncResult<ReadonlyArray<string>, ClientFailure>) =>
  renderApp({
    initialUrl: '/fixtures/states',
    routes: {
      'fixtures/states': () => (
        <RequestView
          result={result}
          gate={{ refreshUnlessWaiting: () => {}, heldUntil: Option.none() }}
          onSignInAgain={() => {}}
          isEmpty={(items) => items.length === 0}
        >
          {(items) => items.map((item) => <Text key={item}>{item}</Text>)}
        </RequestView>
      ),
    },
  });

describe('the request states', () => {
  test('show the empty state for a list with no items', async () => {
    await renderResult(AsyncResult.success([]));

    expect(screen.getByText('There is nothing here.')).toBeOnTheScreen();
  });
});
