/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { UrlParams } from 'effect/http';
import { AppState } from 'react-native';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import {
  afterReplyText,
  backToChatsLabel,
  chatGoneText,
  earlierTexts,
  messageLabel,
  messagesTexts,
  newerTexts,
  noChats,
  noMessages,
  notAvailable,
  notStoppedText,
  offlineStopText,
  offlineText,
  returnedText,
  sendingLine,
  showEarlierLabel,
  startText,
  stoppedText,
  stoppedUnknownText,
  stoppingText,
  workingText,
} from '../../src/app/chats/messages';
import { nothingSaved } from '../../src/app/connection/messages';
import { dateDelay } from '../../src/app/request-state/list-view';
import { type Answer, json, transportFailure } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { goTo, heading, inPlaces, menuLine, openSwitcher, press, routes, signOut } from './helpers';
import { navigation, openUrl } from './render-app';
import { signedIn, testAccount } from './signed-in';

// The conversations and one of them, over the app's own services. That the list opens at its end on a phone, and what
// Back, the network and a return to the app do there, are device checks.

const now = new Date(2026, 11, 21, 12, 0);
const phone = controlledPhone(now);
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

type Session = Readonly<Record<string, unknown>>;
const session = (id: string, minutes: number, over: Session = {}): Session => ({
  id,
  title: `About ${id}`,
  agent_id: 'scribe',
  status: 'active',
  unread_count: 0,
  last_message: { created_at: minutesAgo(minutes) },
  updated_at: minutesAgo(minutes),
  ...over,
});
/** Message `n` of a conversation, the person's when `n` is odd. */
const message = (chat: string, n: number, over: Session = {}): Session => ({
  id: `${chat}-${n}`,
  chat_session_id: chat,
  role: n % 2 === 0 ? 'assistant' : 'user',
  content: `${chat} message ${n}`,
  created_at: minutesAgo(200 - n),
  message_kind: 'message',
  ...over,
});
const messages = (chat: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, at) => message(chat, from + at));

const sessionsPath = '/api/chat/sessions';
const pageOf = (chat: string) => `${sessionsPath}/${chat}/messages/page`;
const readOf = (chat: string) => `${sessionsPath}/${chat}/read`;
const list = (...sessions: ReadonlyArray<Session>) =>
  phone.answer(sessionsPath, () => json(200, sessions));
const pageReply = (all: ReadonlyArray<Session>, most = 100): Answer => {
  return ({ urlParams }) => {
    const query = new URLSearchParams(UrlParams.toString(urlParams));
    const before = all.findIndex(({ id }) => id === query.get('before_id'));
    const upTo = before === -1 ? all.length : before;
    const size = Math.min(most, Number(query.get('limit')));
    const sent = all.slice(Math.max(0, upTo - size), upTo);
    const has_more = upTo > sent.length;
    const [first] = sent;
    return json(200, {
      messages: sent,
      limit: Number(query.get('limit')),
      has_more,
      ...(has_more ? { next_cursor: { created_at: first?.created_at, id: first?.id } } : {}),
    });
  };
};
/** What the server holds of a conversation. */
const conversation = (chat: string, all: ReadonlyArray<Session>) =>
  phone.answer(pageOf(chat), pageReply(all));

const count = (path: string) => phone.sent().filter((sent) => sent === path).length;
const chatRows = () =>
  screen
    .queryAllByRole('button', { name: /^(About|Conversation)\b/ })
    .map(({ props }) => props.accessibilityLabel as string);
/** The messages drawn, from the newest, as the list that opens at its end holds them. */
const shownMessages = (chat = '\\w+') =>
  screen.queryAllByText(new RegExp(`^${chat} message \\d+$`)).map(({ props }) => {
    const { children } = props;
    return Array.isArray(children) ? children.join('') : String(children);
  });
const numbers = (chat?: string) =>
  shownMessages(chat)
    .map((text) => Number(text.replace(/\D+/g, '')))
    .sort((a, b) => a - b);
const upTo = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, at) => from + at);
const back = () => act(async () => navigation.goBack());
/** Moves the app for the services and for the screens, which listen to React Native themselves. The test spies on that. */
const moveApp = async (to: 'background' | 'active') => {
  await act(async () => {
    for (const [, listener] of vi.mocked(AppState.addEventListener).mock.calls) listener(to);
  });
  await phone.app(to);
};
const start = async (at = '/') => {
  await phone.start(at);
  // The lists load, and once more after live updates are accepted.
  await phone.pass('3 seconds');
};
const openChat = async (chat: string) => {
  await press(new RegExp(`^About ${chat}\\b`));
  await phone.pass('1 second');
};

beforeEach(async () => {
  await signedIn();
  phone.answer('/api/workspaces', () =>
    json(200, [
      { id: 'a', name: 'Acme', slug: 'acme' },
      { id: 'b', name: 'Beta', slug: 'beta' },
    ]),
  );
  phone.answer('/api/agents', () =>
    json(200, [{ id: 'scribe', name: 'Scribe', status: 'idle', runtime_bound: true }]),
  );
  list(session('one', 5, { unread_count: 2 }), session('two', 90));
  conversation('one', messages('one', 1, 4));
  conversation('two', messages('two', 1, 2));
});
afterEach(() => phone.reset());

