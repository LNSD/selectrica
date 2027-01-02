/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  actionName,
  allArchived,
  archivedText,
  archivedTitle,
  chatActionLabel,
  chatGoneText,
  deleteChatLabel,
  deletedText,
  deleteText,
  deleteTitle,
  holdLabel,
  isArchivedText,
  keepChatLabel,
  messageLabel,
  noTitleText,
  noteDoneLabel,
  openChatLabel,
  pinnedTitle,
  recentTitle,
  removeQuoteLabel,
  saveTitleLabel,
  showMoreArchived,
  stillWorkingTitle,
  titleLabel,
  undoLabel,
} from '../../src/app/chats/messages';
import { type Answer, json, transportFailure } from '../../src/client/test-transport';
import { renameName, verbNames } from '../../src/services/chat-actions';
import { controlledPhone } from './controlled-phone';
import { press, routes, scrollerOf, type Touch, touchEvent } from './helpers';
import { navigation, openUrl } from './render-app';
import { signedIn } from './signed-in';

// What a person does to a conversation from the list, over the app's own services and a server that keeps what it is told.
// How the row moves under a real finger, and what a scroll and Android's Back do to it, are device checks.

const now = new Date(2026, 11, 21, 12, 0);
const phone = controlledPhone(now);
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

interface Chat {
  readonly id: string;
  readonly title: string;
  readonly agent_id: string;
  readonly status: 'active' | 'archived';
  readonly pinned: boolean;
  readonly unread_count: number;
  readonly last_message: { readonly created_at: string };
  readonly updated_at: string;
}
const chat = (id: string, minutes: number, over: Partial<Chat> = {}): Chat => ({
  id,
  title: `About ${id}`,
  agent_id: 'scribe',
  status: 'active',
  pinned: false,
  unread_count: 0,
  last_message: { created_at: minutesAgo(minutes) },
  updated_at: minutesAgo(minutes),
  ...over,
});

const sessionsPath = '/api/chat/sessions';
/** What the server has, in the order it lists them, and the changes it was sent. */
let server: ReadonlyArray<Chat> = [];
let changes: Array<string> = [];
const changeOf: {
  readonly [part: string]: (body: Partial<Chat> & { archived?: boolean }) => object;
} = {
  '': ({ title }) => ({ title, updated_at: new Date().toISOString() }),
  '/pin': ({ pinned }) => ({ pinned }),
  '/archive': ({ archived }) => ({
    status: archived ? 'archived' : 'active',
    updated_at: new Date().toISOString(),
  }),
};
/** Takes a change of one conversation, as the server does. */
const takes =
  (id: string, part: string): Answer =>
  ({ method, body }) => {
    const sent =
      method === 'DELETE'
        ? {}
        : JSON.parse(new TextDecoder().decode((body as unknown as { body: Uint8Array }).body));
    changes.push(`${method} ${id}${part} ${JSON.stringify(sent)}`);
    if (method === 'DELETE') {
      server = server.filter((its) => its.id !== id);
      return new Response(null, { status: 204 });
    }
    server = server.map((its) => (its.id === id ? { ...its, ...changeOf[part](sent) } : its));
    const after = server.find((its) => its.id === id);
    return after === undefined ? json(404, {}) : json(200, after);
  };
const parts = Object.keys(changeOf);
const pathOf = (id: string, part = '') => `${sessionsPath}/${id}${part}`;
/** Counts and refuses a change, or loses the word of it. */
const refuses =
  (answer: Answer): Answer =>
  (request) => {
    changes.push(request.method);
    return answer(request);
  };
const serve = (...chats: ReadonlyArray<Chat>) => {
  server = chats;
  phone.answer(sessionsPath, () => json(200, server));
  for (const { id } of chats)
    for (const part of parts) phone.answer(pathOf(id, part), takes(id, part));
};
const works = (id: string) =>
  phone.answer(pathOf(id, '/pending-task'), () => json(200, { task_id: 'task-1' }));

const start = async (at = '/') => {
  await phone.start(at);
  // The lists load, and once more after live updates are accepted.
  await phone.pass('3 seconds');
};
const titles = () =>
  screen
    .queryAllByRole('button', { name: /^About / })
    .map(({ props }) => String(props.accessibilityLabel).split(', ')[0]);
const row = (id: string) => screen.getByRole('button', { name: new RegExp(`^About ${id}\\b`) });
const offered = (label: string, id: string) =>
  screen.queryByRole('button', { name: actionName(label, `About ${id}`) });
const loads = () => phone.sent().filter((path) => path === sessionsPath).length;
const back = () => act(async () => navigation.goBack());
/** All that the phone keeps. */
const stored = async () =>
  JSON.stringify(await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()));

