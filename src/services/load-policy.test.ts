/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { loadsOnArrival } from './load-policy';

describe('a list on arrival', () => {
  it.each([
    { changed: true, wasSignedIn: true, isSignedIn: true, loads: true },
    { changed: true, wasSignedIn: false, isSignedIn: true, loads: true },
    { changed: false, wasSignedIn: false, isSignedIn: true, loads: true },
    { changed: false, wasSignedIn: true, isSignedIn: true, loads: false },
    { changed: true, wasSignedIn: true, isSignedIn: false, loads: false },
    { changed: true, wasSignedIn: false, isSignedIn: false, loads: false },
    { changed: false, wasSignedIn: true, isSignedIn: false, loads: false },
    { changed: false, wasSignedIn: false, isSignedIn: false, loads: false },
  ])(
    'loads: $loads, when changed: $changed, signed in before: $wasSignedIn, now: $isSignedIn',
    ({ loads, ...arrival }) => {
      //* When
      const result = loadsOnArrival(arrival);

      //* Then
      expect(result).toBe(loads);
    },
  );
});
