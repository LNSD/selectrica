import { fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { describe, expect, test, vi } from 'vitest';
import { LiveIndication } from '../../src/app/request-state/live-indication';
import type { LiveState } from '../../src/client/live';
import { renderApp } from './render-app';

const renderLive = (live: LiveState, onReconnectNow = () => {}) =>
  renderApp({
    initialUrl: '/fixtures/live',
    routes: {
      'fixtures/live': () => <LiveIndication live={live} onReconnectNow={onReconnectNow} />,
    },
  });

describe('the live-connection indication', () => {
  test('tells connecting in text', async () => {
    await renderLive({ state: 'connecting' });
    expect(screen.getByText('Live updates: connecting…')).toBeOnTheScreen();
  });

  test('announces the paused state to the screen reader (NFR-003)', async () => {
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderLive({ state: 'paused' });
    await vi.waitFor(() =>
      expect(announce).toHaveBeenCalledWith('Live updates: paused. Reconnecting…'),
    );
    announce.mockRestore();
  });

  test('tells each running state in text', async () => {
    await renderLive({ state: 'running' });
    expect(screen.getByText('Live updates: on')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Reconnect now' })).toBeNull();
  });

  test('offers reconnect now while paused (FR-053)', async () => {
    const onReconnectNow = vi.fn();
    await renderLive({ state: 'paused' }, onReconnectNow);
    expect(screen.getByText('Live updates: paused. Reconnecting…')).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Reconnect now' }));
    expect(onReconnectNow).toHaveBeenCalledTimes(1);
  });

  test('tells a stop with its reason and no reconnect now', async () => {
    await renderLive({ state: 'stopped', reason: 'not-available-in-workspace' });
    expect(
      screen.getByText(
        'Live updates are not available to you in this workspace. Nothing you can do in the app will fix this.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Reconnect now' })).toBeNull();
  });
});
