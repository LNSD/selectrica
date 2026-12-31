/** @module-tag e2e */
// The Maestro journeys of test/android/ on this run's emulator and debug build: the app opens on setup, and the design
// system's catalogue opens from there and shows every section, in each appearance, and its Foundations in every theme.
// Each starts from a fresh install's state, so one can run alone. The screenshots are kept for a person to look at; only their names are checked here.
import { describe, expect } from 'vitest';
import { it, journeyTimeout } from './maestro';

/** The screenshots the catalogue flow takes, after the name of its appearance: by number, then by name. */
const sections = [
  '1-foundations',
  '2-buttons',
  '3-text-fields',
  '4-code-field',
  '4-reference-field',
  '5-message-field',
  '5-message-items',
  '5-rows',
  '6-squad-members',
  '7-statuses',
  '8-reference-limits',
  '8-references',
  '8-state-marks',
  '9-steps',
  '10-day-bars',
  '11-history',
  '12-history-long-words',
  '13-messages',
  '14-request-record',
  '15-toasts',
  '16-waiting-and-dates',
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

  it('catalogue-themes: shows the Foundations of the catalogue in every theme and mode', {
    timeout: journeyTimeout('catalogue-themes'),
    tags: 'catalogue',
  }, async ({ runJourney }) => {
    //* When
    const screenshots = await runJourney({ flow: 'catalogue-themes' });

    //* Then
    expect(screenshots).toEqual(
      [1, 2, 3, 4].flatMap((theme) =>
        ['Dark', 'Light'].flatMap((mode) =>
          ['1-text', '2-states'].map((part) => `theme-${theme}-${mode}-${part}.png`),
        ),
      ),
    );
  });
});
