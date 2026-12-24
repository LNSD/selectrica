/** @module-tag integration */
import { faker } from '@faker-js/faker/locale/en';
import { screen, userEvent } from '@testing-library/react-native';
import { Effect, Layer } from 'effect';
import type { ReactNode } from 'react';
import { describe, expect, test, vi } from 'vitest';
import InboxScreen, { Inbox, InboxProvider } from './fixtures/inbox';
import { renderApp } from './render-app';

vi.mock('./fixtures/greeting', () => ({ greeting: () => 'Hello, tester' }));

const inboxWith = (unread: ReadonlyArray<string>) =>
  Layer.succeed(Inbox, { unread: Effect.succeed(unread) });

const withInbox =
  (unread: ReadonlyArray<string>) =>
  ({ children }: { readonly children: ReactNode }) => (
    <InboxProvider layer={inboxWith(unread)}>{children}</InboxProvider>
  );

const unreadKeys = (count: number) =>
  faker.helpers.multiple(() => `SEL-${faker.number.int({ min: 1, max: 9999 })}`, { count });

const renderInbox = (unread: ReadonlyArray<string>) =>
  renderApp({
    initialUrl: '/fixtures/inbox',
    routes: { 'fixtures/inbox': InboxScreen },
    wrapper: withInbox(unread),
  });

describe('a screen with a stubbed service', () => {
  test('shows the unread count from the stub layer', async () => {
    await renderInbox(unreadKeys(2));
    expect(await screen.findByText('2 unread')).toBeOnTheScreen();
  });

  test('marking all read clears the count and disables the control', async () => {
    await renderInbox(unreadKeys(2));
    expect(await screen.findByText('2 unread')).toBeOnTheScreen();
    const markAllRead = screen.getByRole('button', { name: 'Mark all read' });
    expect(markAllRead).toBeEnabled();

    await userEvent.press(markAllRead);

    expect(await screen.findByText('All read')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Mark all read' })).toBeDisabled();
  });
});

describe('a module replaced with vi.mock', () => {
  test('the route shows the mocked greeting', async () => {
    await renderInbox([]);
    expect(screen.getByRole('heading', { name: 'Hello, tester' })).toBeOnTheScreen();
  });
});