type Shown = ReturnType<typeof row>;
const swiped = (id: string): Shown => {
  let view: Shown | null = row(id);
  while (view !== null && view.props.testID !== 'swipe-row') view = view.parent;
  if (view === null) throw new Error(`The row of ${id} cannot be swiped.`);
  return view;
};
/** How far the row lies aside. */
const aside = (id: string) => {
  const [{ translateX }] = StyleSheet.flatten(swiped(id).props.style).transform;
  return 0 - Number(translateX);
};
/**
 * Moves a finger over a row, slowly, by each step after the other from where it came down, and lifts it or has the system
 * take it away. It says whether the row followed.
 */
const drag = async (
  id: string,
  steps: ReadonlyArray<readonly [number, number]>,
  { from = 300, ends = 'lift' }: { readonly from?: number; readonly ends?: 'lift' | 'taken' } = {},
) => {
  const start: Touch = { x: from, y: 200, time: 1 };
  const touches = steps.map(([dx, dy], at) => ({
    x: from + dx,
    y: 200 + dy,
    time: 1 + 400 * (at + 1),
  }));
  let before = start;
  let isMoving = false;
  const { props } = swiped(id);
  props.onStartShouldSetResponderCapture(touchEvent(start, start, start));
  for (const touch of touches) {
    const event = touchEvent(touch, start, before);
    if (isMoving) await act(() => props.onResponderMove(event));
    else {
      props.onMoveShouldSetResponderCapture(event);
      isMoving = props.onMoveShouldSetResponder(event);
      if (isMoving) await act(() => props.onResponderGrant(event));
    }
    before = touch;
  }
  if (isMoving) {
    // Held still before it lifts, so it is no flick.
    const last = { ...before, time: before.time + 400 };
    const event = touchEvent(last, start, before);
    await act(() => props.onResponderMove(event));
    await act(() =>
      ends === 'lift' ? props.onResponderRelease(event) : props.onResponderTerminate(event),
    );
  }
  await phone.pass('500 millis');
  return isMoving;
};
const across = (...at: ReadonlyArray<number>) =>
  at.map((dx): readonly [number, number] => [-dx, 0]);
/** The heading of the archived ones, whatever their number. */
const foldName = new RegExp(`^${archivedTitle}, `);
const fold = () => screen.queryByRole('button', { name: foldName });
const openRow = (id: string) => drag(id, across(20, 160));
const longSwipe = (id: string) => drag(id, across(20, 280));
const menu = async (id: string) => {
  await userEvent.longPress(row(id));
  await phone.pass('500 millis');
};
const choose = async (label: string | RegExp) => {
  await press(label);
  await phone.pass('1 second');
};

