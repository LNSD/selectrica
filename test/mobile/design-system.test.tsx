/** @module-tag integration */
import { act, screen, userEvent } from '@testing-library/react-native';
import { useState } from 'react';
import { Animated } from 'react-native';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Waiting } from '../../src/design/busy';
import { Button } from '../../src/design/button';
import { Text } from '../../src/design/text';
import { renderApp } from './render-app';

// The busy button of adr-016 decisions 6 and 13, which every action of the journey uses.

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
  test('keeps its label until the short delay, then shows its task text', async () => {
    //* Given
    await renderSendCode(() => {});
    await userEvent.press(screen.getByRole('button', { name: 'Send code' }));

    //* When
    await act(() => vi.advanceTimersByTimeAsync(900));
    const early = screen.getByRole('button', { name: 'Send code' });
    await act(() => vi.advanceTimersByTimeAsync(200));

    //* Then
    expect(early).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sending code' })).toBeOnTheScreen();
  });

  test('ignores a second tap', async () => {
    //* Given
    const onSend = vi.fn();
    await renderSendCode(onSend);
    await userEvent.press(screen.getByRole('button', { name: 'Send code' }));

    //* When
    await userEvent.press(screen.getByRole('button', { name: 'Send code' }));

    //* Then
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});

describe('the busy ring', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const renderWaiting = () =>
    renderApp({
      initialUrl: '/fixtures/waiting',
      routes: { 'fixtures/waiting': () => <Waiting mode="area" text="Loading agents" /> },
    });

  test('turns while a person waits', async () => {
    //* Given
    const loop = vi.spyOn(Animated, 'loop');

    //* When
    await renderWaiting();

    //* Then
    expect(loop).toHaveBeenCalledTimes(1);
  });

  test('stands still when the device journey asks for it', async () => {
    //* Given
    vi.stubEnv('EXPO_PUBLIC_STILL_BUSY_RING', '1');
    const loop = vi.spyOn(Animated, 'loop');

    //* When
    await renderWaiting();

    //* Then
    expect(loop).not.toHaveBeenCalled();
  });

  test('turns in a release build whatever the flag', async () => {
    //* Given
    vi.stubGlobal('__DEV__', false);
    vi.stubEnv('EXPO_PUBLIC_STILL_BUSY_RING', '1');
    const loop = vi.spyOn(Animated, 'loop');

    //* When
    await renderWaiting();

    //* Then
    expect(loop).toHaveBeenCalledTimes(1);
  });
});

describe('Text', () => {
  test('draws only in a colour held to a text target', () => {
    // @ts-expect-error A status colour is held only to the non-text target, so it is never text (adr-016 decision 3).
    expect(<Text color="failed">Failed</Text>).toBeDefined();
  });
});