describe('the conversations', () => {
  test('are listed by their last activity, each with its agent, time and what is unread, archived ones left out', async () => {
    list(
      session('pinned', 90, { updated_at: minutesAgo(0) }),
      session('gone', 1, { status: 'archived', unread_count: 4 }),
      session('one', 5, { unread_count: 2 }),
      session('old', 60 * 24 * 3, { agent_id: 'unknown', title: '' }),
    );
    await start();
    expect(chatRows()).toEqual([
      expect.stringMatching(/^About one, 2 unread, Scribe, 11:55/),
      expect.stringMatching(/^About pinned, Scribe, 10:30/),
      expect.stringMatching(/^Conversation, Agent, (18 Dec|Dec 18)$/),
    ]);
    expect(heading()).toEqual(['Acme', 'Chats', '2 unread · 3 conversations']);
  });

  test('count what is unread on their place in the bar, with no request of its own', async () => {
    list(session('one', 5, { unread_count: 2 }), session('two', 9, { unread_count: 3 }));
    await start('/workspace/autopilots');
    const asked = count(sessionsPath);
    expect(within(inPlaces('Chats, 5 unread')).getByText('5')).toBeOnTheScreen();
    expect(await menuLine(/^Chats/)).toBe('Chats, 5 unread · 2 conversations');
    expect(count(sessionsPath)).toBe(asked);
  });

  test('lose the mark of one read in the browser, with nothing tapped', async () => {
    await start();
    list(session('one', 5), session('two', 90));
    await phone.event('chat:session_read', { chat_session_id: 'one' });
    await phone.pass('10 seconds');
    expect(chatRows()[0]).toMatch(/^About one, Scribe, 11:55/);
    expect(inPlaces('Chats')).toBeOnTheScreen();
  });

  test('follow a new reply, whose conversation goes first', async () => {
    await start();
    list(session('two', 0, { unread_count: 1 }), session('one', 5, { unread_count: 2 }));
    await phone.event('chat:done', { chat_session_id: 'two' });
    await phone.pass('10 seconds');
    expect(chatRows()[0]).toMatch(/^About two, 1 unread, /);
    expect(inPlaces('Chats, 3 unread')).toBeOnTheScreen();
  });

  test('of another workspace are never shown for the one chosen, also from a reply that comes late', async () => {
    //* Given
    const inside = (id: string | undefined) =>
      id === 'b' ? [session('beta', 1, { unread_count: 7 })] : [session('one', 5)];
    phone.answer(sessionsPath, ({ headers }) => json(200, inside(headers['x-workspace-id'])));
    await start();
    const held = phone.hold(sessionsPath);
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('5 seconds');
    await act(() => held.asked);
    phone.answer(sessionsPath, ({ headers }) => json(200, inside(headers['x-workspace-id'])));

    //* When
    await openSwitcher();
    await press(/^Beta/);
    await phone.pass('3 seconds');
    await held.release(() => json(200, [session('late', 0, { unread_count: 9 })]));
    await phone.pass('3 seconds');

    //* Then
    expect(chatRows()).toEqual([expect.stringMatching(/^About beta, 7 unread/)]);
    expect(inPlaces('Chats, 7 unread')).toBeOnTheScreen();
  });

  test('of a workspace left are never shown for one whose own do not load, and are there on return', async () => {
    //* Given
    phone.answer(sessionsPath, ({ headers }) =>
      headers['x-workspace-id'] === 'b'
        ? json(503, {})
        : json(200, [session('one', 5, { unread_count: 2 })]),
    );
    await start();
    expect(inPlaces('Chats, 2 unread')).toBeOnTheScreen();

    //* When
    await openSwitcher();
    await press(/^Beta/);
    await phone.pass('10 seconds');

    //* Then
    expect(heading()[0]).toBe('Beta');
    expect(chatRows()).toEqual([]);
    expect(inPlaces('Chats')).toBeOnTheScreen();
    await phone.disconnect();
    await openSwitcher();
    await press(/^Acme/);
    await phone.pass('10 seconds');
    expect(chatRows()).toEqual([expect.stringMatching(/^About one, 2 unread/)]);
  });

  test('say that they load, then that there are none', async () => {
    const held = phone.hold(sessionsPath);
    await phone.start();
    await act(() => held.asked);
    await phone.pass('1 second');
    expect(screen.getByText('Loading conversations')).toBeOnTheScreen();
    await held.release(() => json(200, []));
    await phone.pass('1 second');
    expect(screen.getByText(noChats.body)).toBeOnTheScreen();
  });

  test('that could not be loaded are loaded on a tap', async () => {
    phone.answer(sessionsPath, () => json(503, {}));
    await start();
    await phone.pass('20 seconds');
    expect(chatRows()).toEqual([]);
    expect(screen.queryByText(noChats.body)).not.toBeOnTheScreen();
    list(session('one', 5));
    await userEvent.press(screen.getAllByRole('button', { name: 'Try again' })[0]);
    await phone.pass('1 second');
    expect(chatRows()).toHaveLength(1);
  });

  test('that the server refuses say so, with none counted', async () => {
    await start();
    phone.answer(sessionsPath, () => json(403, { error: 'forbidden' }));
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('10 seconds');
    expect(screen.getByText(notAvailable.body)).toBeOnTheScreen();
    expect(chatRows()).toEqual([]);
    expect(inPlaces('Chats')).toBeOnTheScreen();
  });

  test('are drawn fifty at a time', async () => {
    list(...Array.from({ length: 60 }, (_, at) => session(`n${at}`, at)));
    await start();
    expect(chatRows()).toHaveLength(50);
    await press('Show older conversations');
    expect(chatRows()).toHaveLength(60);
  });

  test('stay readable offline and say when they loaded, and are on the phone in no other form', async () => {
    await start();
    await openChat('one');
    await back();
    await phone.disconnect();
    await phone.pass(dateDelay);
    await phone.pass('10 seconds');
    expect(chatRows()).toHaveLength(2);
    expect(screen.getByText(/^Saved \d\d:\d\d/)).toBeOnTheScreen();
    const stored = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(JSON.stringify(stored)).not.toMatch(/About one|one message/);
  });

  test('are not there after a start offline, which says so, and load by themselves once connected', async () => {
    //* Given
    await start();
    expect(chatRows()).toHaveLength(2);
    await phone.stop();

    //* When
    await phone.disconnect();
    await start();
    await phone.network('none');
    await phone.pass('1 minute');

    //* Then
    expect(chatRows()).toEqual([]);
    expect(screen.getByText(nothingSaved.title)).toBeOnTheScreen();
    expect(screen.queryByText(noChats.body)).not.toBeOnTheScreen();
    phone.reconnect();
    await phone.network('wifi');
    await phone.pass('1 minute');
    expect(chatRows()).toHaveLength(2);
  });
});

