import { screen } from '@testing-library/react-native';
import { describe, expect, test } from 'vitest';
import { shownOn } from '../../src/design/palette';
import { textStyles } from '../../src/design/text';
import { renderApp } from './render-app';

// What the catalogue shows of the design system (adr-016), checked over the whole catalogue so a new entry is held to
// it as soon as it is shown there.

const renderCatalogue = () => renderApp({ initialUrl: '/dev/catalogue' });

describe('the catalogue', () => {
  test('shows a disabled control as disabled', async () => {
    await renderCatalogue();

    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  });

  test('keeps a code field one control under its label, enabled or not', async () => {
    //* When
    await renderCatalogue();

    //* Then
    expect(screen.getByLabelText('Being checked')).toBeDisabled();
    expect(screen.getByLabelText('Complete')).toHaveDisplayValue('418302');
  });

  test('shows every text style and every member with a contrast target', async () => {
    await renderCatalogue();

    for (const name of Object.keys(textStyles)) {
      expect(screen.getByText(name)).toBeOnTheScreen();
    }
    for (const { member } of shownOn) {
      expect(screen.getByText(member)).toBeOnTheScreen();
    }
  });
});
