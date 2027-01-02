/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { UrlParams } from 'effect/http';
import { act as drawAfter } from 'react';
import { AppState, FlatList, Linking, StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { goBackLabel } from '../../src/app/actions/messages';
import {
  addNoteLabel,
  afterReplyLabel,
  afterReplyText,
  backToChatsLabel,
  cancelUploadLabel,
  chatGoneText,
  checkMessagesLabel,
  copyLinkLabel,
  copyMessageLabel,
  earlierStepsLabel,
  earlierTexts,
  failedTitle,
  followUpsTitle,
  imageFailedText,
  imageNeedsTextText,
  imageNotSentText,
  imageProblemText,
  keptWaitingText,
  lateSteerText,
  loadImageAgainLabel,
  loadingImageText,
  loadStepsLabel,
  messageLabel,
  messagesTexts,
  newerTexts,
  newReplyLabel,
  noChats,
  noMessages,
  noReplyText,
  notAvailable,
  noteDoneLabel,
  noteLabel,
  notesMissingText,
  notStoppedText,
  offlineStopText,
  offlineText,
  openImageLabel,
  openInBrowserLabel,
  queueText,
  quoteLabel,
  removeImageLabel,
  removeQuoteLabel,
  removeWaitingLabel,
  returnedText,
  sendAnywayLabel,
  sendingLine,
  showEarlierLabel,
  showInChatLabel,
  signedOutText,
  startText,
  stepsFailedText,
  stepsNoteText,
  stoppedText,
  stoppedUnknownText,
  stoppingText,
  stopReplyLabel,
  takeBackLabel,
  tooLateText,
  tryImageAgainLabel,
  undoLabel,
  unknownKindText,
  uploadingImageText,
  waitingText,
  wasSentLabel,
  wholeImageFailedText,
  workingText,
  writeAgainLabel,
} from '../../src/app/chats/messages';
import { nothingSaved } from '../../src/app/connection/messages';
import { dateDelay } from '../../src/app/request-state/list-view';
import { imageReply } from '../../src/client/test-images';
import {
  type Answer,
  json,
  testServerUrl,
  transportFailure,
} from '../../src/client/test-transport';
import { sendName } from '../../src/services/chat-drafts';
import failedReply from '../exchanges/fixtures/v0.19.2/OUT-122.json' with { type: 'json' };
import { clipboard } from './clipboard.setup';
import { controlledPhone } from './controlled-phone';
import { phoneFiles } from './file-system.setup';
import {
  goTo,
  heading,
  inPlaces,
  openSwitcher,
  placeLine,
  press,
  routes,
  scrollerOf,
  scrollsSideways,
  signOut,
} from './helpers';
import { picks } from './image-picker.setup';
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
  test('are listed in the order of the server, each with its agent, time and what is unread, archived ones left out', async () => {
    list(
      session('pinned', 90, { pinned: true }),
      session('gone', 1, { status: 'archived', unread_count: 4 }),
      session('one', 5, { unread_count: 2 }),
      session('old', 60 * 24 * 3, { agent_id: 'unknown', title: '' }),
    );
    await start();
    expect(chatRows()).toEqual([
      expect.stringMatching(/^About pinned, Scribe, 10:30/),
      expect.stringMatching(/^About one, 2 unread, Scribe, 11:55/),
      expect.stringMatching(/^Conversation, Agent, (18 Dec|Dec 18)$/),
    ]);
    expect(heading()).toEqual(['Acme', 'Chats', '2 unread · 3 conversations']);
  });

  test('count what is unread on their place in the bar, with no request of its own', async () => {
    list(session('one', 5, { unread_count: 2 }), session('two', 9, { unread_count: 3 }));
    await start('/workspace/autopilots');
    expect(within(inPlaces('Chats, 5 unread')).getByText('5')).toBeOnTheScreen();
    const asked = count(sessionsPath);
    await phone.pass('10 seconds');
    expect(count(sessionsPath)).toBe(asked);
    expect(await placeLine(/^Chats/)).toBe('Chats, 5 unread · 2 conversations');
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
  ])(
    'takes in %s while it is open at its end, each message once, and is read again',
    async (_, event) => {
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
    },
  );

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

  describe('read above its end', () => {
    /** Rows of 100 in a screen of 400, as this renderer lays nothing out. The list tells from it what is on the screen. */
    const layOut = async () => {
      const list = scrollerOf(screen.getAllByText(/^one message \d+$/)[0]);
      const box = (y: number, height: number) => ({
        nativeEvent: { layout: { x: 0, y, width: 400, height } },
      });
      const cells = list.queryAll(({ props }) => typeof props.onLayout === 'function');
      await act(async () => {
        list.props.onLayout(box(0, 400));
        for (const [index, cell] of cells.entries()) cell.props.onLayout(box(index * 100, 100));
      });
      return { list, height: cells.length * 100 };
    };
    /** Scrolls to `y` over the end. */
    const scrollTo = async (y: number) => {
      const { list, height } = await layOut();
      await act(async () =>
        fireEvent.scroll(list, {
          nativeEvent: {
            contentOffset: { x: 0, y },
            contentSize: { width: 400, height },
            layoutMeasurement: { width: 400, height: 400 },
          },
        }),
      );
      await phone.pass('1 second');
    };
    const newReply = () => screen.queryByRole('button', { name: newReplyLabel });
    const replyTo = async (all: number) => {
      conversation('one', messages('one', 1, all));
      await phone.event('chat:done', { chat_session_id: 'one' });
      await phone.pass('3 seconds');
    };

    beforeEach(async () => {
      conversation('one', messages('one', 1, 20));
      await start();
      await openChat('one');
      await scrollTo(1500);
      expect(count(readOf('one'))).toBe(1);
      expect(newReply()).not.toBeOnTheScreen();
    });

    test('leaves a reply unread and leads to it, until the end is reached', async () => {
      await replyTo(22);
      expect(numbers()).toContain(22);
      expect(newReply()).toBeOnTheScreen();
      await scrollTo(1000);
      expect(count(readOf('one'))).toBe(1);

      await scrollTo(0);
      expect(newReply()).not.toBeOnTheScreen();
      expect(count(readOf('one'))).toBe(2);

      // The list stays at its end as the next one comes.
      await replyTo(24);
      expect(newReply()).not.toBeOnTheScreen();
      expect(count(readOf('one'))).toBe(3);
    });

    test('reads a reply once its start is on the screen, each in its turn', async () => {
      await replyTo(24);
      const shows = vi
        .spyOn(FlatList.prototype, 'scrollToIndex')
        .mockImplementation(() => undefined);
      onTestFinished(() => shows.mockRestore());
      const ledTo = async () => {
        await press(newReplyLabel);
        const rows = (shows.mock.contexts.at(-1) as FlatList<{ readonly key: string }>).props.data;
        return rows?.[shows.mock.calls.at(-1)?.[0].index ?? -1]?.key;
      };
      expect(await ledTo()).toBe('one-22');

      // From the end: the words and the head of 24, the message 23, then the words and the head of 22.
      await scrollTo(300);
      expect(count(readOf('one'))).toBe(1);
      expect(await ledTo()).toBe('one-24');

      await scrollTo(100);
      expect(newReply()).not.toBeOnTheScreen();
      expect(count(readOf('one'))).toBe(2);
    });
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
    // The live connection waits up to 30 seconds before it tries again.
    await phone.pass('35 seconds');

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
    expect(screen.getByText(failedTitle('Scribe'))).toBeOnTheScreen();
    expect(screen.getByText('The AI provider’s usage limit was reached.')).toBeOnTheScreen();
    expect(screen.queryByText(/raw text/)).not.toBeOnTheScreen();
    expect(screen.getByText(/^A wakeup set the agent to work/)).toBeOnTheScreen();
    expect(screen.getAllByText(/^You · /)).toHaveLength(1);
  });

  test('shows a reply with its code whole, its addresses as links, and HTML as the text it is', async () => {
    const written = [
      'Ran it on https://ci.test/run/7.',
      '```sh\nif slow; then\n  just test --with a-line-wider-than-the-phone\nfi\n```',
      '<script>alert(1)</script>\n<img src="https://tracker.test/pixel.png">',
    ];
    conversation('one', [message('one', 1), message('one', 2, { content: written.join('\n\n') })]);
    await start();
    await openChat('one');
    expect(screen.getByRole('link', { name: 'https://ci.test/run/7' })).toBeOnTheScreen();
    const code = 'if slow; then\n  just test --with a-line-wider-than-the-phone\nfi';
    expect(scrollsSideways(screen.getByText(code))).toBe(true);
    expect(screen.getByText(written[2] ?? '')).toBeOnTheScreen();
    expect(screen.queryAllByRole('image', { name: /pixel/ })).toEqual([]);
  });

  describe('with images', () => {
    const [own, sent, sheet] = [
      '0b9f4a52-7c1e-4d38-9a60-1f2e3d4c5b6a',
      '5d2c8e10-3f4b-4a79-8c21-9e8d7c6b5a40',
      '7e1f9d23-6a5b-4c8e-b1d0-2f3e4d5c6b7a',
    ];
    const copyOf = (id: string, copy = 'download') => `/api/attachments/${id}/${copy}`;
    const file = (id: string, filename: string, over: Session = {}) => ({
      id,
      filename,
      content_type: 'image/png',
      width: 800,
      height: 600,
      markdown_url: copyOf(id),
      ...over,
    });
    const image = (name: string) =>
      screen.queryByRole('button', { name: openImageLabel(name), includeHiddenElements: false });
    const boxOf = (element: Parameters<typeof within>[0]) => {
      const { width, height } = StyleSheet.flatten(element.props.style);
      return { width, height };
    };

    beforeEach(() => {
      phone.answer(copyOf(own), () => imageReply());
      phone.answer(copyOf(sent), () => imageReply());
      conversation('one', [
        message('one', 1, {
          content: 'What is slow here?',
          attachments: [
            file(sent, 'run.png'),
            file(sheet, 'times.csv', { content_type: 'text/csv' }),
          ],
        }),
        message('one', 2, {
          content: `Here it is.\n\n![chart](${copyOf(own)})\n\n![badge](https://tracker.test/pixel.png)`,
          attachments: [file(own, 'chart.png')],
        }),
      ]);
    });

    test('draws those of both, names a file that is none, and leads to one on another host', async () => {
      const asked: Array<string | undefined> = [];
      phone.answer(copyOf(own), ({ headers }) => {
        asked.push(headers.authorization);
        return imageReply();
      });
      await start();
      await openChat('one');
      expect(image('run.png')).toBeOnTheScreen();
      expect(image('chart.png')).toBeOnTheScreen();
      expect(screen.getByText('times.csv')).toBeOnTheScreen();
      expect(screen.getByRole('link', { name: 'badge' })).toBeOnTheScreen();
      expect(asked).toEqual([expect.stringMatching(/^Bearer ./)]);
      expect(
        phone.sent().filter((path) => /pixel|csv/.test(path) || path === copyOf(sheet)),
      ).toEqual([]);
    });

    test('takes the same room before one is there as after', async () => {
      const held = phone.hold(copyOf(own));
      await start();
      await openChat('one');
      await act(() => held.asked);
      await phone.pass('2 seconds');
      const waiting = screen.getByText(loadingImageText).parent;
      if (waiting === null) throw new Error('the text of a wait has no box');
      const before = boxOf(waiting);
      await held.release(() => imageReply());
      await phone.pass('1 second');
      const after = image('chart.png');
      if (after === null) throw new Error('the image is not there');
      expect(before.height).toBeGreaterThan(0);
      expect(boxOf(after)).toEqual(before);
    });

    test('opens one by itself, where the buttons make it larger, and Back returns', async () => {
      await start();
      await openChat('one');
      await press(openImageLabel('chart.png'));
      await phone.pass('1 second');
      expect(routes()).toEqual(['Places:Chats', 'Conversation', 'ChatImage']);
      expect(screen.getByRole('img', { name: 'chart.png' })).toBeOnTheScreen();
      const zoomOut = () => screen.getByRole('button', { name: 'Zoom out' });
      expect(zoomOut()).toBeDisabled();
      await press('Zoom in');
      expect(zoomOut()).toBeEnabled();
      await back();
      expect(routes()).toEqual(['Places:Chats', 'Conversation']);
      expect(image('chart.png')).toBeOnTheScreen();
      expect(count(copyOf(own))).toBe(1);
    });

    test('shows the smaller copy of a large one, which stays when the one as sent does not load', async () => {
      conversation('one', [
        message('one', 2, { attachments: [file(own, 'chart.png', { thumbnail_url: '/small' })] }),
      ]);
      phone.answer(copyOf(own, 'thumbnail'), () => imageReply());
      phone.answer(copyOf(own, 'original'), () => json(503, {}));
      await start();
      await openChat('one');
      expect(count(copyOf(own))).toBe(0);
      await press(openImageLabel('chart.png'));
      await phone.pass('1 minute');
      expect(screen.getByRole('img', { name: 'chart.png' })).toBeOnTheScreen();
      expect(screen.getByText(wholeImageFailedText('error status'))).toBeOnTheScreen();
      phone.answer(copyOf(own, 'original'), () => imageReply());
      await press(loadImageAgainLabel);
      await phone.pass('1 second');
      expect(screen.queryByText(/smaller copy/)).not.toBeOnTheScreen();
    });

    test('shows a large one as it was sent when the server cannot make its smaller copy', async () => {
      //* Given
      const large = (id: string, name: string) =>
        file(id, name, { thumbnail_url: copyOf(id, 'thumbnail') });
      conversation('one', [
        message('one', 2, { attachments: [large(own, 'photo.png'), large(sent, 'gone.png')] }),
      ]);
      for (const id of [own, sent]) phone.answer(copyOf(id, 'thumbnail'), () => json(404, {}));
      phone.answer(copyOf(own, 'original'), () => imageReply());
      phone.answer(copyOf(sent, 'original'), () => json(404, {}));
      await start();

      //* When
      await openChat('one');

      //* Then
      expect(screen.getAllByText(imageFailedText['not available'])).toHaveLength(1);

      //* When: nothing more is there to load, so a server that fails now changes nothing
      phone.answer(copyOf(own, 'original'), () => json(503, {}));
      await press(openImageLabel('photo.png'));
      await phone.pass('1 minute');

      //* Then
      expect(screen.getByRole('img', { name: 'photo.png' })).toBeOnTheScreen();
      expect(screen.queryByText(/smaller copy/)).not.toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: loadImageAgainLabel })).not.toBeOnTheScreen();
      expect(count(copyOf(own, 'original'))).toBe(1);
    });

    test('says offline that the full image is what is not loaded, under the smaller copy', async () => {
      conversation('one', [
        message('one', 2, { attachments: [file(own, 'chart.png', { thumbnail_url: '/small' })] }),
      ]);
      phone.answer(copyOf(own, 'thumbnail'), () => imageReply());
      phone.answer(copyOf(own, 'original'), transportFailure);
      await start();
      await openChat('one');
      await press(openImageLabel('chart.png'));
      await phone.pass('1 minute');
      expect(
        screen.getByText(
          'This is a smaller copy. The full image is not loaded. It needs a connection.',
        ),
      ).toBeOnTheScreen();
    });

    test('draws one that a reply names by the full address of the server', async () => {
      conversation('one', [
        message('one', 2, { content: `Here.\n\n![full](${testServerUrl}${copyOf(own)})` }),
      ]);
      await start();
      await openChat('one');
      expect(image('full')).toBeOnTheScreen();
      expect(screen.queryByRole('link', { name: 'full' })).not.toBeOnTheScreen();
    });

    test('says in the same room that the phone cannot draw one, with nothing to try or open', async () => {
      await start();
      await openChat('one');
      const shown = image('chart.png');
      if (shown === null) throw new Error('the image is not there');
      const before = boxOf(shown);
      const [drawn] = shown.queryAll(({ props }) => props.source !== undefined);
      await fireEvent(drawn, 'error', { nativeEvent: { error: 'not decoded' } });
      const why = screen.getByText(imageFailedText['not an image']);
      if (why.parent === null) throw new Error('the reason has no box');
      expect(boxOf(why.parent)).toEqual(before);
      expect(image('chart.png')).not.toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: /^Try again/ })).not.toBeOnTheScreen();
    });

    test('takes the same room when one failed as once it loads again', async () => {
      phone.answer(copyOf(own), () => json(503, {}));
      await start();
      await openChat('one');
      await phone.pass('1 minute');
      const again = `${loadImageAgainLabel}, chart.png`;
      const failed = boxOf(screen.getByRole('button', { name: again }));
      phone.answer(copyOf(own), () => imageReply());
      await press(again);
      await phone.pass('1 second');
      const loaded = image('chart.png');
      if (loaded === null) throw new Error('the image is not there');
      expect(failed.height).toBeGreaterThan(0);
      expect(boxOf(loaded)).toEqual(failed);
    });

    describe('under the fingers', () => {
      type Point = readonly [x: number, y: number];
      type Element = NonNullable<ReturnType<typeof image>>;
      const nearest = (is: (element: Element) => boolean) => {
        let at: Element | null = screen.getByRole('img', { name: 'chart.png' });
        while (at !== null && !is(at)) at = at.parent;
        if (at === null) throw new Error('the image page is not as expected');
        return at;
      };
      /** How the image stands: how much larger than at first, and how far from the middle. */
      const stands = () => {
        const styled = nearest(({ props }) => StyleSheet.flatten(props.style)?.transform);
        return Object.assign({}, ...StyleSheet.flatten(styled.props.style).transform);
      };
      const frame = () => nearest(({ props }) => props.onResponderGrant !== undefined);
      /** Tells the page what Android does: which fingers are down, and where in the frame. */
      const touch = (what: 'Grant' | 'Move' | 'Release', at: number, ...fingers: Array<Point>) =>
        act(async () =>
          frame().props[`onResponder${what}`]({
            nativeEvent: {
              timestamp: at,
              locationX: fingers[0]?.[0] ?? 200,
              locationY: fingers[0]?.[1] ?? 400,
              touches: fingers.map(([locationX, locationY]) => ({ locationX, locationY })),
            },
            touchHistory: {
              numberActiveTouches: fingers.length,
              indexOfSingleActiveTouch: 0,
              mostRecentTimeStamp: at,
              touchBank: fingers.map(([x, y]) => ({
                touchActive: true,
                startPageX: x,
                startPageY: y,
                startTimeStamp: 1,
                currentPageX: x,
                currentPageY: y,
                currentTimeStamp: at,
                previousPageX: x,
                previousPageY: y,
                previousTimeStamp: at - 1,
              })),
            },
          }),
        );

      beforeEach(async () => {
        await start();
        await openChat('one');
        await press(openImageLabel('chart.png'));
        await phone.pass('1 second');
        const layout = { x: 0, y: 0, width: 400, height: 800 };
        await act(async () => frame().props.onLayout({ nativeEvent: { layout } }));
      });

      test('two make it larger and move it, and one that lifts moves nothing', async () => {
        await touch('Grant', 10, [150, 400]);
        await touch('Move', 20, [150, 400], [250, 400]);
        await touch('Move', 30, [100, 400], [300, 400]);
        expect(stands()).toEqual({ translateX: 0, translateY: 0, scale: 2 });
        await touch('Move', 40, [140, 400], [340, 400]);
        expect(stands()).toEqual({ translateX: 40, translateY: 0, scale: 2 });
        await touch('Move', 50, [140, 400]);
        expect(stands()).toEqual({ translateX: 40, translateY: 0, scale: 2 });
        await touch('Move', 60, [120, 400]);
        expect(stands()).toEqual({ translateX: 20, translateY: 0, scale: 2 });
      });

      test('two quick taps make it larger, and two more make it whole again', async () => {
        const tapAt = async (at: number) => {
          await touch('Grant', at, [200, 400]);
          await touch('Release', at + 20);
        };
        await tapAt(1000);
        expect(stands().scale).toBe(1);
        await tapAt(1150);
        expect(stands().scale).toBe(3);
        await tapAt(3000);
        await tapAt(3150);
        expect(stands().scale).toBe(1);
      });
    });

    test('says offline which are not loaded, beside messages that stay, and loads one again', async () => {
      //* Given
      phone.answer(copyOf(own), transportFailure);
      await start();
      await openChat('one');
      await phone.disconnect();
      await phone.pass('1 minute');
      expect(screen.getByText(imageFailedText.unreachable)).toBeOnTheScreen();
      expect(screen.getByText('Here it is.')).toBeOnTheScreen();
      expect(image('run.png')).toBeOnTheScreen();

      //* When
      phone.reconnect({ live: false });
      phone.answer(copyOf(own), () => imageReply());
      await press(`${loadImageAgainLabel}, chart.png`);
      await phone.pass('1 second');

      //* Then
      expect(image('chart.png')).toBeOnTheScreen();
    });

    test('says of one the person may no longer read that it is not available, with nothing to try', async () => {
      phone.answer(copyOf(own), () => json(404, {}));
      await start();
      await openChat('one');
      expect(screen.getByText(imageFailedText['not available'])).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: /^Try again/ })).not.toBeOnTheScreen();
    });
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
const bodyOf = ({ body }: Parameters<Answer>[0]) =>
  body._tag === 'Uint8Array' ? JSON.parse(new TextDecoder().decode(body.body)) : undefined;
