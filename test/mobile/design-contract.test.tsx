import { screen, within } from '@testing-library/react-native';
import { describe, expect, test } from 'vitest';
import { shownOn } from '../../src/design/palette';
import { textStyles } from '../../src/design/text';
import { renderApp } from './render-app';

// The accessibility contract every shared control keeps (adr-016 decision 6), checked over the whole catalogue so a
// new control is held to it as soon as it is shown there.

const renderCatalogue = () => renderApp({ initialUrl: '/dev/catalogue' });

describe('the catalogue', () => {
  test('gives every pressable a role, a name and a disabled state', async () => {
    //* Given
    await renderCatalogue();

    //* When
    // A Pressable renders a host view with onClick, so this finds every pressable, including one with no role, which a
    // role query would miss. Props are read because no matcher asserts "has some role" or "declares a disabled state".
    const pressables = screen.root?.queryAll((node) => node.props.onClick !== undefined) ?? [];

    //* Then
    // Guards against the selector matching nothing.
    expect(pressables.length).toBeGreaterThan(0);
    for (const pressable of pressables) {
      expect(pressable.props.role).toBeTruthy();
      expect(pressable).toHaveAccessibleName(/\S/);
      expect(typeof pressable.props.accessibilityState?.disabled).toBe('boolean');
    }
  });

  test('shows a disabled control as disabled', async () => {
    await renderCatalogue();

    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  });

  test('marks the selected row as a checked radio', async () => {
    await renderCatalogue();

    expect(screen.getByRole('radio', { name: 'Selectrica, Workspace' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Personal, Workspace' })).not.toBeChecked();
  });

  test('carries a text field error in its name', async () => {
    await renderCatalogue();

    expect(
      screen.getByLabelText('Code, That code is not right. Check it and try again.'),
    ).toBeOnTheScreen();
  });

  test('speaks an error message as an alert', async () => {
    await renderCatalogue();

    // The message is no accessibility element of its own, so its action stays reachable; the role sits on its box.
    const alerts = screen.root?.queryAll((node) => node.props.role === 'alert') ?? [];
    expect(alerts).toHaveLength(1);
    expect(within(alerts[0]).getByText('The server cannot be reached.')).toBeOnTheScreen();
  });

  test('shows every text style and every shownOn swatch', async () => {
    await renderCatalogue();

    for (const name of Object.keys(textStyles)) {
      expect(screen.getByText(name)).toBeOnTheScreen();
    }
    for (const { member, on } of shownOn) {
      for (const surface of on) {
        expect(screen.getByLabelText(`${member} on ${surface}`)).toBeOnTheScreen();
      }
    }
  });
});
