/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { turnedOffText, updatedText } from './messages';

describe('the texts of a skill', () => {
  it('give the year of a change only when it is another', () => {
    const now = new Date(2026, 0, 1, 9).getTime();
    const updated = (...day: [number, number, number]) =>
      updatedText(new Date(...day, 8).getTime(), now);
    expect(updated(2025, 11, 18)).toMatch(/\b2025\b/);
    expect(updated(2026, 0, 1)).toBe('Updated today');
    // The day before is told by its name in any year.
    expect(updated(2025, 11, 31)).toBe('Updated yesterday');
    expect(updatedText(new Date(2026, 2, 3).getTime(), new Date(2026, 5, 1).getTime())).not.toMatch(
      /2026/,
    );
  });

  it('name every agent that has it turned off', () => {
    expect(turnedOffText(['Scout'])).toBe('Turned off for Scout.');
    expect(turnedOffText(['Scout', 'Tester'])).toBe('Turned off for Scout and Tester.');
    expect(turnedOffText(['Scout', 'Tester', 'Watchdog'])).toBe(
      'Turned off for Scout, Tester and Watchdog.',
    );
  });
});
