/** @module-tag unit */
import { DateTime, Option } from 'effect';
import { describe, expect, it } from 'vitest';
import type { Failure } from './failure';
import { heldAt } from './retry';

const deadline = DateTime.makeUnsafe('2026-01-01T09:00:00.000Z');

const refused = (retryAt: Option.Option<DateTime.Utc>): Failure => ({
  kind: 'too-many-requests',
  nextStep: 'wait',
  retryAt,
});

describe('a try again after a refusal for too many requests', () => {
  it('is held until the stated time one millisecond before it', () => {
    const now = DateTime.makeUnsafe('2026-01-01T08:59:59.999Z');

    expect(heldAt(refused(Option.some(deadline)), now)).toEqual(Option.some(deadline));
  });

  it.each([
    ['exactly at', '2026-01-01T09:00:00.000Z'],
    ['one millisecond after', '2026-01-01T09:00:00.001Z'],
  ])('is free %s the stated time', (_, now) => {
    expect(heldAt(refused(Option.some(deadline)), DateTime.makeUnsafe(now))).toEqual(Option.none());
  });

  it('is free when the server stated no time', () => {
    expect(heldAt(refused(Option.none()), deadline)).toEqual(Option.none());
  });
});
