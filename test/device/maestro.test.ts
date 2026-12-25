/** @module-tag e2e */
// The Maestro journeys of test/android/ on this run's emulator and debug build: the app opens on setup, and the design
// system's catalogue opens from there and shows every section, in each appearance. Each starts from a fresh install's
// state, so one can run alone. The screenshots are kept for a person to look at; only their names are checked here.
import { describe, expect } from 'vitest';
import { it, journeyTimeout } from './maestro';

/** The screenshots the catalogue flow takes, in order, after the name of its appearance. */
const sections = [
  '1-foundations',
  '2-buttons',
  '3-text-fields',
  '4-code-field',
  '5-rows',
  '6-statuses',
  '7-steps',
  '8-day-bars',
  '9-history',
  '10-history-long-words',
  '11-messages',
  '12-request-record',
  '13-toasts',
  '14-waiting-and-dates',
];

// The word before the colon is the ID that `--scenario` selects by, so each title is a literal.
describe('the app on a fresh install', () => {
  it('home: opens on setup after a cold launch', {
    timeout: journeyTimeout('home'),
    tags: ['functional', 'smoke'],
  }, async ({ runJourney }) => {
    //* When
    const screenshots = await runJourney({ flow: 'home' });

    //* Then
    expect(screenshots).toEqual(['home.png']);
  });

  it('catalogue-light: shows every section of the catalogue in the light appearance', {
    timeout: journeyTimeout('catalogue'),
    tags: 'catalogue',
  }, async ({ runJourney }) => {
    //* When
    const screenshots = await runJourney({ flow: 'catalogue', appearance: 'light' });

    //* Then
    expect(screenshots).toEqual(sections.map((section) => `light-${section}.png`));
  });

  it('catalogue-dark: shows every section of the catalogue in the dark appearance', {
    timeout: journeyTimeout('catalogue'),
    tags: 'catalogue',
  }, async ({ runJourney }) => {
    //* When
    const screenshots = await runJourney({ flow: 'catalogue', appearance: 'dark' });

    //* Then
    expect(screenshots).toEqual(sections.map((section) => `dark-${section}.png`));
  });
});
