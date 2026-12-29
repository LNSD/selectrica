/** @module-tag integration */
import { screen, userEvent } from '@testing-library/react-native';
import { describe, expect, test } from 'vitest';
import { shownOn } from '../../src/design/palette';
import { textStyleNames } from '../../src/design/text';
import { renderApp } from './render-app';

// What the catalogue shows of the design system (adr-016), checked over the whole catalogue so a new entry is held to
// it as soon as it is shown there.

const renderCatalogue = () => renderApp({ initialUrl: '/dev/catalogue' });

describe('the catalogue', () => {
  test('shows a disabled control as disabled', async () => {
    await renderCatalogue();

    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  });

  test('moves a choice of three to the one pressed, and leaves the others unchecked', async () => {
    await renderCatalogue();
    const chosen = () =>
      ['All 7', 'Active 5', 'Paused 2'].filter(
        (name) => screen.getByRole('radio', { name }).props.accessibilityState?.checked === true,
      );
    expect(chosen()).toEqual(['All 7']);

    await userEvent.press(screen.getByRole('radio', { name: 'Paused 2' }));
    expect(chosen()).toEqual(['Paused 2']);
  });

  test('checks one mode card at a time, the one pressed', async () => {
    //* Given
    await renderCatalogue();
    const checked = () =>
      ['System', 'Light', 'Dark'].filter(
        (name) => screen.getByRole('radio', { name }).props.accessibilityState?.checked === true,
      );
    expect(checked()).toEqual(['System']);

    //* When
    await userEvent.press(screen.getByRole('radio', { name: 'Dark' }));

    //* Then
    expect(checked()).toEqual(['Dark']);
  });

  test('checks one key in each column of the themes, and moves only the one pressed', async () => {
    //* Given
    await renderCatalogue();
    const checked = (side: string) =>
      ['Selectric', 'Heather', 'Lagoon', 'Clay'].filter(
        (name) =>
          screen.getByRole('radio', { name: `${name}, ${side}` }).props.accessibilityState
            ?.checked === true,
      );
    expect([checked('light'), checked('dark')]).toEqual([['Selectric'], ['Selectric']]);

    //* When
    await userEvent.press(screen.getByRole('radio', { name: 'Clay, dark' }));

    //* Then
    expect([checked('light'), checked('dark')]).toEqual([['Selectric'], ['Clay']]);
  });

  test('checks one bar card at a time, the one pressed', async () => {
    //* Given
    await renderCatalogue();
    const checked = () =>
      ['Floating', 'Material'].filter(
        (name) => screen.getByRole('radio', { name }).props.accessibilityState?.checked === true,
      );
    expect(checked()).toEqual(['Floating']);

    //* When
    await userEvent.press(screen.getByRole('radio', { name: 'Material' }));

    //* Then
    expect(checked()).toEqual(['Material']);
  });

  test('keeps a code field one control under its label, enabled or not', async () => {
    //* When
    await renderCatalogue();

    //* Then
    expect(screen.getByLabelText('Being checked')).toBeDisabled();
    expect(screen.getByLabelText('Complete')).toHaveDisplayValue('418302');
  });

  test('keeps a reference field one control under its label, enabled or not', async () => {
    //* When
    await renderCatalogue();

    //* Then
    expect(screen.getByLabelText('Empty message')).toBeEnabled();
    expect(screen.getByLabelText('Disabled message')).toBeDisabled();
  });

  test('marks the side of a two-way choice that is shown, and moves the mark with a tap', async () => {
    //* Given
    const side = (name: string) => screen.getByRole('radio', { name });
    await renderCatalogue();
    expect(side('Emailed code')).toBeChecked();
    expect(side('Access token')).not.toBeChecked();

    //* When
    await userEvent.press(side('Access token'));

    //* Then
    expect(side('Access token')).toBeChecked();
    expect(side('Emailed code')).not.toBeChecked();
  });

  test('names an action shown as an underlined word as a button', async () => {
    await renderCatalogue();

    expect(screen.getByRole('button', { name: 'Change' })).toBeEnabled();
  });

  test('shows an action that has to wait as a disabled button', async () => {
    await renderCatalogue();

    expect(screen.getByRole('button', { name: 'Send again in 0:42' })).toBeDisabled();
  });

  test('asks with a heading, its words and both answers as buttons, and closes on either', async () => {
    //* Given
    await renderCatalogue();
    const heading = () => screen.queryByRole('heading', { name: 'Sign out?' });
    expect(heading()).not.toBeOnTheScreen();

    for (const answer of ['Sign out of the catalogue', 'Cancel']) {
      //* When
      await userEvent.press(screen.getByRole('button', { name: 'Ask to sign out' }));
      expect(heading()).toBeOnTheScreen();
      expect(screen.getByText('This removes your account from this phone.')).toBeOnTheScreen();
      await userEvent.press(screen.getByRole('button', { name: answer }));

      //* Then
      expect(heading()).not.toBeOnTheScreen();
    }
  });

  test('shows every text style and every member with a contrast target', async () => {
    await renderCatalogue();

    for (const name of textStyleNames) {
      expect(screen.getByText(name)).toBeOnTheScreen();
    }
    for (const { member } of shownOn) {
      expect(screen.getByText(member)).toBeOnTheScreen();
    }
  });
});