describe('a conversation', () => {
  test('opens over Chats with its messages, who wrote each and when, and Back leads to the list', async () => {
    await start();
    await openChat('one');
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
    expect(screen.queryByTestId('places-bar')).toBeNull();
    expect(screen.getByRole('heading', { name: 'About one' })).toBeOnTheScreen();
    expect(shownMessages()).toHaveLength(4);
    expect(screen.getAllByText(/^You · /)).toHaveLength(2);
    expect(screen.getAllByText(/^Scribe · /)).toHaveLength(2);
    expect(screen.getByText(startText)).toBeOnTheScreen();
    await back();
    expect(routes()).toEqual(['Places:Chats']);
  });

  test('once open is marked read on the server, and loses its mark and its count', async () => {
    await start();
    expect(inPlaces('Chats, 2 unread')).toBeOnTheScreen();
    await openChat('one');
    expect(count(readOf('one'))).toBe(1);
    expect(count(readOf('two'))).toBe(0);
    await back();
    expect(chatRows()[0]).toMatch(/^About one, Scribe, 11:55/);
    expect(inPlaces('Chats')).toBeOnTheScreen();
  });

  test('keeps its mark cleared when a list asked for before comes after', async () => {
    await start();
    const held = phone.hold(sessionsPath);
    await phone.event('chat:done', { chat_session_id: 'two' });
    await phone.pass('5 seconds');
    await act(() => held.asked);
    await openChat('one');
    await held.release(() => json(200, [session('one', 5, { unread_count: 2 })]));
    await phone.pass('1 second');
    await back();
    expect(chatRows()[0]).toMatch(/^About one, Scribe, 11:55/);
  });

  test('is not marked read while its messages have not loaded', async () => {
    phone.answer(pageOf('one'), () => json(503, {}));
    await start();
    await openChat('one');
    await phone.pass('20 seconds');
    expect(count(readOf('one'))).toBe(0);
    expect(screen.getByText(messagesTexts.notLoaded)).toBeOnTheScreen();
    conversation('one', messages('one', 1, 4));
    await userEvent.press(screen.getAllByRole('button', { name: 'Try again' })[0]);
    await phone.pass('1 second');
    expect(numbers()).toEqual(upTo(1, 4));
    expect(count(readOf('one'))).toBe(1);
  });

  test('that the server did not mark read is marked again only after its next load', async () => {
    phone.answer(readOf('one'), () => json(503, {}));
    await start();
    await openChat('one');
    await phone.pass('20 seconds');
    expect(count(readOf('one'))).toBe(1);
    phone.answer(readOf('one'), () => json(200, {}));
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('10 seconds');
    expect(count(readOf('one'))).toBe(2);
    await back();
    expect(inPlaces('Chats')).toBeOnTheScreen();
  });

  test('shows its newest messages first and those before them when asked, each once, also after a refresh', async () => {
    const some = (to: number) => phone.answer(pageOf('one'), pageReply(messages('one', 1, to), 3));
    some(7);
    await start();
    await openChat('one');
    expect(shownMessages()).toEqual(['one message 7', 'one message 6', 'one message 5']);
    await press(showEarlierLabel);
    await phone.pass('1 second');
    expect(numbers()).toEqual(upTo(2, 7));
    some(8);
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('10 seconds');
    expect(numbers()).toEqual(upTo(2, 8));
    await press(showEarlierLabel);
    await phone.pass('1 second');
    expect(numbers()).toEqual(upTo(1, 8));
    expect(screen.getByText(startText)).toBeOnTheScreen();
  });

  test('says when the messages before those shown do not load, which a tap then loads', async () => {
    const all = messages('one', 1, 4);
    phone.answer(pageOf('one'), (request) =>
      UrlParams.toString(request.urlParams).includes('before_id')
        ? json(503, {})
        : pageReply(all, 2)(request),
    );
    await start();
    await openChat('one');
    await press(showEarlierLabel);
    await phone.pass('20 seconds');
    expect(screen.getByText(earlierTexts.notLoaded)).toBeOnTheScreen();
    expect(numbers()).toEqual([3, 4]);
    phone.answer(pageOf('one'), pageReply(all, 2));
    await userEvent.press(screen.getAllByRole('button', { name: 'Try again' })[0]);
    await phone.pass('1 second');
    expect(numbers()).toEqual(upTo(1, 4));
  });

  test.each([
    ['a reply', 'chat:done'],
    ['what the server wrote for a stopped reply', 'task:cancelled'],
  ])('takes in %s while it is open, each message once, and is read again', async (_, event) => {
    await start();
    await openChat('one');
    const asked = count(sessionsPath);
    conversation('one', messages('one', 1, 6));
    await phone.event(event, { chat_session_id: 'one' });
    await phone.pass('10 seconds');
    expect(shownMessages()).toEqual(
      upTo(1, 6)
        .reverse()
        .map((n) => `one message ${n}`),
    );
    expect(count(readOf('one'))).toBe(2);
    expect(count(sessionsPath)).toBeGreaterThan(asked);
  });

  test.each([
    {
      away: 'the app is in the background',
      leave: () => moveApp('background'),
      come: () => moveApp('active'),
    },
    {
      away: 'another screen is over it',
      leave: () => act(async () => openUrl('/about')),
      come: back,
    },
  ])('with a reply that came while $away is read only on return', async ({ leave, come }) => {
    const listen = vi.spyOn(AppState, 'addEventListener');
    onTestFinished(() => listen.mockRestore());
    await start();
    await openChat('one');
    await leave();
    conversation('one', messages('one', 1, 6));
    const asked = count(pageOf('one'));
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('10 seconds');
    expect(count(pageOf('one'))).toBeGreaterThan(asked);
    expect(count(readOf('one'))).toBe(1);
    await come();
    await phone.pass('10 seconds');
    expect(count(readOf('one'))).toBe(2);
  });

  test('asks for nothing when another conversation changes', async () => {
    await start();
    await openChat('one');
    const asked = count(pageOf('one'));
    await phone.event('chat:done', { chat_session_id: 'two' });
    await phone.pass('10 seconds');
    expect(count(pageOf('one'))).toBe(asked);
    expect(shownMessages('two')).toEqual([]);
  });

  test('never shows the messages of one left while they loaded', async () => {
    const held = phone.hold(pageOf('one'));
    await start();
    await openChat('one');
    await act(() => held.asked);
    await back();
    await openChat('two');
    await held.release(pageReply(messages('one', 1, 4)));
    await phone.pass('1 second');
    expect(shownMessages()).toEqual(['two message 2', 'two message 1']);
    expect(screen.getByRole('heading', { name: 'About two' })).toBeOnTheScreen();
    expect(count(readOf('one'))).toBe(0);
  });

  test('stays readable offline with its age, also opened again, and is refreshed on return with none repeated', async () => {
    //* Given
    await start();
    await openChat('one');

    //* When
    await phone.disconnect();
    await phone.network('none');
    await phone.pass('1 minute');

    //* Then
    expect(numbers()).toEqual(upTo(1, 4));
    expect(screen.getByText(/^Saved \d\d:\d\d/)).toBeOnTheScreen();
    await back();
    await openChat('one');
    await phone.pass(dateDelay);
    expect(numbers()).toEqual(upTo(1, 4));
    expect(screen.getByText(/^Saved \d\d:\d\d/)).toBeOnTheScreen();

    //* When
    conversation('one', messages('one', 1, 6));
    phone.reconnect();
    await phone.network('wifi');
    await phone.pass('30 seconds');

    //* Then
    expect(shownMessages()).toEqual(
      upTo(1, 6)
        .reverse()
        .map((n) => `one message ${n}`),
    );
    expect(screen.queryByText(/^Saved \d\d:\d\d/)).not.toBeOnTheScreen();
  });

  test('is refreshed with the list when the app comes back to the front', async () => {
    await start();
    await openChat('one');
    await phone.app('background');
    await phone.pass('10 minutes');
    conversation('one', messages('one', 1, 6));
    const asked = count(sessionsPath);
    await phone.app('active');
    await phone.pass('10 seconds');
    expect(numbers()).toEqual(upTo(1, 6));
    expect(count(sessionsPath)).toBeGreaterThan(asked);
  });

  test('never loaded says so offline', async () => {
    await start();
    await phone.disconnect();
    await phone.network('none');
    await phone.pass('1 minute');
    await openChat('two');
    await phone.pass('1 minute');
    expect(screen.getByText(messagesTexts.notOnPhone)).toBeOnTheScreen();
    expect(shownMessages()).toEqual([]);
  });

  test('keeps what it shows when newer messages do not load', async () => {
    await start();
    await openChat('one');
    phone.answer(pageOf('one'), () => json(503, {}));
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('30 seconds');
    expect(numbers()).toEqual(upTo(1, 4));
    expect(screen.getByText(newerTexts.notLoaded)).toBeOnTheScreen();
  });

  test('with nothing written says so', async () => {
    conversation('one', []);
    await start();
    await openChat('one');
    expect(screen.getByText(noMessages)).toBeOnTheScreen();
  });

  test.each([403, 404])(
    'the server refuses with %i says so, shows none of it, and leads back to the list',
    async (status) => {
      await start();
      await openChat('one');
      phone.answer(pageOf('one'), () => json(status, { error: 'chat session not found' }));
      await phone.event('chat:done', { chat_session_id: 'one' });
      await phone.pass('10 seconds');
      expect(screen.getByText(chatGoneText)).toBeOnTheScreen();
      expect(shownMessages()).toEqual([]);
      await press(backToChatsLabel);
      expect(routes()).toEqual(['Places:Chats']);
    },
  );

  test('tells a reply that failed and a wakeup from what was written', async () => {
    conversation('one', [
      message('one', 1),
      message('one', 2, {
        content: 'raw text of an error',
        failure_reason: 'agent_error.provider_quota_limit',
      }),
      message('one', 3, { content: '', message_kind: 'wakeup' }),
    ]);
    await start();
    await openChat('one');
    expect(
      screen.getByText(
        'The agent could not finish this reply. The AI provider’s usage limit was reached.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/raw text/)).not.toBeOnTheScreen();
    expect(screen.getByText(/^A wakeup set the agent to work/)).toBeOnTheScreen();
    expect(screen.getAllByText(/^You · /)).toHaveLength(1);
  });

  test('opened by its link stands over Chats, and goes with a change of workspace', async () => {
    await start('/workspace/chats/one');
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
    expect(numbers()).toEqual(upTo(1, 4));
    phone.answer(pageOf('one'), () => json(404, { error: 'chat session not found' }));
    await openSwitcher();
    await press(/^Beta/);
    await phone.pass('3 seconds');
    await act(async () => openUrl('/workspace/chats/one'));
    await phone.pass('3 seconds');
    expect(shownMessages()).toEqual([]);
    expect(screen.getByText(chatGoneText)).toBeOnTheScreen();
  });

  test('is not there for the next account', async () => {
    //* Given
    await start('/workspace/chats/one');
    expect(numbers()).toEqual(upTo(1, 4));
    phone.answer('/api/tokens', () => json(401, {}));
    await act(async () => openUrl('/account'));
    await signOut();
    await phone.pass('5 seconds');

    //* When
    phone.answer('/api/me', () => json(200, { ...testAccount, id: 'account-2' }));
    const pages = phone.hold(pageOf('one'));
    const sessions = phone.hold(sessionsPath);
    await press('Multica Cloud, multica.ai');
    await userEvent.press(await screen.findByRole('radio', { name: 'Access token' }));
    await userEvent.type(await screen.findByLabelText('Personal access token'), 'mul_other');
    await press('Sign in');
    await act(() => sessions.asked);
    await phone.pass('1 second');

    //* Then
    expect(chatRows()).toEqual([]);
    await act(async () => openUrl('/workspace/chats/one'));
    await act(() => pages.asked);
    await phone.pass('1 second');
    expect(shownMessages()).toEqual([]);
    await sessions.release(() => json(200, []));
    await pages.release(() => json(404, {}));
    await phone.pass('1 second');
  });

  test('leaves a place tapped before it as it was', async () => {
    await start();
    await goTo(/^Team/);
    await goTo(/^Chats/);
    await openChat('one');
    await back();
    expect(routes()).toEqual(['Places:Chats']);
  });
});

const messagesOf = (chat: string) => `${sessionsPath}/${chat}/messages`;
const workOf = (chat: string) => `${sessionsPath}/${chat}/pending-task`;
/** The agent answers in a conversation, or has nothing to do there. */
const works = (chat: string, isWorking: boolean) =>
  phone.answer(workOf(chat), () =>
    json(200, { supports_queue: true, ...(isWorking ? { task_id: 't1', status: 'queued' } : {}) }),
  );
const field = () => screen.getByLabelText(messageLabel);
/** Types in the field, as its native input tells of it. */
const type = (text: string) =>
  fireEvent(field(), 'changeHtml', { nativeEvent: { value: `<html>\n<p>${text}</p>\n</html>` } });
const sendButton = () => screen.getByRole('button', { name: 'Send' });
const instruction = 'one message 5';
const reply = (id: string) => json(201, { message_id: id, message_created_at: minutesAgo(0) });
const mayNotBeSent = /^This message may not have been sent\. Check the conversation/;

describe('the message field of a conversation', () => {
  test('sends once on a double tap, and shows the message, the work and one reply, each once', async () => {
    //* Given
    await start();
    await openChat('one');
    expect(sendButton()).toBeDisabled();
    const held = phone.hold(messagesOf('one'));
    await type(instruction);

    //* When
    const send = sendButton();
    await act(async () => {
      fireEvent.press(send);
      fireEvent.press(send);
    });
    await act(() => held.asked);

    //* Then
    expect(screen.getByText(sendingLine)).toBeOnTheScreen();
    expect(sendButton()).toBeDisabled();

    //* When the server has it, and tells of it before it answers the send
    conversation('one', messages('one', 1, 5));
    works('one', true);
    await phone.event('task:queued', { chat_session_id: 'one' });
    await phone.event('chat:message', { chat_session_id: 'one' });
    await phone.pass('5 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.getByText(sendingLine)).toBeOnTheScreen();

    //* When
    await held.release(() => reply('one-5'));
    await phone.pass('100 millis');

    //* Then
    expect(screen.queryByText(sendingLine)).not.toBeOnTheScreen();
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.getByText(/^You · .* · Delivered$/)).toBeOnTheScreen();
    expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();
    await phone.pass('5 seconds');
    expect(numbers()).toEqual(upTo(1, 5));
    await type('Next');
    expect(sendButton()).toBeDisabled();
    expect(screen.getByText(afterReplyText)).toBeOnTheScreen();

    //* When
    conversation('one', messages('one', 1, 6));
    works('one', false);
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('5 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 6));
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();
    expect(sendButton()).toBeEnabled();
    expect(count(messagesOf('one'))).toBe(1);
  });

  test('keeps a message whose acknowledgement is lost, warns, and sends nothing on reconnect', async () => {
    //* Given
    await start();
    await openChat('one');
    const held = phone.hold(messagesOf('one'));
    await type(instruction);
    await press('Send');
    await act(() => held.asked);

    //* When
    await phone.disconnect();
    await held.release(transportFailure);
    await phone.pass('10 seconds');

    //* Then
    expect(screen.getByText(mayNotBeSent)).toBeOnTheScreen();
    expect(screen.queryByText(sendingLine)).not.toBeOnTheScreen();
    expect(sendButton()).toBeDisabled();
    expect(screen.getByText(offlineText)).toBeOnTheScreen();

    //* When
    conversation('one', messages('one', 1, 6));
    phone.reconnect();
    await phone.network('none');
    await phone.network('wifi');
    await phone.pass('2 minutes');

    //* Then
    expect(count(messagesOf('one'))).toBe(1);
    expect(numbers()).toEqual(upTo(1, 6));
    expect(screen.getByText(mayNotBeSent)).toBeOnTheScreen();
    expect(sendButton()).toBeEnabled();
  });

  test('says why the server refused a message, which can then be changed and sent', async () => {
    phone.answer(messagesOf('one'), () =>
      json(409, { error: 'the target needs a runtime', reason_code: 'agent_runtime_required' }),
    );
    await start();
    await openChat('one');
    await type('Run it');
    await press('Send');
    await phone.pass('3 seconds');
    expect(screen.getByText(/^Not sent\. The server did not accept it\./)).toBeOnTheScreen();
    expect(screen.queryByText(/runtime_required|the target/)).not.toBeOnTheScreen();
    phone.answer(messagesOf('one'), () => reply('one-5'));
    await press('Send');
    await phone.pass('100 millis');
    expect(screen.queryByText(/^Not sent/)).not.toBeOnTheScreen();
    expect(count(messagesOf('one'))).toBe(2);
  });

  test('keeps the text of each conversation while the app runs, and stores none of it', async () => {
    await start();
    await openChat('one');
    await type('Words for one');
    await back();
    await openChat('two');
    expect(sendButton()).toBeDisabled();
    await type('Words for two');
    await back();
    await openChat('one');
    expect(sendButton()).toBeEnabled();
    const sent = phone.hold(messagesOf('one'));
    await press('Send');
    await act(() => sent.asked);
    expect(screen.getByText('Words for one')).toBeOnTheScreen();
    expect(screen.queryByText('Words for two')).not.toBeOnTheScreen();
    await sent.release(() => reply('one-5'));
    const stored = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(JSON.stringify(stored)).not.toMatch(/Words for/);
  });

  test('holds the connection notice in place of the pill while offline, with Send off', async () => {
    await start();
    await openChat('one');
    await type('Unsent');
    expect(sendButton()).toBeEnabled();
    await phone.disconnect();
    await phone.network('none');
    await phone.pass('1 minute');
    expect(screen.getAllByTestId('connection-bar')).toHaveLength(1);
    expect(sendButton()).toBeDisabled();
    expect(screen.getByText(offlineText)).toBeOnTheScreen();
    phone.reconnect();
    await phone.network('wifi');
    await phone.pass('1 minute');
    expect(sendButton()).toBeEnabled();
    expect(count(messagesOf('one'))).toBe(0);
  });

  test('shows a reply by itself also while live updates do not run', async () => {
    await start();
    await openChat('one');
    phone.reconnect({ live: false });
    works('one', true);
    await phone.event('chat:message', { chat_session_id: 'one' });
    await phone.pass('2 seconds');
    expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();
    await phone.dropLive();
    await phone.pass('2 seconds');
    conversation('one', messages('one', 1, 6));
    works('one', false);
    await phone.pass('15 seconds');
    expect(numbers()).toEqual(upTo(1, 6));
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();
    const asked = count(pageOf('one'));
    await phone.pass('25 seconds');
    expect(count(pageOf('one'))).toBe(asked);
  });

  test('shows a reply that is saved while it checks on the work, with no live updates', async () => {
    //* Given
    await start();
    await openChat('one');
    phone.reconnect({ live: false });
    works('one', true);
    await phone.event('chat:message', { chat_session_id: 'one' });
    await phone.pass('2 seconds');
    await phone.dropLive();
    await phone.pass('2 seconds');
    expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();

    //* When the reply lands and ends the work just before the server tells of the work
    phone.answer(workOf('one'), () => {
      conversation('one', messages('one', 1, 6));
      return json(200, { supports_queue: true });
    });
    await phone.pass('15 seconds');

    //* Then
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();
    expect(numbers()).toEqual(upTo(1, 6));
  });

  /** Conversation `one` open and at rest, with requests answered and no live updates. */
  const openWithoutLive = async () => {
    await start();
    await openChat('one');
    phone.reconnect({ live: false });
    await phone.dropLive();
    await phone.pass('5 seconds');
  };

  test('shows the reply to a message sent while live updates do not run', async () => {
    //* Given
    await openWithoutLive();
    phone.answer(messagesOf('one'), () => {
      conversation('one', messages('one', 1, 5));
      works('one', true);
      return reply('one-5');
    });

    //* When
    await type(instruction);
    await press('Send');
    await phone.pass('3 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();

    //* When
    conversation('one', messages('one', 1, 6));
    works('one', false);
    await phone.pass('15 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 6));
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();
  });

  test('keeps a delivered message that waits its turn, which the history leaves out until then', async () => {
    //* Given an agent already at work for a message sent from the browser
    await openWithoutLive();
    phone.answer(messagesOf('one'), () => {
      phone.answer(workOf('one'), () =>
        json(200, {
          task_id: 'before',
          status: 'running',
          queued_tasks: [{ task_id: 'waiting', message_id: 'one-5' }],
        }),
      );
      return reply('one-5');
    });
    const read = count(pageOf('one'));

    //* When
    await type(instruction);
    await press('Send');
    await phone.pass('25 seconds');

    //* Then
    expect(count(pageOf('one'))).toBeGreaterThan(read);
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.getByText(/^You · .* · Delivered$/)).toBeOnTheScreen();

    //* When its turn has come and it is answered
    conversation('one', messages('one', 1, 6));
    works('one', false);
    await phone.pass('15 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 6));
  });

  /** Sends `instruction` in conversation `one`, which the server takes and the agent starts on. */
  const giveWork = async () => {
    phone.answer(messagesOf('one'), () => {
      conversation('one', messages('one', 1, 5));
      works('one', true);
      return reply('one-5');
    });
    await type(instruction);
    await press('Send');
    await phone.pass('3 seconds');
    expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();
  };
  /** The agent has answered, whether or not the phone hears of it. */
  const isAnswered = () => {
    conversation('one', messages('one', 1, 6));
    works('one', false);
  };

  test('shows a reply once after a time away without a connection, also one that lands during the refresh', async () => {
    //* Given
    await start();
    await openChat('one');
    await giveWork();

    //* When the app is put away and the connection goes
    await phone.app('background');
    await phone.pass('10 seconds');
    await phone.disconnect();
    await phone.network('none');
    await phone.pass('1 minute');
    await phone.app('active');
    await phone.pass('30 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.getByText(/^Saved \d\d:\d\d/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();

    //* When the reply lands after the server read the history it is about to send
    const held = phone.hold(pageOf('one'));
    phone.reconnect();
    await phone.network('wifi');
    await phone.pass('2 seconds');
    await act(() => held.asked);
    isAnswered();
    await phone.event('chat:done', { chat_session_id: 'one' });
    await held.release(pageReply(messages('one', 1, 5)));
    await phone.pass('30 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 6));
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();
    expect(screen.queryByText(/^Saved \d\d:\d\d/)).not.toBeOnTheScreen();
    expect(count(messagesOf('one'))).toBe(1);
    await back();
    await openChat('two');
    expect(shownMessages()).toEqual(['two message 2', 'two message 1']);
  });

  test('shows a reply on a quick return when it did not load in the background', async () => {
    //* Given
    await start();
    await openChat('one');
    await giveWork();
    await phone.app('background');
    phone.answer(pageOf('one'), transportFailure);
    phone.answer(workOf('one'), transportFailure);
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('10 seconds');
    isAnswered();
    expect(numbers()).toEqual(upTo(1, 5));

    //* When the live connection held all along, so nothing is told again
    await phone.app('active');
    await phone.pass('5 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 6));
    expect(screen.queryByText(newerTexts.notLoaded)).not.toBeOnTheScreen();
    expect(count(messagesOf('one'))).toBe(1);
  });

  test('shows the reply to a message whose first refresh failed while live updates do not run', async () => {
    //* Given
    await openWithoutLive();
    phone.answer(messagesOf('one'), () => {
      phone.answer(pageOf('one'), transportFailure);
      phone.answer(workOf('one'), transportFailure);
      return reply('one-5');
    });
    await type(instruction);
    await press('Send');
    await phone.pass('5 seconds');
    expect(numbers()).toEqual(upTo(1, 5));

    //* When
    isAnswered();
    await phone.pass('15 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 6));
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();
    expect(count(messagesOf('one'))).toBe(1);
  });

  test.each([
    { refresh: 'loads', isLost: false },
    { refresh: 'fails too', isLost: true },
  ])(
    'shows a message sent with no answer from the history while live updates do not run, when the first refresh $refresh, and sends it no more',
    async ({ isLost }) => {
      //* Given
      await openWithoutLive();
      const taken = () => {
        conversation('one', messages('one', 1, 5));
        works('one', true);
      };
      phone.answer(messagesOf('one'), (request) => {
        if (isLost) {
          phone.answer(pageOf('one'), transportFailure);
          phone.answer(workOf('one'), transportFailure);
        } else taken();
        return transportFailure(request);
      });

      //* When
      await type(instruction);
      await press('Send');
      await phone.pass('5 seconds');
      taken();
      await phone.pass('15 seconds');

      //* Then the conversation can be checked, as the warning asks
      expect(screen.getByText(mayNotBeSent)).toBeOnTheScreen();
      expect(numbers()).toEqual(upTo(1, 5));
      expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();
      expect(count(messagesOf('one'))).toBe(1);
    },
  );

  test('says that the agent works when only the start of its work is told, as for a second try of a reply', async () => {
    //* Given
    await start();
    await openChat('one');
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();

    //* When
    works('one', true);
    await phone.event('task:queued', { chat_session_id: 'one' });
    await phone.pass('3 seconds');

    //* Then
    expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();
  });

  test('drops a delivered message that is cancelled while it waits, with the work, and can send again', async () => {
    //* Given a delivered message that waits, which the history leaves out
    await start();
    await openChat('one');
    phone.answer(messagesOf('one'), () => {
      const waiting = [{ task_id: 'waiting', message_id: 'one-5' }];
      phone.answer(workOf('one'), () =>
        json(200, { task_id: 'before', status: 'running', queued_tasks: waiting }),
      );
      return reply('one-5');
    });
    await type(instruction);
    await press('Send');
    await phone.pass('5 seconds');
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.getByText(/^You · .* · Delivered$/)).toBeOnTheScreen();
    expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();
    await type('Next');
    expect(sendButton()).toBeDisabled();

    //* When it is cancelled elsewhere, and is then in neither the history nor the waiting list
    works('one', false);
    await phone.event('task:cancelled', { chat_session_id: 'one' });
    await phone.pass('5 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 4));
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();
    expect(sendButton()).toBeEnabled();
  });
});

const stopPath = '/api/tasks/t1/cancel';
const writtenPath = '/api/tasks/t1/messages';
const stopButton = () => screen.getByRole('button', { name: 'Stop' });
/** Conversation `one` open, with the agent at work for its fifth message. */
const openAtWork = async () => {
  conversation('one', messages('one', 1, 5));
  works('one', true);
  await start();
  await openChat('one');
};
/** What the server holds once the reply to the fifth message was stopped after the agent had begun. */
const stoppedMidway = () => {
  conversation('one', [
    ...messages('one', 1, 5),
    message('one', 6, { content: 'Stopped.', task_id: 't1' }),
  ]);
  works('one', false);
};
const wrote = (content: string) => () => json(200, [{ type: 'text', content }]);
const handedBack = () => {
  conversation('one', messages('one', 1, 4));
  works('one', false);
  return json(200, {
    status: 'cancelled',
    cancelled_chat_message: { message_id: 'one-5', content: instruction, restore_to_input: true },
  });
};

describe('Stop in a conversation', () => {
  test('takes the place of Send while the agent works and the field is empty', async () => {
    await openAtWork();
    expect(stopButton()).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    await type('Next');
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(sendButton()).toBeDisabled();
    await type('');
    expect(stopButton()).toBeEnabled();
  });

  test('stops a reply once on a double tap, and keeps what the agent had written', async () => {
    //* Given
    await openAtWork();
    phone.answer(writtenPath, () =>
      json(200, [
        { task_id: 't1', seq: 1, type: 'text', content: 'The first ' },
        { task_id: 't1', seq: 2, type: 'tool_use', tool: 'Bash', input: { command: 'ls' } },
        { task_id: 't1', seq: 3, type: 'text', content: 'half' },
      ]),
    );
    const held = phone.hold(stopPath);

    //* When
    const stop = stopButton();
    await act(async () => {
      fireEvent.press(stop);
      fireEvent.press(stop);
    });
    await act(() => held.asked);
    expect(stopButton()).toBeDisabled();
    expect(screen.getByText(stoppingText)).toBeOnTheScreen();
    fireEvent.press(stopButton());
    stoppedMidway();
    await held.release(() => json(200, { status: 'cancelled' }));
    await phone.pass('5 seconds');

    //* Then
    expect(count(stopPath)).toBe(1);
    expect(screen.getByText('The first half')).toBeOnTheScreen();
    expect(screen.getByText(stoppedText)).toBeOnTheScreen();
    expect(screen.queryByText('Stopped.')).not.toBeOnTheScreen();
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();
    expect(sendButton()).toBeDisabled();
  });

  test('says so when what the agent had written does not load, with the rest of the messages', async () => {
    phone.answer(writtenPath, () => json(503, {}));
    stoppedMidway();
    await start();
    await openChat('one');
    await phone.pass('10 seconds');
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.getByText(stoppedUnknownText)).toBeOnTheScreen();
  });

  test('before the first word puts the message back in the field, to send again', async () => {
    await openAtWork();
    phone.answer(stopPath, handedBack);
    await press('Stop');
    await phone.pass('5 seconds');
    expect(numbers()).toEqual(upTo(1, 4));
    expect(screen.getByText(returnedText('Scribe'))).toBeOnTheScreen();
    const again: Array<unknown> = [];
    phone.answer(messagesOf('one'), ({ body }) => {
      if (body._tag === 'Uint8Array') again.push(JSON.parse(new TextDecoder().decode(body.body)));
      return reply('one-9');
    });
    await press('Send');
    await phone.pass('100 millis');
    expect(again).toMatchObject([{ content: instruction }]);
    expect(screen.queryByText(returnedText('Scribe'))).not.toBeOnTheScreen();
  });

  test('shows a message that is back in the field nowhere else, before the history is read again', async () => {
    await openAtWork();
    let release = async () => {};
    phone.answer(stopPath, () => {
      const answer = handedBack();
      const held = phone.hold(workOf('one'));
      release = () => held.release(() => json(200, {}));
      return answer;
    });
    await press('Stop');
    await phone.pass('1 second');
    expect(screen.getByText(returnedText('Scribe'))).toBeOnTheScreen();
    expect(numbers()).toEqual(upTo(1, 4));
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();
    expect(sendButton()).toBeDisabled();
    await release();
    await phone.pass('1 second');
    expect(numbers()).toEqual(upTo(1, 4));
    expect(sendButton()).toBeEnabled();
  });

  test('puts the message back when the answer to an early stop is lost', async () => {
    //* Given
    await openAtWork();
    const held = phone.hold(stopPath);
    await press('Stop');
    await act(() => held.asked);

    //* When
    await phone.disconnect();
    handedBack();
    await held.release(transportFailure);
    await phone.pass('3 seconds');
    const unknown = { kind: 'unreachable', nextStep: 'try-again' } as const;
    expect(screen.getByText(notStoppedText(unknown))).toBeOnTheScreen();
    expect(stopButton()).toBeDisabled();
    expect(screen.getByText(offlineStopText)).toBeOnTheScreen();
    phone.reconnect();
    await phone.network('none');
    await phone.network('wifi');
    await phone.pass('1 minute');

    //* Then
    expect(count(stopPath)).toBe(1);
    expect(numbers()).toEqual(upTo(1, 4));
    expect(screen.getByText(returnedText('Scribe'))).toBeOnTheScreen();
    expect(screen.queryByText(notStoppedText(unknown))).not.toBeOnTheScreen();
    expect(sendButton()).toBeEnabled();
  });

  test('puts the message back when the history was read before the server deleted it, and the answer is lost', async () => {
    //* Given a read once the work has ended, with the message still there
    await openAtWork();
    const held = phone.hold(stopPath);
    await press('Stop');
    await act(() => held.asked);
    works('one', false);
    await phone.event('task:cancelled', { chat_session_id: 'one' });
    await phone.pass('3 seconds');
    expect(numbers()).toEqual(upTo(1, 5));
    await type('And then?');

    //* When
    handedBack();
    await held.release(transportFailure);
    await phone.pass('1 minute');

    //* Then
    expect(numbers()).toEqual(upTo(1, 4));
    expect(screen.getByText(returnedText('Scribe'))).toBeOnTheScreen();
    const sent: Array<unknown> = [];
    phone.answer(messagesOf('one'), ({ body }) => {
      if (body._tag === 'Uint8Array') sent.push(JSON.parse(new TextDecoder().decode(body.body)));
      return reply('one-9');
    });
    await press('Send');
    await phone.pass('100 millis');
    expect(sent).toMatchObject([{ content: `${instruction}\nAnd then?` }]);
  });

  test('shows what was written in a stopped reply among the earlier messages', async () => {
    const stopped = message('one', 2, { content: 'Stopped.', task_id: 't1' });
    const all = [message('one', 1), stopped, ...messages('one', 3, 6)];
    phone.answer(pageOf('one'), pageReply(all, 3));
    phone.answer(writtenPath, wrote('Half a reply'));
    await start();
    await openChat('one');
    expect(screen.queryByText(stoppedText)).not.toBeOnTheScreen();
    await press(showEarlierLabel);
    await phone.pass('5 seconds');
    expect(screen.getByText('Half a reply')).toBeOnTheScreen();
    expect(screen.getByText(stoppedText)).toBeOnTheScreen();
    expect(screen.queryByText(stoppedUnknownText)).not.toBeOnTheScreen();
  });

  test('shows the end of what was written that arrives after the reply was stopped', async () => {
    stoppedMidway();
    phone.answer(writtenPath, wrote('The first'));
    await start();
    await openChat('one');
    expect(screen.getByText('The first')).toBeOnTheScreen();
    phone.answer(writtenPath, wrote('The first half'));
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('10 seconds');
    expect(screen.getByText('The first half')).toBeOnTheScreen();
  });

  test('ends the reply that runs and leaves the one that waits to start', async () => {
    await openAtWork();
    phone.answer(stopPath, () => {
      conversation('one', [
        ...messages('one', 1, 5),
        message('one', 6, { content: 'Stopped.', task_id: 't1' }),
        message('one', 7),
      ]);
      phone.answer(workOf('one'), () => json(200, { task_id: 't2', status: 'queued' }));
      return json(200, { status: 'cancelled' });
    });
    phone.answer(writtenPath, () => json(200, []));
    await press('Stop');
    await phone.pass('5 seconds');
    expect(numbers()).toEqual([...upTo(1, 5), 7]);
    expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();
    expect(stopButton()).toBeEnabled();
    expect(count('/api/tasks/t2/cancel')).toBe(0);
  });

  test('that the server refuses says why and can be tapped again', async () => {
    await openAtWork();
    phone.answer(stopPath, () => json(403, { error: 'not your task' }));
    await press('Stop');
    await phone.pass('3 seconds');
    expect(screen.getByText(/^Not stopped\. You are not allowed/)).toBeOnTheScreen();
    expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();
    await press('Stop');
    await phone.pass('3 seconds');
    expect(count(stopPath)).toBe(2);
  });
});