beforeEach(async () => {
  await signedIn();
  changes = [];
  phone.answer('/api/workspaces', () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  phone.answer('/api/agents', () =>
    json(200, [{ id: 'scribe', name: 'Scribe', status: 'idle', runtime_bound: true }]),
  );
  // Of one agent, as the row must not tell them apart by it.
  serve(chat('one', 5), chat('two', 90), chat('three', 95));
});
afterEach(() => phone.reset());

describe('a swipe', () => {
  test('opens a row to tap one of its actions, which is sent once, for that conversation', async () => {
    await start();
    expect(offered('Archive', 'two')).toBeNull();
    await openRow('two');
    expect(aside('two')).toBeGreaterThan(0);
    expect(changes).toEqual([]);

    await press(actionName(chatActionLabel.pin, 'About two'));
    await phone.pass('1 second');
    expect(changes).toEqual(['PATCH two/pin {"pinned":true}']);
    expect(titles()).toEqual(['About two', 'About one', 'About three']);
    expect(aside('two')).toBe(0);
    expect(screen.getByText(pinnedTitle)).toBeOnTheScreen();
    expect(screen.getByText(recentTitle)).toBeOnTheScreen();
  });

  test('that ends early, turns back, goes the other way or is taken away does nothing', async () => {
    await start();
    expect(await drag('one', across(20, 40))).toBe(true);
    expect(aside('one')).toBe(0);
    await drag('one', across(20, 300, 30));
    expect(aside('one')).toBe(0);
    await drag('one', across(20, 300), { ends: 'taken' });
    expect(aside('one')).toBe(0);
    expect(await drag('one', across(-20, -300))).toBe(false);
    expect(changes).toEqual([]);
    expect(titles()).toHaveLength(3);
  });

  test('never starts from a scroll, however far the finger then goes sideways, nor from the side of the screen', async () => {
    await start();
    expect(
      await drag('one', [
        [-4, 20],
        [-30, 40],
        [-30, 90],
      ]),
    ).toBe(false);
    const { width } = Dimensions.get('window');
    expect(await drag('one', across(20, 300), { from: width - 8 })).toBe(false);
    expect(changes).toEqual([]);
  });

  test('that is long archives as the finger lifts, once, and the archive is taken back by Undo', async () => {
    await start();
    await longSwipe('two');
    await phone.pass('1 second');
    expect(changes).toEqual(['PATCH two/archive {"archived":true}']);
    expect(titles()).toEqual(['About one', 'About three']);
    expect(screen.getByText(archivedText)).toBeOnTheScreen();

    await choose(undoLabel);
    await phone.pass('2 seconds');
    expect(changes.slice(1)).toEqual(['PATCH two/archive {"archived":false}']);
    expect(titles()).toEqual(['About one', 'About two', 'About three']);
  });

  test('leaves one row open at a time, which a tap on any row or a scroll closes without opening a conversation', async () => {
    await start();
    await openRow('one');
    await openRow('two');
    expect([aside('one') > 0, aside('two') > 0]).toEqual([false, true]);

    await userEvent.press(row('three'));
    await phone.pass('500 millis');
    expect(aside('two')).toBe(0);
    expect(routes()).toEqual(['Places:Chats']);

    await openRow('two');
    await fireEvent(scrollerOf(row('two')), 'scrollBeginDrag');
    await phone.pass('500 millis');
    expect(aside('two')).toBe(0);
    expect(changes).toEqual([]);
  });
});

describe('a list that changes under an action', () => {
  test('keeps the row open through twenty events, and acts on the conversation swiped', async () => {
    //* Given
    await start();
    await openRow('two');
    const before = loads();

    //* When
    for (let n = 0; n < 20; n++) {
      server = [chat('three', 0, { unread_count: n + 1 }), chat('one', 5), chat('two', 90)];
      await phone.event('chat:message', { chat_session_id: 'three' });
      await phone.pass('500 millis');
      expect(aside('two')).toBeGreaterThan(0);
    }

    //* Then
    expect(loads() - before).toBeLessThanOrEqual(11);
    expect(titles()).toEqual(['About three', 'About one', 'About two']);
    await press(actionName(chatActionLabel.archive, 'About two'));
    await phone.pass('1 second');
    expect(changes).toEqual(['PATCH two/archive {"archived":true}']);
    expect(titles()).toEqual(['About three', 'About one']);
  });

  test('opens a conversation at the first tap once the open row left the list', async () => {
    await start();
    await openRow('two');
    server = server.filter(({ id }) => id !== 'two');
    await phone.event('chat:message', { chat_session_id: 'one' });
    await phone.pass('3 seconds');
    expect(titles()).toEqual(['About one', 'About three']);
    await press(/^About three/);
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
  });

  test('puts an unpinned conversation back among the others, by when it was last active', async () => {
    serve(chat('two', 90, { pinned: true }), chat('one', 5), chat('three', 95));
    await start();
    expect(titles()).toEqual(['About two', 'About one', 'About three']);
    await menu('two');
    await choose(chatActionLabel.unpin);
    expect(changes).toEqual(['PATCH two/pin {"pinned":false}']);
    expect(titles()).toEqual(['About one', 'About two', 'About three']);
    expect(screen.queryByText(pinnedTitle)).toBeNull();
  });

  test('opens by a long press the menu of that conversation, also once the list has another order', async () => {
    await start();
    server = [chat('three', 0), chat('two', 90), chat('one', 95)];
    await phone.event('chat:done', { chat_session_id: 'three' });
    await phone.pass('3 seconds');
    expect(titles()).toEqual(['About three', 'About two', 'About one']);
    await menu('one');
    expect(routes()).toEqual(['Places:Chats', 'ChatMenu']);
    await choose(chatActionLabel.archive);
    expect(changes).toEqual(['PATCH one/archive {"archived":true}']);
  });

  test('only closes the row that lies open by a long press on any', async () => {
    await start();
    await openRow('two');
    await menu('one');
    expect(aside('two')).toBe(0);
    expect(routes()).toEqual(['Places:Chats']);
    await menu('one');
    expect(routes()).toEqual(['Places:Chats', 'ChatMenu']);
  });

  test('has what a swipe and the menu do as actions of the row, each of that conversation', async () => {
    serve(chat('one', 5), chat('two', 90));
    await start();
    const does = async (id: string, actionName: string) => {
      await fireEvent(row(id), 'accessibilityAction', { nativeEvent: { actionName } });
      await phone.pass('1 second');
    };
    expect(row('two').props.accessibilityActions).toEqual([
      { name: 'longpress', label: holdLabel },
      { name: 'pin', label: chatActionLabel.pin },
      { name: 'rename', label: chatActionLabel.rename },
      { name: 'archive', label: chatActionLabel.archive },
    ]);
    await does('two', 'pin');
    expect(changes).toEqual(['PATCH two/pin {"pinned":true}']);
    await does('one', 'archive');
    expect(changes.slice(1)).toEqual(['PATCH one/archive {"archived":true}']);
    await does('two', 'rename');
    expect(routes()).toEqual(['Places:Chats', 'RenameChat']);
    expect(screen.getByLabelText(titleLabel)).toHaveDisplayValue('About two');
  });

  test('keeps the menu on the conversation it was opened for', async () => {
    await start();
    await menu('two');
    server = [chat('three', 0), chat('one', 5), chat('two', 90)];
    await phone.event('chat:done', { chat_session_id: 'three' });
    await phone.pass('3 seconds');
    await choose(chatActionLabel.archive);
    expect(changes).toEqual(['PATCH two/archive {"archived":true}']);
    expect(routes()).toEqual(['Places:Chats']);
  });

  test.each([
    ['pin', ['About two', 'About one', 'About three']],
    ['archive', ['About one', 'About three']],
  ] as const)('does not undo the %s with a load that began before it', async (verb, expected) => {
    //* Given
    await start();
    const old = server;
    const held = phone.hold(sessionsPath);
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('3 seconds');
    await act(() => held.asked);

    //* When
    await menu('two');
    await choose(chatActionLabel[verb]);
    phone.answer(sessionsPath, () => json(200, server));
    await held.release(() => json(200, old));

    //* Then
    expect(titles()).toEqual(expected);
  });

  test('does not bring back a deleted conversation with a load that began before', async () => {
    //* Given
    serve(chat('one', 5), chat('old', 200, { status: 'archived' }));
    await start();
    await choose(foldName);
    const old = server;
    const held = phone.hold(sessionsPath);
    await phone.event('chat:done', { chat_session_id: 'one' });
    await phone.pass('3 seconds');
    await act(() => held.asked);

    //* When
    await menu('old');
    await choose(chatActionLabel.delete);
    await choose(deleteChatLabel);
    expect(changes).toEqual(['DELETE old {}']);
    phone.answer(sessionsPath, () => json(200, server));
    await held.release(() => json(200, old));
    await phone.pass('100 millis');

    //* Then
    expect(titles()).toEqual(['About one']);
  });

  test('does not undo a new title with a load from a copy of the server that is behind, and follows a later one', async () => {
    await start();
    const old = server;
    await menu('two');
    await choose(chatActionLabel.rename);
    await fireEvent.changeText(screen.getByLabelText(titleLabel), '  About twins ');
    await choose(saveTitleLabel);
    expect(changes).toEqual(['PATCH two {"title":"About twins"}']);

    phone.answer(sessionsPath, () => json(200, old));
    await phone.event('chat:session_updated', { chat_session_id: 'two' });
    await phone.pass('3 seconds');
    expect(titles()).toContain('About twins');

    server = server.map((its) =>
      its.id === 'two' ? { ...its, title: 'About triplets', updated_at: minutesAgo(-5) } : its,
    );
    phone.answer(sessionsPath, () => json(200, server));
    await phone.event('chat:session_updated', { chat_session_id: 'two' });
    await phone.pass('3 seconds');
    expect(titles()).toContain('About triplets');
  });
});

describe('a change that did not end well', () => {
  test.each([
    ['refused', () => json(403, {}), `${verbNames.archive}: not done`],
    ['lost', transportFailure, `${verbNames.archive}: may not have been done`],
  ] as const)(
    'and was %s was sent once, brings the row back and says so',
    async (_, answer, said) => {
      await start();
      phone.answer(pathOf('two', '/archive'), refuses(answer));
      await longSwipe('two');
      await phone.pass('3 seconds');
      expect(changes).toEqual(['PATCH']);
      expect(titles()).toEqual(['About one', 'About two', 'About three']);
      expect(aside('two')).toBe(0);
      expect(screen.getByText(said)).toBeOnTheScreen();
    },
  );

  test.each([
    ['refused', () => json(403, {}), 'not done'],
    ['lost', transportFailure, 'may not have been done'],
  ] as const)(
    'and was a deletion %s was sent once, keeps the conversation and its unsent text, and says so',
    async (_, answer, said) => {
      //* Given
      await start();
      await act(async () => navigation.navigate('Conversation', { conversation: 'one' }));
      await phone.pass('1 second');
      await fireEvent.changeText(screen.getByLabelText(messageLabel), 'Kept words');
      await back();
      await longSwipe('one');
      await phone.pass('1 second');
      await choose(foldName);
      changes = [];
      phone.answer(pathOf('one'), refuses(answer));

      //* When
      await menu('one');
      await choose(chatActionLabel.delete);
      await choose(deleteChatLabel);
      await phone.pass('3 seconds');

      //* Then
      expect(changes).toEqual(['DELETE']);
      expect(titles()).toEqual(['About two', 'About three', 'About one']);
      expect(screen.getByText(`${verbNames.delete}: ${said}`)).toBeOnTheScreen();
      expect(screen.queryByText(deletedText)).toBeNull();
      expect(await stored()).toContain('Kept words');
    },
  );

  test('shows what the server has when a change was made and its answer lost', async () => {
    await start();
    phone.answer(pathOf('two', '/pin'), (request) => {
      takes('two', '/pin')(request);
      server = [...server].sort((a, b) => Number(b.pinned) - Number(a.pinned));
      return transportFailure(request);
    });
    await menu('two');
    await choose(chatActionLabel.pin);
    await phone.pass('2 seconds');
    expect(changes).toHaveLength(1);
    expect(titles()[0]).toBe('About two');
  });

  test('keeps the new title typed, to send again', async () => {
    await start();
    phone.answer(
      pathOf('two'),
      refuses(() => json(503, {})),
    );
    await menu('two');
    await choose(chatActionLabel.rename);
    await fireEvent.changeText(screen.getByLabelText(titleLabel), 'About twins');
    await choose(saveTitleLabel);
    expect(routes()).toEqual(['Places:Chats', 'RenameChat']);
    expect(screen.getByLabelText(titleLabel)).toHaveDisplayValue('About twins');
    expect(screen.queryByText(new RegExp(renameName))).toBeNull();

    phone.answer(pathOf('two'), takes('two', ''));
    await choose(saveTitleLabel);
    expect(changes).toEqual(['PATCH', 'PATCH two {"title":"About twins"}']);
    expect(routes()).toEqual(['Places:Chats']);
    expect(titles()).toContain('About twins');
  });
});

describe('two actions at once', () => {
  test('each end as their own: one refused, and one archived later with a way back', async () => {
    await start();
    phone.answer(
      pathOf('two', '/archive'),
      refuses(() => json(403, {})),
    );
    const three = phone.hold(pathOf('three', '/archive'));
    await longSwipe('two');
    await longSwipe('three');
    await phone.pass('2 seconds');
    expect(aside('two')).toBe(0);
    expect(screen.queryByText(archivedText)).toBeNull();
    server = server.filter(({ id }) => id !== 'three');
    await three.release(() => json(200, chat('three', 95, { status: 'archived' })));
    await phone.pass('1 second');
    expect(screen.getByText(archivedText)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: undoLabel })).toBeOnTheScreen();
    expect(titles()).toEqual(['About one', 'About two']);
  });

  test('say that an agent works, and not that its chat was archived, while a pin waits', async () => {
    await start();
    works('two');
    const pin = phone.hold(pathOf('three', '/pin'));
    await openRow('three');
    await press(actionName(chatActionLabel.pin, 'About three'));
    await longSwipe('two');
    await phone.pass('2 seconds');
    expect(screen.getByRole('heading', { name: stillWorkingTitle('Scribe') })).toBeOnTheScreen();
    await pin.release(() => json(200, chat('three', 95, { pinned: true })));
    await phone.pass('1 second');
    expect(screen.queryByText(archivedText)).toBeNull();
  });
});

