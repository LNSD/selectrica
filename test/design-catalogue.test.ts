/** @module-tag integration */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// A component in src/design/ is either shown in the catalogue or exempt here with the reason it is not. Shown means
// the catalogue imports from its file, so a file that draws nothing itself, such as a provider, is exempt.

const exempt: { readonly [file: string]: string } = {
  control: 'the primitive under every control; each control that uses it is shown',
  'option-card': 'the card under the mode and bar cards, which are both shown',
  theme: 'the provider every component reads its colours from; it draws nothing itself',
  'code-lines':
    'fills a screen and scrolls both ways by itself, which it cannot do inside the catalogue',
  'line-box': 'holds the symbol beside a line of text in the rows and messages that are shown',
  'quotable-text':
    'draws nothing itself; it adds an action to the menu Android shows over a selection',
  'room-for':
    'draws nothing itself; it keeps the height of words that may change in a row that is shown',
  icon: 'drawn only inside the buttons, rows and statuses that are shown',
};

const design = new URL('../src/design/', import.meta.url);
const catalogue = readFileSync(new URL('../src/app/dev/catalogue.tsx', import.meta.url), 'utf8');
const components = readdirSync(design)
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => file.replace(/\.tsx$/, ''));

describe('the catalogue', () => {
  test.each(components)('shows %s or exempts it with a reason', (component) => {
    const shown = catalogue.includes(`from '../../design/${component}'`);
    expect(shown || component in exempt).toBe(true);
  });

  test('exempts only components that exist', () => {
    for (const component of Object.keys(exempt)) {
      expect(components).toContain(component);
    }
  });
});
