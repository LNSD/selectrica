import { Duration } from 'effect';
import { expect, test } from 'vitest';
import { parameters } from '../src/client/parameters';
import { shortDelay } from '../src/design/delay';

test('the client announces a wait after the same short delay the design system shows it in words', () => {
  expect(Duration.toMillis(parameters.announceDelay)).toBe(shortDelay);
});