describe('a new title', () => {
  test('is not sent when it is blank or the same, and starts from the one there is', async () => {
    await start();
    await menu('two');
    await choose(chatActionLabel.rename);
    expect(routes()).toEqual(['Places:Chats', 'RenameChat']);
    expect(screen.getByLabelText(titleLabel)).toHaveDisplayValue('About two');
    await fireEvent.changeText(screen.getByLabelText(titleLabel), '  ');
    await choose(saveTitleLabel);
    expect(screen.getByText(noTitleText)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText(titleLabel), 'About two ');
    await choose(saveTitleLabel);
    expect(routes()).toEqual(['Places:Chats']);
    expect(changes).toEqual([]);
  });
});

describe('a conversation whose agent works', () => {
  test('is not archived by a long swipe, comes back and leads to where the reply is stopped', async () => {
    await start();
    works('two');
    await longSwipe('two');
    await phone.pass('1 second');
    expect(changes).toEqual([]);
    expect(screen.getByRole('heading', { name: stillWorkingTitle('Scribe') })).toBeOnTheScreen();
    await choose(openChatLabel);
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
    await back();
    expect(aside('two')).toBe(0);
  });
});

describe('the archived conversations', () => {
  const archived = chat('old', 200, { status: 'archived' });
  const openArchive = async () => {
    await start();
    await choose(foldName);
  };

  test('are folded away at the end of Chats once there is one, and are not counted in its heading', async () => {
    await start();
    expect(fold()).toBeNull();
    serve(chat('one', 5), archived);
    await phone.event('chat:session_updated', { chat_session_id: 'old' });
    await phone.pass('3 seconds');
    expect(titles()).toEqual(['About one']);
    expect(screen.getByText('1 conversation')).toBeOnTheScreen();
    expect(fold()).toHaveAccessibleName(`${archivedTitle}, 1`);
    expect(fold()).toBeCollapsed();

    await choose(foldName);
    expect(fold()).toBeExpanded();
    expect(titles()).toEqual(['About one', 'About old']);
    expect(routes()).toEqual(['Places:Chats']);
    await choose(foldName);
    expect(fold()).toBeCollapsed();
    expect(titles()).toEqual(['About one']);
  });

  test('tell neither what is unread nor what is unsent, and show ten, then ten more at a time', async () => {
    const many = Array.from({ length: 24 }, (_, at) =>
      chat(`old${at + 1}`, 200 + at, { status: 'archived', unread_count: 3 }),
    );
    serve(chat('one', 5), ...many);
    await openArchive();
    expect(titles()).toHaveLength(1 + 10);
    expect(row('old1').props.accessibilityLabel).not.toContain('unread');
    await choose(showMoreArchived(10));
    expect(titles()).toHaveLength(1 + 20);
    await choose(showMoreArchived(4));
    expect(titles().at(-1)).toBe('About old24');
    expect(screen.queryByRole('button', { name: /^Show \d+ more$/ })).toBeNull();
  });

  test('offer unarchive and delete alone, and the active ones beside them never delete', async () => {
    serve(chat('one', 5), archived);
    await openArchive();
    const swipe = async (id: string) => {
      await openRow(id);
      return ['Pin', 'Archive', 'Unarchive', 'Delete'].filter(
        (label) => offered(label, id) !== null,
      );
    };
    expect(await swipe('one')).toEqual(['Pin', 'Archive']);
    expect(await swipe('old')).toEqual(['Unarchive', 'Delete']);
    expect(offered('Archive', 'one')).toBeNull();
    await choose(foldName);
    await choose(foldName);
    expect(aside('old')).toBe(0);

    const said = (id: string) =>
      row(id).props.accessibilityActions.map(({ name }: { readonly name: string }) => name);
    expect(said('one')).toEqual(['longpress', 'pin', 'rename', 'archive']);
    expect(said('old')).toEqual(['longpress', 'delete', 'unarchive']);

    const inMenu = async (id: string) => {
      await menu(id);
      const labels = Object.values(chatActionLabel).filter(
        (name) => screen.queryByRole('button', { name }) !== null,
      );
      await back();
      await phone.pass('500 millis');
      return labels;
    };
    expect(await inMenu('one')).toEqual(['Pin', 'Rename', 'Archive']);
    expect(await inMenu('old')).toEqual(['Unarchive', 'Delete']);
    expect(changes).toEqual([]);
  });

  test('get one that is archived, and give it back, with the number on the heading', async () => {
    serve(chat('one', 5), chat('two', 90), archived);
    await openArchive();
    await longSwipe('two');
    await phone.pass('1 second');
    expect(titles()).toEqual(['About one', 'About two', 'About old']);
    expect(fold()).toHaveAccessibleName(`${archivedTitle}, 2`);
    expect(aside('two')).toBe(0);
    await openRow('two');
    expect(offered('Delete', 'two')).toBeOnTheScreen();
    await press(actionName(chatActionLabel.unarchive, 'About two'));
    await phone.pass('2 seconds');
    expect(changes).toEqual([
      'PATCH two/archive {"archived":true}',
      'PATCH two/archive {"archived":false}',
    ]);
    expect(fold()).toHaveAccessibleName(`${archivedTitle}, 1`);
    await openRow('two');
    expect(offered('Delete', 'two')).toBeNull();
    expect(offered('Archive', 'two')).toBeOnTheScreen();
  });

  test('delete the one swiped, whatever moved in the list before the action and before the answer', async () => {
    //* Given
    const put = { status: 'archived' } as const;
    serve(chat('one', 5), chat('two', 90), chat('old', 200, put), chat('older', 300, put));
    await openArchive();
    await openRow('old');

    //* When
    server = [chat('older', 1, put), chat('two', 2, put), chat('old', 200, put), chat('one', 5)];
    await phone.event('chat:session_updated', { chat_session_id: 'two' });
    await phone.pass('3 seconds');
    expect(titles()).toEqual(['About one', 'About older', 'About two', 'About old']);
    await press(actionName(chatActionLabel.delete, 'About old'));
    await phone.pass('500 millis');
    server = [chat('old', 0, put), chat('one', 5), chat('two', 90), chat('older', 300, put)];
    await phone.event('chat:session_updated', { chat_session_id: 'two' });
    await phone.pass('3 seconds');
    await choose(deleteChatLabel);

    //* Then
    expect(changes).toEqual(['DELETE old {}']);
    expect(titles()).toEqual(['About one', 'About two', 'About older']);
  });

  test('close a row that lay open once it is of the other kind, so no action changes under a finger', async () => {
    serve(chat('one', 5), chat('two', 90), archived);
    await openArchive();
    await openRow('old');
    server = server.map((its) => (its.id === 'old' ? { ...its, status: 'active' } : its));
    await phone.event('chat:session_updated', { chat_session_id: 'old' });
    await phone.pass('3 seconds');
    expect(fold()).toBeNull();
    expect(aside('old')).toBe(0);
    expect(offered('Delete', 'old')).toBeNull();
  });

  test('are opened by their link, each time it is followed, and folded away at a start', async () => {
    serve(chat('one', 5), archived);
    await start('/workspace/chats/archived');
    expect(routes()).toEqual(['Places:Chats']);
    expect(titles()).toEqual(['About one', 'About old']);

    await choose(foldName);
    await act(async () => navigation.navigate('Conversation', { conversation: 'one' }));
    await act(async () => openUrl('/workspace/chats/archived'));
    await phone.pass('1 second');
    expect(routes()).toEqual(['Places:Chats']);
    expect(titles()).toEqual(['About one', 'About old']);

    await choose(foldName);
    await act(async () => openUrl('/workspace/chats'));
    await phone.pass('1 second');
    expect(fold()).toBeCollapsed();
  });

  test('come back by a long swipe', async () => {
    serve(chat('one', 5), archived);
    await openArchive();
    await longSwipe('old');
    await phone.pass('2 seconds');
    expect(changes).toEqual(['PATCH old/archive {"archived":false}']);
    expect(titles()).toEqual(['About one', 'About old']);
    expect(fold()).toBeNull();
  });

  test('are deleted only after a question that says it is for good, once, with the draft and the messages', async () => {
    //* Given
    serve(chat('one', 5), archived);
    const conversation = { conversation: 'one' };
    const said = 'Both wait on the token.';
    phone.answer(pathOf('one', '/messages/page'), () =>
      json(200, {
        messages: [
          {
            id: 'one-1',
            chat_session_id: 'one',
            role: 'assistant',
            content: said,
            created_at: minutesAgo(6),
            message_kind: 'message',
          },
        ],
        limit: 50,
        has_more: false,
      }),
    );
    const quotes = () => screen.queryAllByRole('button', { name: removeQuoteLabel });
    await start();
    await act(async () => navigation.navigate('Conversation', conversation));
    await phone.pass('1 second');
    await fireEvent.changeText(screen.getByLabelText(messageLabel), 'Kept words');
    await fireEvent(screen.getByText(said), 'quote', {
      nativeEvent: { text: said, start: 0, end: said.length },
    });
    await choose(noteDoneLabel);
    expect(quotes()).toHaveLength(1);
    await back();
    expect(await stored()).toContain('Kept words');
    expect(row('one').props.accessibilityLabel).toContain('Draft');
    await longSwipe('one');
    await phone.pass('1 second');
    expect(screen.getByText(allArchived.body)).toBeOnTheScreen();
    await choose(foldName);
    // It waits on nobody, so its row does not tell of the draft it keeps.
    expect(row('one').props.accessibilityLabel).not.toContain('Draft');
    changes = [];

    //* When
    await openRow('one');
    await press(actionName(chatActionLabel.delete, 'About one'));
    await phone.pass('500 millis');
    expect(screen.getByRole('heading', { name: deleteTitle })).toBeOnTheScreen();
    expect(screen.getByText(deleteText)).toBeOnTheScreen();
    await choose(keepChatLabel);
    expect(changes).toEqual([]);
    await menu('one');
    await choose(chatActionLabel.delete);
    await choose(deleteChatLabel);

    //* Then
    expect(changes).toEqual(['DELETE one {}']);
    expect(titles()).toEqual(['About old']);
    expect(fold()).toHaveAccessibleName(`${archivedTitle}, 1`);
    expect(await stored()).not.toContain('Kept words');
    expect(await stored()).not.toContain(said);
    expect(routes()).toEqual(['Places:Chats']);
    await act(async () => navigation.navigate('Conversation', conversation));
    await phone.pass('1 second');
    expect(screen.queryByDisplayValue('Kept words')).toBeNull();
    expect(quotes()).toHaveLength(0);
  });

  test('that are gone already are deleted as asked', async () => {
    serve(chat('one', 5), archived);
    await openArchive();
    phone.answer(
      pathOf('old'),
      refuses(() => json(404, {})),
    );
    await menu('old');
    await choose(chatActionLabel.delete);
    await choose(deleteChatLabel);
    expect(changes).toEqual(['DELETE']);
    expect(titles()).toEqual(['About one']);
    expect(fold()).toBeNull();
    expect(screen.queryByText(new RegExp(verbNames.delete))).toBeNull();
  });
});

