import { act, screen, userEvent } from '@testing-library/react-native';
import { useState } from 'react';
import { AccessibilityInfo, DeviceEventEmitter } from 'react-native';
import { describe, expect, test, vi } from 'vitest';
import { Button } from '../../src/design/button';
import { floored, Text } from '../../src/design/text';
import { useTheme } from '../../src/design/theme';
import { renderApp } from './render-app';

// The busy button of adr-016 decisions 6 and 13, which every action of the journey uses, and Label large's floor.

const SendCode = ({ onSend }: { readonly onSend: () => void }) => {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      kind="primary"
      label="Send code"
      taskText="Sending code"
      busy={busy}
      onPress={() => {
        onSend();
        setBusy(true);
      }}
    />
  );
};

const renderSendCode = (onSend: () => void) =>
  renderApp({
    initialUrl: '/fixtures/send',
    routes: { 'fixtures/send': () => <SendCode onSend={onSend} /> },
  });

describe('a busy button', () => {
  test('keeps its label until the short delay, then shows and speaks its task text once', async () => {
    //* Given
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderSendCode(() => {});
    await userEvent.press(screen.getByRole('button', { name: 'Send code' }));

    //* When
    await act(() => vi.advanceTimersByTimeAsync(900));
    const early = screen.getByRole('button', { name: 'Send code' });
    await act(() => vi.advanceTimersByTimeAsync(200));

    //* Then
    expect(early).toBeBusy();
    expect(screen.getByRole('button', { name: 'Sending code' })).toBeOnTheScreen();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(announce.mock.calls).toEqual([['Send code, busy, Sending code']]);
    announce.mockRestore();
  });

  test('ignores a second tap and speaks its busy state again', async () => {
    //* Given
    const onSend = vi.fn();
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderSendCode(onSend);
    await userEvent.press(screen.getByRole('button', { name: 'Send code' }));

    //* When
    await userEvent.press(screen.getByRole('button', { name: 'Send code' }));

    //* Then
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Send code, busy');
    announce.mockRestore();
  });
});

describe('Label large', () => {
  test.each([
    [0.85, 19],
    [1, 19],
  ])('is drawn at 19 at text scale %s', (scale, drawn) => {
    expect(floored('labelLarge', scale).fontSize * scale).toBeCloseTo(drawn);
  });

  test('grows with the text size above the default', () => {
    expect(floored('labelLarge', 2).fontSize * 2).toBe(38);
  });
});

const ShownMode = () => {
  const { mode, colors } = useTheme();
  return <Text>{`Mode ${mode} ${colors.textSecondary}`}</Text>;
};

describe('the theme', () => {
  test("follows the phone's contrast setting without a restart", async () => {
    //* Given
    await renderApp({ initialUrl: '/fixtures/mode', routes: { 'fixtures/mode': ShownMode } });
    const before = screen.getByText(/^Mode /).props.children;

    //* When
    await act(async () => {
      DeviceEventEmitter.emit('highTextContrastDidChange', true);
    });
    const raised = screen.getByText(/^Mode /).props.children;
    await act(async () => {
      DeviceEventEmitter.emit('highTextContrastDidChange', false);
    });

    //* Then
    expect([before, raised, screen.getByText(/^Mode /).props.children]).toEqual([
      'Mode L #64636e',
      'Mode LH #4f4e57',
      'Mode L #64636e',
    ]);
  });
});

describe('Text', () => {
  test('draws only in a colour held to a text target', () => {
    // @ts-expect-error A status colour is held only to the non-text target, so it is never text (adr-016 decision 3).
    expect(<Text color="failed">Failed</Text>).toBeDefined();
  });
});