const field = () => screen.getByLabelText(messageLabel);
/** Types in the field, as its native input tells of it. */
const type = (text: string) =>
  fireEvent(field(), 'changeHtml', { nativeEvent: { value: `<html>\n<p>${text}</p>\n</html>` } });
/** The native input answers the field's request `requestId`, counted from 1, for its text. Each text put into it asks once. */
const answerField = (requestId: number, held: string) =>
  fireEvent(field(), 'requestHtmlResult', {
    nativeEvent: { requestId, html: `<html>\n<p>${held}</p>\n</html>` },
  });
const duringButton = (name: 'Steer' | 'Queue') => screen.getByRole('button', { name });
const sendButton = () => screen.getByRole('button', { name: 'Send' });
const instruction = 'one message 5';
const reply = (id: string) => json(201, { message_id: id, message_created_at: minutesAgo(0) });
const waitingLine = new RegExp(`^You · .* · ${waitingText}$`);
const mayNotBeSent = /^This message may not have been sent\. Check the conversation/;

describe('what a conversation waits on', () => {
  const pendingPath = '/api/chat/pending-tasks';
  /** The agents work in these conversations. */
  const worksIn = (...chats: ReadonlyArray<string>) =>
    phone.answer(pendingPath, () =>
      json(200, {
        tasks: chats.map((chat) => ({
          task_id: `task-${chat}`,
          status: 'running',
          chat_session_id: chat,
        })),
      }),
    );
  const write = async (chat: string, text: string) => {
    await openChat(chat);
    await type(text);
    await back();
  };
  /** Sends a message that fails by `answer`, or else one whose answer is lost. */
  const failMessage = async (chat: string, answer: Answer = transportFailure) => {
    phone.answer(messagesOf(chat), answer);
    await openChat(chat);
    await type('Send the notes');
    await press('Send');
    await phone.pass('3 seconds');
    await back();
  };
  const told = async (event: string, chat: string) => {
    await phone.event(event, { chat_session_id: chat });
    await phone.pass('5 seconds');
  };
  const rowOf = (chat: string) => chatRows().find((name) => name.startsWith(`About ${chat},`));

  test('is told in words after the agent, one thing at a time: not sent, then working, then a draft', async () => {
    worksIn('one');
    await start();
    expect(rowOf('one')).toMatch(/^About one, 2 unread, Scribe, Working, 11:55/);
    expect(rowOf('two')).toMatch(/^About two, Scribe, 10:30/);
    await write('two', 'Half a thought');
    expect(rowOf('two')).toMatch(/^About two, Scribe, Draft, 10:30/);

    worksIn('two');
    await told('chat:message', 'two');
    expect(rowOf('one')).toMatch(/^About one, 2 unread, Scribe, 11:55/);
    expect(rowOf('two')).toMatch(/^About two, Scribe, Working, 10:30/);

    await failMessage('two');
    expect(rowOf('two')).toMatch(/^About two, Scribe, Not sent, 10:30/);
  });

  test('goes with the text, and is nothing for spaces alone', async () => {
    await start();
    await write('two', 'Half a thought');
    expect(rowOf('two')).toContain('Draft');
    await write('two', '  ');
    expect(rowOf('two')).toMatch(/^About two, Scribe, 10:30/);
  });

  test.each([
    ['was refused', () => json(400, { error: 'content is required' })],
    ['may not have arrived', transportFailure],
  ])('is nothing once a message that %s is erased, also after a restart', async (_, answer) => {
    await start();
    await failMessage('two', answer);
    expect(rowOf('two')).toContain('Not sent');
    await write('two', '');
    expect(rowOf('two')).toMatch(/^About two, Scribe, 10:30/);
    await phone.restart();
    await phone.pass('3 seconds');
    expect(rowOf('two')).toMatch(/^About two, Scribe, 10:30/);
  });

  test('is asked of the server once for each load of the list, however many conversations there are', async () => {
    list(...Array.from({ length: 40 }, (_, at) => session(`n${at}`, at)));
    await start();
    expect(count(pendingPath)).toBe(count(sessionsPath));
    const before = count(pendingPath);
    await told('chat:done', 'n3');
    expect(count(pendingPath)).toBe(before + 1);
    expect(count(sessionsPath)).toBe(before + 1);
  });

  test.each(['chat:done', 'task:failed', 'task:cancelled'])(
    'is no longer the agent after %s',
    async (event) => {
      worksIn('two');
      await start();
      expect(rowOf('two')).toContain('Working');
      worksIn();
      await told(event, 'two');
      expect(rowOf('two')).toMatch(/^About two, Scribe, 10:30/);
    },
  );

  test('is never the agent while nothing is connected, nor after until the server says so again', async () => {
    //* Given
    worksIn('one', 'two');
    await start();
    await write('two', 'Half a thought');
    expect(chatRows().every((name) => name.includes('Working'))).toBe(true);

    //* When
    await phone.disconnect();
    await phone.pass('10 seconds');

    //* Then
    expect(rowOf('one')).toMatch(/^About one, 2 unread, Scribe, 11:55/);
    expect(rowOf('two')).toMatch(/^About two, Scribe, Draft, 10:30/);

    //* When
    const held = phone.hold(sessionsPath);
    phone.reconnect();
    await phone.network('wifi');
    await phone.pass('1 minute');
    await act(() => held.asked);

    //* Then
    expect(chatRows().some((name) => name.includes('Working'))).toBe(false);
    await held.release(() => json(200, [session('one', 5), session('two', 90)]));
    await phone.pass('5 seconds');
    expect(rowOf('one')).toContain('Working');
  });

  test.each([
    ['fails', () => phone.answer(pendingPath, () => json(503, {}))],
    ['never comes', () => void phone.hold(pendingPath)],
  ])('is left out when the answer %s, and the list is there', async (_, answer) => {
    answer();
    await start();
    await phone.pass('5 seconds');
    expect(chatRows()).toEqual([
      expect.stringMatching(/^About one, 2 unread, Scribe, 11:55/),
      expect.stringMatching(/^About two, Scribe, 10:30/),
    ]);
  });

  test('shows the list before the server says where the agent works, and says so however late that comes', async () => {
    //* Given
    worksIn('two');
    await start();
    const held = phone.hold(pendingPath);

    //* When
    list(session('one', 5), session('two', 90), session('three', 95));
    await phone.event('chat:done', { chat_session_id: 'one' });
    await act(() => held.asked);
    await phone.pass('1 second');

    //* Then
    expect(rowOf('three')).toMatch(/^About three, /);
    expect(rowOf('two')).toContain('Working');
    await phone.pass('4 seconds');
    expect(rowOf('two')).not.toContain('Working');
    const before = count(pendingPath);
    await held.release(() => json(200, { tasks: [{ task_id: 't', chat_session_id: 'two' }] }));
    await phone.pass('1 second');
    expect(rowOf('two')).toContain('Working');
    expect(count(pendingPath)).toBe(before);
  });

  test('is asked for again by itself when the server could not say, until it does, and only while connected', async () => {
    //* Given
    phone.answer(pendingPath, () => json(503, {}));
    await start();
    await phone.pass('10 seconds');
    const lists = count(sessionsPath);
    const first = count(pendingPath);

    //* When
    await phone.pass('30 seconds');
    const second = count(pendingPath);
    expect(second).toBeGreaterThan(first);
    worksIn('two');
    await phone.pass('1 minute');

    //* Then
    expect(rowOf('two')).toContain('Working');
    await phone.pass('10 minutes');
    expect(count(pendingPath)).toBe(second + 1);
    expect(count(sessionsPath)).toBe(lists);

    //* When
    phone.answer(pendingPath, () => json(503, {}));
    await told('chat:done', 'one');
    const last = count(pendingPath);
    await phone.disconnect();
    await phone.pass('10 minutes');

    //* Then
    expect(count(pendingPath)).toBe(last);
    expect(rowOf('two')).not.toContain('Working');
  });

  test('is not asked for again before the time the server states', async () => {
    phone.answer(pendingPath, () => json(429, {}, { 'retry-after': '180' }));
    await start();
    await phone.pass('10 seconds');
    const asked = count(pendingPath);
    worksIn('two');
    await phone.pass('2 minutes');
    expect(count(pendingPath)).toBe(asked);
    await phone.pass('2 minutes');
    expect(rowOf('two')).toContain('Working');
  });

  test('is there after a restart, also offline, and the conversation opens with the text', async () => {
    //* Given
    await start();
    await write('one', 'Half a thought');
    await failMessage('two');

    //* When
    await phone.restart();
    await phone.pass('3 seconds');
    await phone.disconnect();
    await phone.pass('10 seconds');

    //* Then
    expect(rowOf('one')).toMatch(/, Scribe, Draft, 11:55/);
    expect(rowOf('two')).toMatch(/, Scribe, Not sent, 10:30/);
    await openChat('two');
    expect(field().props.defaultValue).toContain('Send the notes');
    await back();
    await openChat('one');
    expect(field().props.defaultValue).toContain('Half a thought');
  });

  test('is not the agent after a reconnect until the server says so, before the list has loaded again', async () => {
    //* Given
    worksIn('one', 'two');
    await start();
    expect(rowOf('two')).toContain('Working');
    const sessions = phone.hold(sessionsPath);
    const pending = phone.hold(pendingPath);

    //* When
    // The reply in two ends while the live connection is down, so its event is missed.
    await phone.dropLive();
    await phone.pass('10 seconds');
    await act(() => sessions.asked);
    await act(() => pending.asked);

    //* Then
    expect(chatRows()).toHaveLength(2);
    expect(chatRows().some((name) => name.includes('Working'))).toBe(false);

    //* When
    // The list is still on its way, so only the answer about work can change the rows.
    await pending.release(() => json(200, { tasks: [{ task_id: 't', chat_session_id: 'one' }] }));
    await phone.pass('1 second');

    //* Then
    expect(rowOf('one')).toContain('Working');
    expect(rowOf('two')).not.toContain('Working');
    await sessions.release(() => json(200, [session('one', 5), session('two', 90)]));
    await phone.pass('1 second');
  });

  test('is never that of a conversation in another workspace', async () => {
    //* Given
    const inside = (id: string | undefined, answer: (isHere: boolean) => unknown) =>
      json(200, answer(id === 'a'));
    phone.answer(pendingPath, ({ headers }) =>
      inside(headers['x-workspace-id'], (isHere) => ({
        tasks: isHere ? [{ task_id: 't', chat_session_id: 'one' }] : [],
      })),
    );
    await start();
    await write('two', 'Half a thought');
    expect(rowOf('one')).toContain('Working');
    expect(rowOf('two')).toContain('Draft');

    //* When
    await openSwitcher();
    await press(/^Beta/);
    await phone.pass('3 seconds');

    //* Then
    expect(chatRows()).toEqual([
      expect.stringMatching(/^About one, 2 unread, Scribe, 11:55/),
      expect.stringMatching(/^About two, Scribe, 10:30/),
    ]);
  });
});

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
    expect(screen.queryByText(sendingLine)).not.toBeOnTheScreen();
    expect(screen.getByText(/^You · .* · Delivered$/)).toBeOnTheScreen();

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
    expect(duringButton('Queue')).toBeEnabled();
    expect(screen.getByText(queueText)).toBeOnTheScreen();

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

  test('shows the reply while the send waits for its answer, each message once, also when its words were sent before', async () => {
    //* Given
    const again = { content: 'one message 3' };
    const inOrder = [1, 2, 3, 3, 4];
    await start();
    await openChat('one');
    const held = phone.hold(messagesOf('one'));
    await type(again.content);
    await press('Send');
    await act(() => held.asked);
    await phone.event('chat:message', { chat_session_id: 'one' });
    await phone.pass('2 seconds');
    expect(numbers()).toEqual(inOrder);
    expect(screen.getByText(sendingLine)).toBeOnTheScreen();

    //* When the agent is done long before the server answers
    conversation('one', [...messages('one', 1, 4), message('one', 5, again), message('one', 6)]);
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('3 seconds');

    //* Then
    expect(numbers()).toEqual([...inOrder, 6]);
    expect(screen.queryByText(sendingLine)).not.toBeOnTheScreen();
    await phone.pass('15 seconds');
    expect(numbers()).toEqual([...inOrder, 6]);

    //* When
    await held.release(() => reply('one-5'));
    await phone.pass('5 seconds');

    //* Then
    expect(numbers()).toEqual([...inOrder, 6]);
    expect(count(messagesOf('one'))).toBe(1);
  });

  test('shows a message once when a read of the history that ran before its send returns with it', async () => {
    //* Given
    await start();
    await openChat('one');
    const read = phone.hold(pageOf('one'));
    await phone.event('chat:message', { chat_session_id: 'one' });
    await phone.pass('1 second');
    await act(() => read.asked);
    const held = phone.hold(messagesOf('one'));
    await type(instruction);
    await press('Send');
    await act(() => held.asked);
    expect(screen.getByText(sendingLine)).toBeOnTheScreen();

    //* When
    await read.release(pageReply(messages('one', 1, 5)));
    await phone.pass('100 millis');

    //* Then
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.queryByText(sendingLine)).not.toBeOnTheScreen();

    //* When
    conversation('one', messages('one', 1, 5));
    await held.release(() => reply('one-5'));
    await phone.pass('5 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 5));
    expect(count(messagesOf('one'))).toBe(1);
  });

  test('keeps a message that was answered while a read of the history without it ran', async () => {
    //* Given
    await start();
    await openChat('one');
    const read = phone.hold(pageOf('one'));
    await phone.event('chat:message', { chat_session_id: 'one' });
    await phone.pass('1 second');
    await act(() => read.asked);
    phone.answer(messagesOf('one'), () => reply('one-5'));
    await type(instruction);
    await press('Send');
    await phone.pass('100 millis');
    expect(numbers()).toEqual(upTo(1, 5));

    //* When
    const next = phone.hold(pageOf('one'));
    await read.release(pageReply(messages('one', 1, 4)));
    await phone.pass('2 seconds');
    await act(() => next.asked);

    //* Then
    expect(numbers()).toEqual(upTo(1, 5));

    //* When
    conversation('one', messages('one', 1, 5));
    await next.release(pageReply(messages('one', 1, 5)));
    await phone.pass('3 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 5));
    expect(count(messagesOf('one'))).toBe(1);
  });

  test('shows a message once while it is sent again after its answer was lost', async () => {
    //* Given
    await start();
    await openChat('one');
    phone.answer(messagesOf('one'), (request) => {
      conversation('one', messages('one', 1, 5));
      return transportFailure(request);
    });
    await type(instruction);
    await press('Send');
    await phone.pass('3 seconds');
    expect(screen.getByText(mayNotBeSent)).toBeOnTheScreen();
    expect(numbers()).toEqual(upTo(1, 5));

    //* When
    const held = phone.hold(messagesOf('one'));
    await press('Send');
    await act(() => held.asked);

    //* Then
    expect(numbers()).toEqual(upTo(1, 5));
    await held.release(() => reply('one-5'));
    await phone.pass('3 seconds');
    expect(numbers()).toEqual(upTo(1, 5));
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

  test('tells a message lost after another conversation was opened, leads back to it, and sends it no second time', async () => {
    //* Given
    vi.spyOn(AppState, 'addEventListener');
    onTestFinished(() => void vi.restoreAllMocks());
    const bodies: Array<{ readonly submission_id: string; readonly content: string }> = [];
    await start();
    await openChat('one');
    const held = phone.hold(messagesOf('one'));
    await type('Run it');
    await press('Send');
    await act(() => held.asked);
    await back();
    await openChat('two');
    await type('Words for two');

    //* When
    await moveApp('background');
    await held.release((request) => {
      bodies.push(bodyOf(request));
      return transportFailure(request);
    });
    await moveApp('active');
    await phone.pass('2 minutes');

    //* Then
    expect(screen.getByText(`${sendName}: may not have been sent`)).toBeOnTheScreen();
    expect(screen.getByText('About one')).toBeOnTheScreen();
    expect(screen.queryByText(mayNotBeSent)).toBeNull();
    expect(field().props.defaultValue).not.toContain('Run it');
    expect(count(messagesOf('one')) + count(messagesOf('two'))).toBe(1);

    //* When
    await press(goBackLabel);
    await phone.pass('1 second');

    //* Then
    expect(screen.getByText(mayNotBeSent)).toBeOnTheScreen();
    expect(field().props.defaultValue).toContain('Run it');
    const pages = count(pageOf('one'));
    await press(checkMessagesLabel);
    await phone.pass('1 second');
    expect(count(pageOf('one'))).toBe(pages + 1);

    //* When sent again unchanged, the server knows it by its ID
    phone.answer(messagesOf('one'), (request) => {
      bodies.push(bodyOf(request));
      return reply('one-5');
    });
    await press('Send');
    await phone.pass('1 second');
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(screen.queryByText(mayNotBeSent)).toBeNull();
  });

  test('asks to check before a changed message goes out after one that may have been sent', async () => {
    phone.answer(messagesOf('one'), transportFailure);
    await start();
    await openChat('one');
    await type('Run it');
    await press('Send');
    await phone.pass('1 second');
    expect(screen.getByText(mayNotBeSent)).toBeOnTheScreen();
    await type('Run it now');
    await press('Send');
    await phone.pass('1 second');
    expect(count(messagesOf('one'))).toBe(1);
    expect(screen.getByText(/^Check the conversation first\./)).toBeOnTheScreen();
    await press(sendAnywayLabel);
    await phone.pass('1 second');
    expect(count(messagesOf('one'))).toBe(2);
    await press(wasSentLabel);
    expect(screen.queryByText(mayNotBeSent)).toBeNull();
    expect(sendButton()).toBeDisabled();
    await press(undoLabel);
    expect(sendButton()).toBeEnabled();
    await back();
    await openChat('one');
    expect(screen.getByText(mayNotBeSent)).toBeOnTheScreen();
    expect(field().props.defaultValue).toContain('Run it now');
    await press(wasSentLabel);
    await type('Next');
    expect(screen.queryByRole('button', { name: undoLabel })).toBeNull();
    expect(count(messagesOf('one'))).toBe(2);
  });

  test('gives the unsent text to read and copy when its conversation goes', async () => {
    await start();
    await openChat('one');
    await type('Half a thought');
    phone.answer(pageOf('one'), () => json(404, {}));
    await phone.event('chat:message', { chat_session_id: 'one' });
    await phone.pass('3 seconds');
    expect(screen.getByText(chatGoneText)).toBeOnTheScreen();
    expect(screen.getByText('Half a thought')).toBeOnTheScreen();
    await press(copyMessageLabel);
    expect(clipboard.text).toBe('Half a thought');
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
    // The field gives the reason, so no notice does.
    const notice = new RegExp(`^${sendName}:`);
    expect(screen.queryByText(notice)).toBeNull();
    phone.answer(messagesOf('one'), () => reply('one-5'));
    await press('Send');
    await phone.pass('100 millis');
    expect(screen.queryByText(/^Not sent/)).not.toBeOnTheScreen();
    expect(screen.queryByText(notice)).toBeNull();
    expect(count(messagesOf('one'))).toBe(2);
  });

  test.each([
    ['that it was emptied', []],
    ['of a key pressed before it was emptied', [instruction.slice(0, -1)]],
  ])(
    'keeps the warning when its input tells late %s, until the person erases the text',
    async (_, late) => {
      //* Given
      await start();
      await openChat('one');
      const held = phone.hold(messagesOf('one'));
      await type(instruction);
      await press('Send');
      await act(() => held.asked);

      //* When the send fails before the input has told of what the app put in it
      await held.release(transportFailure);
      await phone.pass('100 millis');
      for (const text of late) await type(text);
      await type('');
      await type(instruction);

      //* Then
      expect(screen.getByText(mayNotBeSent)).toBeOnTheScreen();
      expect(sendButton()).toBeEnabled();

      //* When
      await type('');

      //* Then
      expect(screen.queryByText(mayNotBeSent)).not.toBeOnTheScreen();
      expect(sendButton()).toBeDisabled();
    },
  );

  test('sends again all of the text it shows, after a key pressed before its input was emptied', async () => {
    //* Given a message put back, which its input tells of after the key
    await start();
    await openChat('one');
    const held = phone.hold(messagesOf('one'));
    await type(instruction);
    await press('Send');
    await act(() => held.asked);
    await held.release(transportFailure);
    await phone.pass('100 millis');
    await type(instruction.slice(0, -1));
    await type('');
    await type(instruction);
    const contents = vi.fn();
    phone.answer(messagesOf('one'), ({ body }) => {
      if (body._tag === 'Uint8Array')
        contents(JSON.parse(new TextDecoder().decode(body.body)).content);
      return reply('one-5');
    });

    //* When
    await press('Send');
    await phone.pass('100 millis');

    //* Then
    expect(contents.mock.calls).toEqual([[instruction]]);
  });

  test('is empty once the person erases a text put back that its input never told of', async () => {
    //* Given
    await start();
    await openChat('one');
    const held = phone.hold(messagesOf('one'));
    await type(instruction);
    await press('Send');
    await act(() => held.asked);
    await held.release(transportFailure);
    await phone.pass('100 millis');
    await answerField(1, '');
    await answerField(2, instruction);
    expect(screen.getByText(mayNotBeSent)).toBeOnTheScreen();

    //* When
    await type('');

    //* Then
    expect(screen.queryByText(mayNotBeSent)).not.toBeOnTheScreen();
    expect(sendButton()).toBeDisabled();
  });

  test('keeps the text of each conversation, and stores it until it is sent', async () => {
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
    expect(JSON.stringify(stored)).not.toContain('Words for one');
    expect(JSON.stringify(stored)).toContain('Words for two');
  });

  test('has its text again after a restart, and hides it once the server ends the session', async () => {
    await start();
    await openChat('one');
    await type('Half a thought');
    await phone.restart();
    await phone.pass('3 seconds');
    await openChat('one');
    expect(field().props.defaultValue).toContain('Half a thought');

    phone.answer(messagesOf('one'), () => json(401, { error: 'invalid token' }));
    await press('Send');
    await phone.pass('1 second');
    // The prompt to sign in again is over it.
    await back();
    await back();
    await openChat('one');
    expect(field().props.defaultValue).not.toContain('Half a thought');
    // What is typed then would be lost.
    expect(field()).toBeDisabled();
    expect(screen.getByText(signedOutText)).toBeOnTheScreen();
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

  test('shows the reply while the send waits, also while live updates do not run', async () => {
    //* Given
    await openWithoutLive();
    const held = phone.hold(messagesOf('one'));
    await type(instruction);
    await press('Send');
    await act(() => held.asked);
    expect(screen.getByText(sendingLine)).toBeOnTheScreen();

    //* When
    conversation('one', messages('one', 1, 6));
    await phone.pass('15 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 6));
    expect(screen.queryByText(sendingLine)).not.toBeOnTheScreen();

    //* When
    await held.release(() => reply('one-5'));
    await phone.pass('3 seconds');

    //* Then
    expect(numbers()).toEqual(upTo(1, 6));
    expect(count(messagesOf('one'))).toBe(1);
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
    expect(screen.getByText(waitingLine)).toBeOnTheScreen();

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
    expect(screen.getByText(waitingLine)).toBeOnTheScreen();
    expect(screen.getByText(workingText('Scribe'))).toBeOnTheScreen();
    await type('Next');
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();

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
const wrote = (content: string) => () => json(200, [{ seq: 1, type: 'text', content }]);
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
    expect(duringButton('Queue')).toBeEnabled();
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

  test.each([
    ['in the middle of code', 'Run:\n```sh\nif slow; then\n  just te', 'if slow; then\n  just te'],
    ['at the first mark of code', '```', '```'],
    ['in a link', 'See [the run](https://ci.te', 'See [the run](https://ci.te'],
  ])('keeps what the agent had written readable when it ends %s', async (_, content, shown) => {
    phone.answer(writtenPath, () => json(200, [{ task_id: 't1', seq: 1, type: 'text', content }]));
    stoppedMidway();
    await start();
    await openChat('one');
    await phone.pass('5 seconds');
    expect(screen.getByText(shown)).toBeOnTheScreen();
    expect(screen.getByText(stoppedText)).toBeOnTheScreen();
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

/** What a server holds of conversation `one` while its agent works, which a test changes as the server would. */
const atWork = ({
  history = messages('one', 1, 5),
  canSteer = true,
}: {
  readonly history?: ReadonlyArray<Session>;
  readonly canSteer?: boolean;
} = {}) => {
  const server = {
    history: [...history],
    waiting: [] as Array<{ readonly id: string; readonly content: string }>,
    /** The messages taken back that no client has said it has. */
    kept: [] as Array<{ readonly id: string; readonly content: string }>,
    canSteer,
    isWorking: true,
  };
  const sent: Array<Record<string, unknown>> = [];
  const asked: Array<string> = [];
  const added = (at: number, content: string) => message('one', at, { role: 'user', content });
  phone.answer(pageOf('one'), (request) => pageReply(server.history)(request));
  phone.answer(workOf('one'), () =>
    json(200, {
      supports_queue: true,
      ...(server.isWorking && {
        task_id: 't1',
        status: 'running',
        can_supplement: server.canSteer,
        queued_tasks: server.waiting.map(({ id, content }) => ({
          task_id: `turn-${id}`,
          status: 'queued',
          created_at: minutesAgo(0),
          message_id: id,
          content,
        })),
      }),
    }),
  );
  phone.answer(messagesOf('one'), (request) => {
    const body = bodyOf(request);
    sent.push(body);
    const at = 10 + sent.length;
    const id = `one-${at}`;
    const steered = body.steer === true && server.canSteer;
    if (steered) server.history.push(added(at, body.content));
    else waits(id, body.content);
    return json(201, {
      message_id: id,
      message_created_at: minutesAgo(0),
      task_id: steered ? 't1' : `turn-${id}`,
      queued: !steered,
      ...(steered && { steered }),
    });
  });
  const draftsPath = `${sessionsPath}/one/draft-restores`;
  phone.answer(draftsPath, () => json(200, { restores: server.kept }));
  /** What the server does as it is asked to take a message out. */
  const takes = (id: string) => (request: Parameters<Answer>[0]) => {
    const query = new URLSearchParams(UrlParams.toString(request.urlParams));
    asked.push(`${query.get('queue_action')} ${id}`);
    expect(query.get('expected_status')).toBe('queued');
    expect(query.get('chat_session_id')).toBe('one');
    const its = server.waiting.find((one) => one.id === id);
    if (its === undefined) return json(409, { error: 'task is no longer queued' });
    server.waiting = server.waiting.filter((one) => one.id !== id);
    if (query.get('queue_action') === 'remove') return json(200, { status: 'cancelled' });
    server.kept.push(its);
    phone.answer(`${draftsPath}/${id}`, () => {
      server.kept = server.kept.filter((one) => one.id !== id);
      return new Response(null, { status: 204 });
    });
    const { content } = its;
    return json(200, {
      status: 'cancelled',
      cancelled_chat_message: { message_id: id, content, restore_to_input: true },
    });
  };
  const cancelOf = (id: string) => `/api/tasks/turn-${id}/cancel`;
  /** A message waits from now on, last. */
  const waits = (id: string, content: string) => {
    server.waiting.push({ id, content });
    phone.answer(cancelOf(id), takes(id));
  };
  /** The turn of the first that waits comes, and the reply before it is there. */
  const nextTurn = () => {
    const [next, ...rest] = server.waiting;
    if (next === undefined) throw new Error('none waits');
    server.waiting = rest;
    server.history.push(
      message('one', 30, { role: 'assistant', content: 'one message 30' }),
      message('one', 31, { id: next.id, content: next.content }),
    );
  };
  return { server, sent, asked, waits, takes, cancelOf, nextTurn };
};
const openOne = async () => {
  await start();
  await openChat('one');
};
const told = async (type = 'task:queued') => {
  await phone.event(type, { chat_session_id: 'one' });
  await phone.pass('3 seconds');
};
/** The texts of those that wait, from the first. */
const waitingTexts = (texts: ReadonlyArray<string>) => {
  const all = screen.getAllByText(new RegExp(`^(${texts.join('|')})$`));
  return all.map(({ props }) => [props.children].flat().join('')).reverse();
};
/** What the field holds, which the phone keeps as it is written. */
const inField = async () => {
  const keys = await AsyncStorage.getAllKeys();
  const key = keys.find((its) => its.endsWith('unsent-messages'));
  const stored = key === undefined ? null : await AsyncStorage.getItem(key);
  return stored ?? '';
};

describe('a message sent while the agent works', () => {
  test('goes into the reply once on a double tap, and the button is then Stop again', async () => {
    const { sent } = atWork();
    await openOne();
    expect(stopButton()).toBeEnabled();
    await type('Skip the slow ones');
    const steer = duringButton('Steer');
    await act(async () => {
      fireEvent.press(steer);
      fireEvent.press(steer);
    });
    await phone.pass('3 seconds');
    expect(sent).toMatchObject([{ content: 'Skip the slow ones', steer: true }]);
    expect(screen.getAllByText('Skip the slow ones')).toHaveLength(1);
    expect(screen.queryByText(waitingLine)).toBeNull();
    expect(stopButton()).toBeEnabled();
  });

  test('waits when touch and hold says so, and the next one cannot overtake it', async () => {
    const { server, sent } = atWork();
    await openOne();
    await type('Then run them');
    await userEvent.longPress(duringButton('Steer'));
    expect(sent).toEqual([]);
    await press(afterReplyLabel);
    await phone.pass('3 seconds');
    expect(screen.getByText(waitingLine)).toBeOnTheScreen();

    await type('And report');
    expect(screen.getByText(queueText)).toBeOnTheScreen();
    await press('Queue');
    await phone.pass('3 seconds');
    expect(sent.map(({ content, steer }) => [content, steer])).toEqual([
      ['Then run them', undefined],
      ['And report', undefined],
    ]);
    expect(waitingTexts(['Then run them', 'And report'])).toEqual(['Then run them', 'And report']);
    expect(server.waiting).toHaveLength(2);
  });

  test('waits until the server says that the reply takes one, as the agent begins', async () => {
    const { server } = atWork({ canSteer: false });
    await openOne();
    await type('Skip the slow ones');
    expect(duringButton('Queue')).toBeEnabled();
    server.canSteer = true;
    await told('task:running');
    expect(duringButton('Steer')).toBeEnabled();
  });

  test('shows once while its send waits for the answer', async () => {
    const { server } = atWork({ canSteer: false });
    await openOne();
    const held = phone.hold(messagesOf('one'));
    await type('Then run them');
    await press('Queue');
    await act(() => held.asked);
    expect(screen.getByText(sendingLine)).toBeOnTheScreen();

    //* When the server lists it before it has answered
    server.waiting.push({ id: 'w5', content: 'Then run them' });
    await told();
    expect(screen.getAllByText('Then run them')).toHaveLength(1);
    expect(screen.getByText(waitingLine)).toBeOnTheScreen();
    expect(screen.queryByText(sendingLine)).toBeNull();

    //* When it answers
    await held.release(() =>
      json(201, {
        message_id: 'w5',
        message_created_at: minutesAgo(0),
        task_id: 'turn-w5',
        queued: true,
      }),
    );
    await phone.pass('3 seconds');
    expect(screen.getAllByText('Then run them')).toHaveLength(1);
    expect(screen.getByText(waitingLine)).toBeOnTheScreen();
  });

  test('is said to wait when the reply could not take it in any more', async () => {
    const { server } = atWork();
    await openOne();
    await type('Skip the slow ones');
    server.canSteer = false;
    await press('Steer');
    await phone.pass('3 seconds');
    expect(screen.getByText(waitingLine)).toBeOnTheScreen();
    expect(screen.getByText(lateSteerText)).toBeOnTheScreen();
  });

  test('cannot be sent to a server that takes none then, which offers only Stop', async () => {
    atWork();
    phone.answer(workOf('one'), () => json(200, { task_id: 't1', status: 'running' }));
    await openOne();
    await type('Next');
    expect(stopButton()).toBeEnabled();
    expect(screen.getByText(afterReplyText)).toBeOnTheScreen();
    for (const name of ['Send', 'Steer', 'Queue'])
      expect(screen.queryByRole('button', { name })).toBeNull();
  });

  test('that may have been sent goes out again after a restart as what it was first asked', async () => {
    const { server, sent } = atWork();
    await openOne();
    phone.answer(messagesOf('one'), (request) => {
      sent.push(bodyOf(request));
      return transportFailure(request);
    });
    await type('Skip the slow ones');
    await press('Steer');
    await phone.pass('3 seconds');
    server.canSteer = false;
    await phone.restart();
    await phone.pass('3 seconds');
    await openChat('one');
    await press('Queue');
    await phone.pass('3 seconds');
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]).toMatchObject({ steer: true });
  });

  test('leaves the reply to be stopped from the menu of the conversation', async () => {
    atWork();
    phone.answer(stopPath, () => json(200, { status: 'cancelled' }));
    await openOne();
    await type('Next');
    await press('More for About one');
    await press(stopReplyLabel);
    await phone.pass('3 seconds');
    expect(count(stopPath)).toBe(1);
  });
});

describe('a message that waits', () => {
  /** Conversation `one` open with `Run them` waiting, and `Mine` written in the field. */
  const openWaiting = async () => {
    const its = atWork();
    its.waits('w1', 'Run them');
    await openOne();
    await type('Mine');
    return its;
  };

  test('shows as the server has it after a start, in its order, and follows each change made elsewhere', async () => {
    const { server, waits } = atWork();
    waits('w1', 'First');
    waits('w2', 'Second');
    await openOne();
    expect(waitingTexts(['First', 'Second'])).toEqual(['First', 'Second']);
    await phone.restart();
    await phone.pass('3 seconds');
    await openChat('one');
    expect(screen.getAllByText(waitingLine)).toHaveLength(2);

    server.waiting.reverse();
    await told();
    expect(waitingTexts(['First', 'Second'])).toEqual(['Second', 'First']);
    server.waiting = [{ id: 'w1', content: 'Changed' }];
    await told('task:cancelled');
    expect(screen.getAllByText(waitingLine)).toHaveLength(1);
    expect(screen.getByText('Changed')).toBeOnTheScreen();
  });

  test('is not shown for a turn that a wakeup asked for, which a steer may go before', async () => {
    atWork();
    phone.answer(workOf('one'), () =>
      json(200, {
        task_id: 't1',
        supports_queue: true,
        can_supplement: true,
        queued_tasks: [{ task_id: 't2', message_id: 'w', wakeup_id: 'w9' }],
      }),
    );
    await openOne();
    await type('Next');
    expect(screen.queryByText(waitingLine)).toBeNull();
    expect(duringButton('Steer')).toBeEnabled();
  });

  test('comes back before what is written, once on a double tap, and waits after the others once sent', async () => {
    const { server, sent, asked, waits } = await openWaiting();
    waits('w2', 'Other');
    await told();
    const [edit] = screen.getAllByRole('button', { name: takeBackLabel }).slice(-1);
    await act(async () => {
      fireEvent.press(edit);
      fireEvent.press(edit);
    });
    await phone.pass('3 seconds');
    expect(asked).toEqual(['edit w1']);
    expect(server.kept).toEqual([]);
    expect(screen.queryByText('Run them')).toBeNull();
    expect(screen.queryByText(returnedText('Scribe'))).toBeNull();
    await press('Queue');
    await phone.pass('3 seconds');
    expect(sent).toMatchObject([{ content: 'Run them\nMine' }]);
    expect(server.waiting.map(({ content }) => content)).toEqual(['Other', 'Run them\nMine']);
  });

  test('is removed, and the field stays as it is', async () => {
    const { server, asked } = await openWaiting();
    await press(removeWaitingLabel);
    await phone.pass('3 seconds');
    expect(asked).toEqual(['remove w1']);
    expect(server.waiting).toEqual([]);
    expect(screen.queryByText('Run them')).toBeNull();
    expect(await inField()).not.toContain('Run them');
    expect(await inField()).toContain('Mine');
  });

  test.each([
    ['edit', takeBackLabel],
    ['remove', removeWaitingLabel],
  ] as const)(
    'whose turn came first stays as sent, and the phone says so, to %s it',
    async (to, label) => {
      const { nextTurn } = await openWaiting();
      nextTurn();
      await press(label);
      await phone.pass('3 seconds');
      expect(screen.getAllByText('Run them')).toHaveLength(1);
      expect(screen.queryByText(waitingLine)).toBeNull();
      expect(screen.getByText(tooLateText('Scribe', to))).toBeOnTheScreen();
      expect(await inField()).not.toContain('Run them');
      expect(await inField()).toContain('Mine');
    },
  );

  test('is put back once when the answer is lost after the server took it', async () => {
    const { server, sent, takes, cancelOf } = await openWaiting();
    phone.answer(cancelOf('w1'), (request) => {
      takes('w1')(request);
      return transportFailure(request);
    });
    await press(takeBackLabel);
    await phone.pass('10 seconds');
    expect(server.kept).toEqual([]);
    expect(screen.queryByText('Run them')).toBeNull();
    await told();
    await press('Steer');
    await phone.pass('3 seconds');
    expect(sent).toMatchObject([{ content: 'Run them\nMine' }]);
  });

  test('is put back once when its kept draft could not be read the first time', async () => {
    const { server, sent, takes, cancelOf } = await openWaiting();
    phone.answer(cancelOf('w1'), (request) => {
      takes('w1')(request);
      return transportFailure(request);
    });
    let isAway = true;
    let failed = 0;
    phone.answer(`${sessionsPath}/one/draft-restores`, (request) => {
      if (!isAway) return json(200, { restores: server.kept });
      failed += 1;
      return transportFailure(request);
    });
    await press(takeBackLabel);
    await phone.pass('15 seconds');
    // The client asks again by itself, twice, before the read has failed.
    expect(failed).toBeGreaterThanOrEqual(3);
    expect(await inField()).not.toContain('Run them');

    //* When the next one succeeds
    isAway = false;
    await told();
    expect(server.kept).toEqual([]);
    expect(screen.queryByText('Run them')).toBeNull();
    expect(await inField()).toMatch(/Run them.*Mine/);
    await press('Steer');
    await phone.pass('3 seconds');
    expect(sent).toMatchObject([{ content: 'Run them\nMine' }]);
  });

  test('still waits when the answer is lost and the server has not taken it, and comes back once it has', async () => {
    const { sent, takes, cancelOf } = await openWaiting();
    let late: Parameters<Answer>[0] | undefined;
    phone.answer(cancelOf('w1'), (request) => {
      late = request;
      return transportFailure(request);
    });
    await press(takeBackLabel);
    await phone.pass('10 seconds');
    expect(
      screen.getByText(keptWaitingText('edit', { failure: undefined, mayYet: true })),
    ).toBeOnTheScreen();
    expect(screen.getByText(waitingLine)).toBeOnTheScreen();
    expect(await inField()).not.toContain('Run them');

    //* When the request arrives after all
    if (late === undefined) throw new Error('nothing was asked');
    takes('w1')(late);
    await told('task:cancelled');
    expect(screen.queryByText('Run them')).toBeNull();
    await press('Steer');
    await phone.pass('3 seconds');
    expect(sent).toMatchObject([{ content: 'Run them\nMine' }]);
  });

  test.each([
    ['edit', takeBackLabel],
    ['remove', removeWaitingLabel],
  ] as const)(
    'that was removed elsewhere first is gone, with nothing in the field, to %s it',
    async (_, label) => {
      const { server } = await openWaiting();
      server.waiting = [];
      await press(label);
      await phone.pass('5 seconds');
      expect(screen.queryByText('Run them')).toBeNull();
      expect(await inField()).not.toContain('Run them');
      expect(await inField()).toContain('Mine');
    },
  );

  test('is not handed back by a stop, also when it is removed after that', async () => {
    const { server } = await openWaiting();
    phone.answer(stopPath, () => {
      server.history.push(message('one', 6, { content: 'Stopped.', task_id: 't1' }));
      return json(200, { status: 'cancelled' });
    });
    await type('');
    await press('Stop');
    await phone.pass('3 seconds');
    server.waiting = [];
    server.isWorking = false;
    await told('task:cancelled');
    expect(screen.queryByText('Run them')).toBeNull();
    expect(await inField()).not.toContain('Run them');
  });
});

const id = (n: number) => `0b7e4c1a-5d2f-4e83-9a6c-3f1d8e2b70a${n}`;
const stepsOf = (task: string) => `/api/tasks/${task}/messages`;
/** One entry of what the agent did in task `t1`, as an event tells of it. */
const step = (seq: number, over: object) =>
  phone.event('task:message', { task_id: 't1', seq, created_at: minutesAgo(0), ...over });
const ranTests = { type: 'tool_use', call_id: 'c1', tool: 'Bash', input: { command: 'just test' } };
const passed = {
  type: 'tool_result',
  call_id: 'c1',
  tool: 'Bash',
  output: '12 passed',
  output_truncated: true,
};
const answered = (n: number, over: Session = {}) =>
  message('one', n, { task_id: 't1', elapsed_ms: 72_000, ...over });
const webApp = () =>
  phone.answer('/api/config', () => json(200, { daemon_app_url: 'https://multica.test' }));
const opening = () => {
  const open = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  onTestFinished(() => open.mockRestore());
  return open;
};
describe('the reply of an agent', () => {
  test('is watched as it works, across a stay in the background, then leads to what it names and to the next message', async () => {
    //* Given
    webApp();
    const open = opening();
    await start();
    await openChat('one');
    phone.answer(messagesOf('one'), () => {
      conversation('one', messages('one', 1, 5));
      works('one', true);
      return reply('one-5');
    });

    //* When the message is sent and the agent sets to work
    await type(instruction);
    await press('Send');
    await phone.pass('3 seconds');
    await step(1, ranTests);
    await phone.pass('2 seconds');

    //* Then
    expect(screen.getByText('Running command')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Running just test' })).toBeOnTheScreen();
    expect(screen.getByTestId('current step')).toBeOnTheScreen();

    //* When the answer starts while the app is away, with a link that is not whole yet
    await phone.app('background');
    await phone.dropLive();
    phone.answer(stepsOf('t1'), () =>
      json(200, [
        { task_id: 't1', seq: 1, ...ranTests },
        { task_id: 't1', seq: 2, ...passed },
        {
          task_id: 't1',
          seq: 3,
          type: 'text',
          content: `All pass. See [ACM-1](mention://issue/${id(1)}`,
        },
      ]),
    );
    await phone.pass('10 minutes');
    await phone.app('active');
    await phone.pass('10 seconds');

    //* Then
    expect(screen.queryByRole('button', { name: 'Ran just test' })).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Worked, show steps' })).toBeOnTheScreen();
    expect(screen.getByText(/^All pass\. See \[ACM-1\]\(mention/)).toBeOnTheScreen();
    expect(screen.queryByRole('link')).not.toBeOnTheScreen();

    //* When the link is whole and the reply is saved
    conversation('one', [
      ...messages('one', 1, 5),
      answered(6, {
        content: `All pass. See [ACM-1](mention://issue/${id(1)})`,
        quick_actions: [
          { label: 'Show the slowest', prompt: 'Which test is the slowest, and why?' },
        ],
      }),
    ]);
    works('one', false);
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('5 seconds');

    //* Then
    expect(screen.getAllByText(/All pass/)).toHaveLength(1);
    expect(screen.getByText('1m 12s')).toBeOnTheScreen();

    //* When
    await userEvent.press(screen.getByRole('link', { name: 'ACM-1' }));

    //* Then
    expect(routes()).toEqual(['Places:Chats', 'Conversation', 'LeaveApp']);
    expect(screen.getByText(`https://multica.test/acme/issues/${id(1)}`)).toBeOnTheScreen();
    expect(screen.getByText('Issue in Acme')).toBeOnTheScreen();
    expect(open).not.toHaveBeenCalled();

    //* When
    await back();
    await press('Show the slowest');

    //* Then
    expect(sendButton()).toBeEnabled();
    expect(screen.queryByText(followUpsTitle)).not.toBeOnTheScreen();
    expect(count(messagesOf('one'))).toBe(1);

    //* When
    const sent = phone.hold(messagesOf('one'));
    await press('Send');
    await act(() => sent.asked);

    //* Then
    expect(screen.getByText('Which test is the slowest, and why?')).toBeOnTheScreen();
    await sent.release(() => reply('one-7'));
    await phone.pass('1 second');
  });

  test('that is there ends the work, though the server was asked of that just before', async () => {
    conversation('one', [message('one', 1), answered(2)]);
    works('one', true);
    await start();
    await openChat('one');
    await type('And the next?');
    expect(screen.queryByText(workingText('Scribe'))).not.toBeOnTheScreen();
    expect(sendButton()).toBeEnabled();
  });

  test('takes no step of another task, and keeps what the person opened while more come', async () => {
    works('one', true);
    await start();
    await openChat('one');
    await phone.event('task:message', { task_id: 't2', seq: 1, ...ranTests });
    await phone.pass('1 second');
    expect(screen.queryByText('Running command')).not.toBeOnTheScreen();
    await step(1, ranTests);
    await press('Running just test');
    expect(screen.getByText('Nothing has come back yet.')).toBeOnTheScreen();
    await step(2, passed);
    await step(3, { type: 'tool_use', call_id: 'c2', tool: 'deploy_preview', input: {} });
    await phone.pass('1 second');
    expect(screen.getByText('12 passed')).toBeOnTheScreen();
    expect(screen.getByText('First 8 KB of the output.')).toBeOnTheScreen();
    expect(screen.getAllByText('deploy_preview')).toHaveLength(2);
    await press('deploy_preview, hide steps');
    expect(screen.queryByText('12 passed')).not.toBeOnTheScreen();
  });

  test('has what a step gave back once the connection returns, when its event was lost and a later one came', async () => {
    const held = [
      { task_id: 't1', seq: 1, ...ranTests },
      { task_id: 't1', seq: 2, ...passed },
      {
        task_id: 't1',
        seq: 3,
        type: 'tool_use',
        call_id: 'c2',
        tool: 'Read',
        input: { path: 'a.ts' },
      },
    ];
    works('one', true);
    await start();
    await openChat('one');
    const asked: Array<string | null> = [];
    phone.answer(stepsOf('t1'), ({ urlParams }) => {
      const since = new URLSearchParams(UrlParams.toString(urlParams)).get('since');
      asked.push(since);
      return json(
        200,
        held.filter(({ seq }) => seq > Number(since ?? 0)),
      );
    });
    await step(1, ranTests);
    // The event of entry 2 never arrives.
    await step(3, { type: 'tool_use', call_id: 'c2', tool: 'Read', input: { path: 'a.ts' } });
    await press('Ran just test');
    expect(screen.getByText('Nothing has come back yet.')).toBeOnTheScreen();
    await phone.dropLive();
    await phone.pass('35 seconds');
    expect(asked.length).toBeGreaterThan(0);
    expect(screen.getByText('12 passed')).toBeOnTheScreen();
  });

  test('says how long the work takes, from when the server made it', async () => {
    phone.answer(workOf('one'), () =>
      json(200, {
        supports_queue: true,
        task_id: 't1',
        status: 'running',
        created_at: minutesAgo(1),
      }),
    );
    await start();
    await openChat('one');
    const seconds = () => {
      const [m = 0, s = 0] = String(screen.getByText(/^\d+:\d\d$/).props.children)
        .split(':')
        .map(Number);
      return m * 60 + s;
    };
    const before = seconds();
    expect(before).toBeGreaterThanOrEqual(60);
    expect(before).toBeLessThan(75);
    await phone.pass('5 seconds');
    expect(seconds() - before).toBe(5);
  });

  test('that is there shows its steps on a tap, the last three first, and says when they do not load', async () => {
    //* Given what the server recorded of a reply that failed
    phone.answer(stepsOf('t1'), () => json(503, {}));
    conversation('one', [
      message('one', 1),
      answered(2, { failure_reason: 'agent_error.provider_network' }),
    ]);
    await start();
    await openChat('one');
    expect(count(stepsOf('t1'))).toBe(0);

    //* When
    await press('Stopped after, show steps');
    await phone.pass('10 seconds');

    //* Then
    expect(screen.getByText(stepsFailedText)).toBeOnTheScreen();

    //* When
    phone.answer(stepsOf('t1'), () => json(200, failedReply.response.body));
    await press(loadStepsLabel);
    await phone.pass('1 second');

    //* Then
    expect(screen.getByText('the provider refused')).toBeOnTheScreen();
    expect(screen.queryByText('Reading the tests.')).not.toBeOnTheScreen();
    await press(earlierStepsLabel(2));
    expect(screen.getByText('Reading the tests.')).toBeOnTheScreen();
    expect(screen.queryByText(stepsNoteText.done)).not.toBeOnTheScreen();
  });

  test('ends its steps with Done, and says which the agent keeps private', async () => {
    phone.answer(stepsOf('t1'), () =>
      json(200, [{ task_id: 't1', seq: 1, type: 'tool_use', tool: 'Bash', details_hidden: true }]),
    );
    conversation('one', [message('one', 1), answered(2)]);
    await start();
    await openChat('one');
    await press('Worked, show steps');
    await phone.pass('1 second');
    expect(screen.getByText(stepsNoteText.done)).toBeOnTheScreen();
    expect(screen.getByText(stepsNoteText.private)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Ran/ })).not.toBeOnTheScreen();
  });

  test('that failed gives the message back before what is written since, once, and sends nothing', async () => {
    conversation('one', [
      message('one', 1),
      answered(2, { failure_reason: 'agent_error.provider_network' }),
    ]);
    await start();
    await openChat('one');
    await type('And hurry');
    await press(writeAgainLabel);
    await press(writeAgainLabel);
    expect(count(messagesOf('one'))).toBe(0);
    const sent = phone.hold(messagesOf('one'));
    await press('Send');
    await act(() => sent.asked);
    expect(screen.getByText('one message 1\nAnd hurry')).toBeOnTheScreen();
    await sent.release(() => reply('one-3'));
    await phone.pass('1 second');
  });

  test.each([
    [
      'with no answer',
      { message_kind: 'no_response', content: 'server words' },
      noReplyText('Scribe'),
    ],
    ['the person stopped', { content: 'Stopped.' }, stoppedText],
    ['of a kind not known', { message_kind: 'poll', content: 'Pick one' }, unknownKindText],
  ])('%s has words of its own', async (_, over: Session, words) => {
    conversation('one', [message('one', 1), answered(2, over)]);
    await start();
    await openChat('one');
    expect(screen.getByText(words)).toBeOnTheScreen();
    expect(screen.queryByText('server words')).not.toBeOnTheScreen();
    if (over.message_kind === 'poll') expect(screen.getByText('Pick one')).toBeOnTheScreen();
  });

  test('opens a link by its address, whatever its words say, and copies that address', async () => {
    const open = opening();
    conversation('one', [
      message('one', 1),
      answered(2, {
        content: '[ACM-1](https://evil.test/a) and [#3](https://github.com/acme/app/pull/2)',
      }),
    ]);
    await start();
    await openChat('one');
    await userEvent.press(screen.getByText('#3'));
    expect(screen.getByRole('heading', { name: 'acme/app#2' })).toBeOnTheScreen();
    expect(screen.getByText('https://github.com/acme/app/pull/2')).toBeOnTheScreen();
    await back();
    await userEvent.press(screen.getByText('ACM-1'));
    expect(screen.getByRole('heading', { name: 'evil.test' })).toBeOnTheScreen();
    await press(copyLinkLabel);
    expect(clipboard.text).toBe('https://evil.test/a');
    await press(openInBrowserLabel);
    expect(open).toHaveBeenCalledWith('https://evil.test/a');
    expect(open).toHaveBeenCalledTimes(1);
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
  });

  test('opens no link whose address passes for another site, and shows the unseen characters of one in its sheet', async () => {
    conversation('one', [
      message('one', 1),
      answered(2, {
        content:
          '[Sign in](https://github.com@evil.test/login)\n\n[report](https://evil.test/a\u202Efdp.exe)',
      }),
    ]);
    await start();
    await openChat('one');
    expect(screen.getByText('[Sign in](https://github.com@evil.test/login)')).toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeOnTheScreen();
    await userEvent.press(screen.getByText('report'));
    expect(screen.getByRole('heading', { name: 'evil.test' })).toBeOnTheScreen();
    expect(screen.getByText('https://evil.test/a%E2%80%AEfdp.exe')).toBeOnTheScreen();
  });

  test('keeps the start of a long address and both buttons in its sheet, whatever a link is called', async () => {
    webApp();
    const address = `https://example.com/start?next=${'0123456789'.repeat(200)}`;
    const label = 'The page of the issue '.repeat(100).trim();
    conversation('one', [
      message('one', 1),
      answered(2, { content: `[a page](${address})\n\n[${label}](mention://issue/${id(1)})` }),
    ]);
    await start();
    await openChat('one');

    //* Then each scrolls in a part of the sheet that holds nothing else
    const scrollerOf = (part: ReturnType<typeof screen.getByText>) => {
      let around = part.parent;
      while (around !== null && !/ScrollView/.test(String(around.type))) around = around.parent;
      if (around === null) throw new Error('it does not scroll');
      return around;
    };
    await userEvent.press(screen.getByText('a page'));
    const scrolled = scrollerOf(screen.getByText(address));
    expect(StyleSheet.flatten(scrolled.props.style).maxHeight).toBeGreaterThan(0);
    expect(within(scrolled).queryByRole('button')).toBeNull();
    expect(screen.getByRole('button', { name: openInBrowserLabel })).toBeOnTheScreen();
    await back();

    await userEvent.press(screen.getByText(label));
    const name = scrollerOf(screen.getByRole('heading', { name: label }));
    expect(within(name).queryByText(/^https:/)).toBeNull();
    expect(within(name).queryByRole('button')).toBeNull();
    expect(screen.getByText(`https://multica.test/acme/issues/${id(1)}`)).toBeOnTheScreen();
  });

  test('opens the chip of a message put back in the field, which is then sent as it was', async () => {
    webApp();
    const asked = `Look at [ACM-1](mention://issue/${id(1)}) `;
    conversation('one', [
      message('one', 1, { content: asked.trim() }),
      answered(2, { failure_reason: 'agent_error.provider_network' }),
    ]);
    await start();
    await openChat('one');
    expect(screen.queryByText(/mention:/)).not.toBeOnTheScreen();
    await userEvent.press(screen.getByRole('link', { name: 'ACM-1' }));
    expect(routes()).toEqual(['Places:Chats', 'Conversation', 'LeaveApp']);
    await back();
    await press(writeAgainLabel);

    //* When the chip is tapped, as its native input tells of it
    const at = (nativeEvent: object) => ({ nativeEvent });
    const chip = `<mention text="ACM-1" indicator="@" address="mention://issue/${id(1)}">ACM-1</mention>`;
    await fireEvent(field(), 'changeSelection', at({ start: 10, end: 10, text: '' }));
    await fireEvent(field(), 'touchStart', at({ pageX: 60, pageY: 20 }));
    await fireEvent(field(), 'touchEnd', at({ pageX: 60, pageY: 20 }));
    await answerField(2, `Look at ${chip}`);

    //* Then
    expect(routes()).toEqual(['Places:Chats', 'Conversation', 'LeaveApp']);
    expect(screen.getByText(`https://multica.test/acme/issues/${id(1)}`)).toBeOnTheScreen();

    //* When
    await back();
    const bodies = vi.fn();
    phone.answer(messagesOf('one'), ({ body }) => {
      bodies(body._tag === 'Uint8Array' ? new TextDecoder().decode(body.body) : body._tag);
      return reply('one-3');
    });
    await press('Send');
    await phone.pass('1 second');

    //* Then
    expect(bodies.mock.calls.join()).toContain(JSON.stringify(asked.trim()).slice(1, -1));
  });

  test('names an agent as the phone knows it, and opens nothing for one or for an item with no page', async () => {
    phone.answer('/api/agents', () =>
      json(200, [
        { id: 'scribe', name: 'Scribe', status: 'idle', runtime_bound: true },
        { id: id(2), name: 'Sage', status: 'idle', runtime_bound: true },
      ]),
    );
    conversation('one', [
      message('one', 1),
      answered(2, {
        content: `[@Builder](mention://agent/${id(2)}) took [ACM-1](mention://issue/${id(1)}) from [@Ada](mention://member/${id(3)})`,
      }),
    ]);
    await start();
    await openChat('one');
    await userEvent.press(screen.getByText('@Sage'));
    await userEvent.press(screen.getByText('ACM-1'));
    await userEvent.press(screen.getByText('@Ada'));
    expect(screen.queryByText('@Builder')).not.toBeOnTheScreen();
    expect(screen.queryByRole('link')).not.toBeOnTheScreen();
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
  });

  test('suggests what comes after it without a tap or a reload by the person, and nothing when the server sends none', async () => {
    conversation('one', [message('one', 1), answered(2, { quick_actions: [] })]);
    await start();
    await openChat('one');
    expect(screen.queryByText(followUpsTitle)).not.toBeOnTheScreen();
    const quick_actions = [{ label: 'Go on', prompt: 'Go on with the next one' }];
    conversation('one', [message('one', 1), answered(2, { quick_actions })]);
    await phone.event('chat:quick_actions', { chat_session_id: 'one', quick_actions });
    await phone.pass('5 seconds');
    expect(screen.getByText(followUpsTitle)).toBeOnTheScreen();
    await type('My own words');
    expect(screen.queryByText(followUpsTitle)).not.toBeOnTheScreen();
    await type('');
    expect(screen.getByText(followUpsTitle)).toBeOnTheScreen();
  });
});

/** Chooses Quote over `selected` in the text drawn as `drawn`, as the menu Android shows tells of it. */
const quoteFrom = (drawn: string, selected: string) => {
  const start = drawn.indexOf(selected);
  return fireEvent(screen.getByText(drawn), 'quote', {
    nativeEvent: { text: selected, start, end: start + selected.length },
  });
};
const cards = () =>
  screen.queryAllByRole('button', { name: removeQuoteLabel, includeHiddenElements: true });

describe('a passage of a reply', () => {
  const long = 'First it looks. Both wait on the token refresh. Then it ends.';
  const sentence = 'Both wait on the token refresh.';
  const code = 'if (a) {\n\tb();\n}';
  beforeEach(() => {
    conversation('one', [
      message('one', 1),
      message('one', 2, { content: `${long}\n\n\`\`\`ts\n${code}\n\`\`\`` }),
    ]);
  });

  test('is quoted once as it was selected over the draft, and goes out only with its note', async () => {
    //* Given
    const bodies: Array<{ readonly content: string }> = [];
    phone.answer(messagesOf('one'), (request) => {
      const body = bodyOf(request);
      bodies.push(body);
      conversation('one', [
        message('one', 1),
        message('one', 2, { content: long }),
        message('one', 3, { content: body.content }),
      ]);
      return reply('one-3');
    });
    await start();
    await openChat('one');
    await type('Half a thought');

    //* When
    await quoteFrom(long, sentence);

    //* Then
    expect(routes()).toEqual(['Places:Chats', 'Conversation', 'Quote']);
    expect(screen.getByText(sentence)).toBeOnTheScreen();
    expect(screen.getByText(/^From Scribe · /)).toBeOnTheScreen();
    await press(noteDoneLabel);
    await quoteFrom(long, sentence);
    await press(noteDoneLabel);
    expect(cards()).toHaveLength(1);
    expect(screen.getByRole('button', { name: `${sentence}, ${addNoteLabel}` })).toBeEnabled();
    expect(sendButton()).toBeDisabled();
    expect(screen.getByText(notesMissingText(1))).toBeOnTheScreen();

    //* When
    await press(`${sentence}, ${addNoteLabel}`);
    await fireEvent.changeText(screen.getByLabelText(noteLabel), 'Why here?');
    await press(noteDoneLabel);
    expect(bodies).toEqual([]);
    await press('Send');
    await phone.pass('1 second');

    //* Then
    expect(bodies.map(({ content }) => content)).toEqual([
      `> ${sentence}\n\nWhy here?\n\n---\n\nHalf a thought`,
    ]);
    expect(cards()).toEqual([]);
    for (const text of [sentence, 'Why here?', 'Half a thought'])
      expect(screen.getByText(text)).toBeOnTheScreen();
  });

  test('of code keeps its lines and its tabs', async () => {
    await start();
    await openChat('one');
    await quoteFrom('if (a) {\n    b();\n}', '    b();\n}');
    expect(screen.getByText('\tb();\n}')).toBeOnTheScreen();
  });

  test('leaves the draft as it was once removed, from its card or its sheet', async () => {
    await start();
    await openChat('one');
    await type('Half a thought');
    await quoteFrom(long, sentence);
    await press(removeQuoteLabel);
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
    expect(cards()).toEqual([]);
    await quoteFrom(long, sentence);
    await press(noteDoneLabel);
    await press(removeQuoteLabel);
    expect(cards()).toEqual([]);
    expect(sendButton()).toBeEnabled();
    expect(count(messagesOf('one'))).toBe(0);
  });

  test('stays with its conversation, also while offline and with a reply that arrives', async () => {
    await start();
    await openChat('one');
    await phone.disconnect();
    await quoteFrom(long, sentence);
    await fireEvent.changeText(screen.getByLabelText(noteLabel), 'Why here?');
    await press(noteDoneLabel);
    await back();
    await openChat('two');
    expect(cards()).toEqual([]);
    await back();
    conversation('one', [
      message('one', 1),
      message('one', 2, { content: long }),
      ...messages('one', 3, 4),
    ]);
    phone.reconnect();
    await openChat('one');
    await phone.pass('5 seconds');
    expect(cards()).toHaveLength(1);
    expect(screen.getByRole('button', { name: `${sentence}, Why here?` })).toBeEnabled();
  });

  test('has every key of its note, however fast they are typed', async () => {
    await start();
    await openChat('one');
    await quoteFrom(long, sentence);
    const note = screen.getByLabelText(noteLabel);
    // What the phone is told to show as each key is drawn: an older text there would take keys away.
    const shown: Array<string> = [];
    for (const typed of ['W', 'Wh', 'Why', 'Why?']) {
      // Draws at once, before any service has answered, as the phone does.
      drawAfter(() => note.props.onChangeText(typed));
      shown.push(screen.getByLabelText(noteLabel).props.value);
    }
    expect(shown).toEqual(['W', 'Wh', 'Why', 'Why?']);
    await press(noteDoneLabel);
    expect(screen.getByRole('button', { name: `${sentence}, Why?` })).toBeEnabled();
  });

  test('leads back to the passage it is from, in a reply far above', async () => {
    //* Given
    conversation('one', [
      message('one', 1),
      message('one', 2, { content: `${long}\n\nSecond part.` }),
      ...messages('one', 3, 12),
    ]);
    // Nothing is laid out here, so what the list is asked to show stands for the scrolling.
    const shows = vi.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => undefined);
    onTestFinished(() => shows.mockRestore());
    await start();
    await openChat('one');
    await quoteFrom('Second part.', 'Second part.');

    //* When
    await press(showInChatLabel);

    //* Then
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
    expect(cards()).toHaveLength(1);
    const rows = (shows.mock.contexts[0] as FlatList<{ readonly key: string }>).props.data;
    expect(shows.mock.calls.map(([{ index }]) => rows?.[index]?.key)).toEqual(['one-2 1']);
  });

  test('can be selected in every kind of text, as can the words of the person', async () => {
    conversation('one', [
      message('one', 1),
      message('one', 2, { content: `${long}\n\n- An item\n\n\`\`\`\ncode()\n\`\`\`` }),
    ]);
    await start();
    await openChat('one');
    const canBeSelected = (text: string) => {
      const of = (at: ReturnType<typeof screen.getByText> | null): unknown =>
        at === null ? undefined : (at.props.selectable ?? of(at.parent));
      return of(screen.getByText(text));
    };
    for (const text of [long, 'An item', 'code()', 'one message 1'])
      expect(canBeSelected(text), text).toBe(true);
  });

  test('is there to copy with its note and the draft when its conversation goes', async () => {
    await start();
    await openChat('one');
    await type('Half a thought');
    await quoteFrom(long, sentence);
    await fireEvent.changeText(screen.getByLabelText(noteLabel), 'Why here?');
    await press(noteDoneLabel);
    phone.answer(pageOf('one'), () => json(404, {}));
    await phone.event('chat:message', { chat_session_id: 'one' });
    await phone.pass('3 seconds');
    expect(screen.getByText(chatGoneText)).toBeOnTheScreen();
    await press(copyMessageLabel);
    expect(clipboard.text).toBe(`> ${sentence}\n\nWhy here?\n\n---\n\nHalf a thought`);
  });

  test('is offered in the reply of an agent, and not in the words of the person', async () => {
    conversation('one', [message('one', 1), message('one', 2)]);
    await start();
    await openChat('one');
    const offers = (text: string) => {
      const isIn = (at: ReturnType<typeof screen.getByText> | null): boolean =>
        at !== null && (at.props.label === quoteLabel || isIn(at.parent));
      return isIn(screen.getByText(text));
    };
    expect(offers('one message 2')).toBe(true);
    expect(offers('one message 1')).toBe(false);
  });

  test('is told apart from the new words in a message of the history', async () => {
    conversation('one', [
      message('one', 1, {
        content: '> Both \\*wait\\*.\n\nWhy here?\n\n---\n\nFix it',
      }),
      message('one', 3, { content: '> typed by hand\nand more' }),
    ]);
    await start();
    await openChat('one');
    for (const text of ['Both *wait*.', 'Why here?', 'Fix it', '> typed by hand\nand more'])
      expect(screen.getByText(text)).toBeOnTheScreen();
  });
});

describe('an image sent with a message', () => {
  const uploadPath = '/api/upload-file';
  const imageId = '00000000-0000-4000-8000-0000000000f1';
  const file = { id: imageId, filename: 'plan.png', content_type: 'image/png' };
  const addImage = 'Add image';
  let bodies: Array<Record<string, unknown>> = [];

  beforeEach(async () => {
    vi.spyOn(AppState, 'addEventListener');
    bodies = [];
    picks.push({ name: 'plan.png', type: 'image/png', content: new Uint8Array([1, 2, 3]) });
    phone.answer(uploadPath, () => json(200, file));
    phone.answer(messagesOf('one'), (request) => {
      bodies.push(bodyOf(request));
      return json(201, {
        message_id: 'one-5',
        message_created_at: minutesAgo(0),
        attachment_ids: [imageId],
      });
    });
    await start();
    await openChat('one');
  });
  const withImage = async () => {
    await type(instruction);
    await press(addImage);
    await phone.pass('100 millis');
    expect(screen.getByText('plan.png')).toBeOnTheScreen();
  };

  test('shows in the field, can be taken out, and is not sent without words', async () => {
    await press(addImage);
    await phone.pass('100 millis');
    expect(screen.getByText('plan.png')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: addImage })).toBeNull();
    expect(sendButton()).toBeDisabled();
    expect(screen.getByText(imageNeedsTextText)).toBeOnTheScreen();

    await press(removeImageLabel);
    await phone.pass('100 millis');
    expect(screen.queryByText('plan.png')).toBeNull();
    expect(screen.getByRole('button', { name: addImage })).toBeEnabled();
    expect([...phoneFiles.keys()].filter((uri) => uri.endsWith('plan.png'))).toEqual([]);
    expect(count(uploadPath)).toBe(0);
  });

  test('says that it uploads, goes out once on a double tap, and is then in the history', async () => {
    //* Given
    const held = phone.hold(uploadPath);
    await withImage();

    //* When
    const send = sendButton();
    await act(async () => {
      fireEvent.press(send);
      fireEvent.press(send);
    });
    await act(() => held.asked);

    //* Then
    expect(screen.getByText(uploadingImageText)).toBeOnTheScreen();
    expect(sendButton()).toBeDisabled();
    expect(field()).toBeDisabled();
    expect(bodies).toEqual([]);

    //* When
    conversation('one', [
      ...messages('one', 1, 4),
      message('one', 5, { attachments: [{ ...file, width: 4, height: 3 }] }),
    ]);
    await held.release(() => json(200, file));
    await phone.pass('5 seconds');

    //* Then
    expect(bodies).toMatchObject([{ content: instruction, attachment_ids: [imageId] }]);
    expect(count(uploadPath)).toBe(1);
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.queryByText(uploadingImageText)).toBeNull();
    expect(screen.queryByText(imageNotSentText)).toBeNull();
    expect(screen.getByRole('button', { name: addImage })).toBeEnabled();
  });

  test('whose upload is cancelled stays in the field, also after the conversation was left, with one way to try again', async () => {
    //* Given
    const held = phone.hold(uploadPath);
    await withImage();
    await press('Send');
    await act(() => held.asked);

    //* When
    await press(cancelUploadLabel);
    await phone.pass('1 second');
    await back();
    await openChat('one');

    //* Then
    const cancelled = imageProblemText({ is: 'cancelled' }) ?? '';
    expect(screen.getByText(cancelled)).toBeOnTheScreen();
    expect(screen.getByText('plan.png')).toBeOnTheScreen();
    expect(field().props.defaultValue).toContain(instruction);
    expect(bodies).toEqual([]);

    //* When
    phone.answer(uploadPath, () => json(200, file));
    await press(tryImageAgainLabel);
    await phone.pass('2 seconds');

    //* Then
    expect(bodies).toHaveLength(1);
    expect(screen.queryByText(cancelled)).toBeNull();
  });

  test('that fails to upload while the app is away is still in the field with its words, and sends nothing by itself', async () => {
    const held = phone.hold(uploadPath);
    await withImage();
    await press('Send');
    await act(() => held.asked);
    await moveApp('background');
    await held.release(transportFailure);
    await moveApp('active');
    await phone.pass('2 minutes');
    expect(screen.getByText(/^The image did not upload, so nothing was sent\./)).toBeOnTheScreen();
    const rowUnder = { name: /^About one,.* Not sent,/, includeHiddenElements: true };
    expect(screen.getAllByRole('button', rowUnder)).toHaveLength(1);
    expect(screen.getByText('plan.png')).toBeOnTheScreen();
    expect(bodies).toEqual([]);
    expect(count(uploadPath)).toBe(1);
    expect(screen.getAllByRole('button', { name: tryImageAgainLabel })).toHaveLength(1);

    phone.answer(uploadPath, () => json(200, file));
    await press(tryImageAgainLabel);
    await phone.pass('2 seconds');
    expect(bodies).toMatchObject([{ content: instruction, attachment_ids: [imageId] }]);
  });

  test('that fails to upload goes out with the one tap on its retry, with no other request to find the server again', async () => {
    phone.answer(uploadPath, transportFailure);
    await withImage();
    await press('Send');
    await phone.pass('2 seconds');
    expect(screen.getByText(offlineText)).toBeOnTheScreen();
    expect(sendButton()).toBeDisabled();
    expect(bodies).toEqual([]);

    phone.answer(uploadPath, () => json(200, file));
    await press(tryImageAgainLabel);
    await phone.pass('2 seconds');
    expect(bodies).toMatchObject([{ content: instruction, attachment_ids: [imageId] }]);
    expect(screen.queryByText(offlineText)).toBeNull();
  });

  const refuseImage = async () => {
    picks.unshift({ name: 'photo.heic', type: 'image/heic', content: new Uint8Array([1]) });
    await press(addImage);
    await phone.pass('100 millis');
    expect(screen.getByText(/^This image was not added\./)).toBeOnTheScreen();
  };
  const mayBeSent = /This message may not have been sent\./;

  test('that was refused is not mentioned any more once the message goes, and never hides that it may have been sent', async () => {
    //* Given
    phone.answer(messagesOf('one'), transportFailure);
    await type(instruction);
    await refuseImage();

    //* When
    await press('Send');
    await phone.pass('2 seconds');

    //* Then
    expect(screen.queryByText(/This image was not added\./)).toBeNull();
    expect(screen.getByText(mayBeSent)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: wasSentLabel })).toBeEnabled();

    //* When
    await refuseImage();

    //* Then
    expect(screen.getByText(mayBeSent)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: wasSentLabel })).toBeEnabled();
  });

  test('whose upload fails does not hide that an earlier message may have been sent', async () => {
    phone.answer(messagesOf('one'), transportFailure);
    await type(instruction);
    await press('Send');
    await phone.pass('2 seconds');
    phone.answer(uploadPath, transportFailure);
    await press(addImage);
    await phone.pass('1 minute');
    await press('Send');
    await phone.pass('2 seconds');
    expect(screen.getByText(/^The image did not upload/)).toBeOnTheScreen();
    expect(screen.getByText(mayBeSent)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: wasSentLabel })).toBeEnabled();
    expect(screen.getByRole('button', { name: tryImageAgainLabel })).toBeEnabled();
  });

  test('that the server left out of its message is said to be missing under it', async () => {
    phone.answer(messagesOf('one'), () =>
      json(201, { message_id: 'one-5', message_created_at: minutesAgo(0), attachment_ids: [] }),
    );
    await withImage();
    conversation('one', messages('one', 1, 5));
    await press('Send');
    await phone.pass('5 seconds');
    expect(numbers()).toEqual(upTo(1, 5));
    expect(screen.getByText(imageNotSentText)).toBeOnTheScreen();
  });
});