describe('a conversation opened', () => {
  test('that is archived has its title and agent, says so, and takes messages again once it is not', async () => {
    serve(chat('one', 5, { status: 'archived' }));
    await start('/workspace/chats/one');
    expect(screen.getByRole('heading', { name: 'About one' })).toBeOnTheScreen();
    expect(screen.getByText('Scribe')).toBeOnTheScreen();
    expect(screen.getByText(isArchivedText)).toBeOnTheScreen();
    expect(screen.queryByLabelText(messageLabel)).toBeNull();
    await choose(chatActionLabel.unarchive);
    expect(changes).toEqual(['PATCH one/archive {"archived":false}']);
    expect(screen.getByLabelText(messageLabel)).toBeOnTheScreen();
  });

  test('says that it is archived when that is done elsewhere, and keeps what was written', async () => {
    await start('/workspace/chats/one');
    await fireEvent.changeText(screen.getByLabelText(messageLabel), 'Kept words');
    const archive = (status: Chat['status']) => {
      server = server.map((its) => (its.id === 'one' ? { ...its, status } : its));
      return phone.event('chat:session_updated', { chat_session_id: 'one' });
    };
    await archive('archived');
    await phone.pass('3 seconds');
    expect(screen.getByText(isArchivedText)).toBeOnTheScreen();
    await archive('active');
    await phone.pass('3 seconds');
    expect(JSON.stringify(screen.getByLabelText(messageLabel).props)).toContain('Kept words');
  });

  test('keeps the name of an agent that is archived', async () => {
    serve(chat('one', 5, { agent_id: 'retired' }));
    phone.answer('/api/agents', ({ urlParams }) =>
      json(200, [
        { id: 'scribe', name: 'Scribe', status: 'idle', runtime_bound: true },
        ...(JSON.stringify(urlParams).includes('include_archived')
          ? [{ id: 'retired', name: 'Old Hand', status: 'idle', runtime_bound: false }]
          : []),
      ]),
    );
    await start();
    expect(row('one')).toHaveAccessibleName(/Old Hand/);
    await press(/^About one/);
    await phone.pass('1 second');
    expect(screen.getByText('Old Hand')).toBeOnTheScreen();
  });

  test.each([
    { status: 503, isAskedAgain: true },
    { status: 403, isAskedAgain: false },
  ])(
    'asks again for the name of an archived agent only where that can help: $status',
    async (of) => {
      serve(chat('one', 5, { agent_id: 'retired' }));
      let isDown = true;
      let reads = 0;
      phone.answer('/api/agents', ({ urlParams }) => {
        const scribe = { id: 'scribe', name: 'Scribe', status: 'idle', runtime_bound: true };
        if (!JSON.stringify(urlParams).includes('include_archived')) return json(200, [scribe]);
        reads += 1;
        return isDown
          ? json(of.status, {})
          : json(200, [{ id: 'retired', name: 'Old Hand', status: 'idle', runtime_bound: false }]);
      });
      await start();
      const before = reads;
      expect(before).toBeGreaterThan(0);
      isDown = false;
      await phone.pass('2 minutes');
      expect(reads > before).toBe(of.isAskedAgain);
      expect(/Old Hand/.test(row('one').props.accessibilityLabel)).toBe(of.isAskedAgain);
    },
  );

  test('that was deleted elsewhere leaves the list, also when the list does not load again', async () => {
    await start();
    phone.answer(sessionsPath, () => json(503, {}));
    phone.answer(pathOf('one', '/messages/page'), () => json(404, {}));
    phone.answer(pathOf('one', '/pending-task'), () => json(404, {}));
    await press(/^About one/);
    await phone.pass('1 second');
    expect(screen.getByText(chatGoneText)).toBeOnTheScreen();
    await back();
    expect(titles()).toEqual(['About two', 'About three']);
  });
});
