/** @module-tag integration */
import { act, screen, userEvent } from '@testing-library/react-native';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  allChatsLabel,
  anyAgentLabel,
  archivedTitle,
  chatActionLabel,
  chatsText,
  clearFiltersLabel,
  clearSearchLabel,
  hiddenText,
  narrowedText,
  noneFoundTitle,
  noneLeftTitle,
  removeFilterName,
  resultsText,
  searchLabel,
  searchScopeText,
  showFilteredLabel,
  unreadLabel,
} from '../../src/app/chats/messages';
import { unreadableItemText } from '../../src/app/request-state/messages';
import { json } from '../../src/client/test-transport';
import { controlledPhone } from './controlled-phone';
import { heading, press, routes } from './helpers';
import { navigation, openUrl } from './render-app';
import { signedIn } from './signed-in';

// The list of conversations searched and filtered, over the app's own services. That the pills wrap, how far a finger
// reaches beside one and that the keyboard opens are device checks.

const now = new Date(2026, 11, 21, 12, 0);
const phone = controlledPhone(now);
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
const sessionsPath = '/api/chat/sessions';
const chat = (title: string, minutes: number, over: object = {}) => ({
  id: title.toLowerCase().replaceAll(' ', '-'),
  title,
  agent_id: 'sage',
  status: 'active',
  pinned: false,
  unread_count: 0,
  last_message: { created_at: minutesAgo(minutes) },
  updated_at: minutesAgo(minutes),
  ...over,
});
const chats = [
  chat('Release branch', 5, { unread_count: 2 }),
  chat('Release notes', 10, { agent_id: 'scout' }),
  chat('Flaky tests', 15, { agent_id: 'scout', unread_count: 1 }),
  chat('Sign-in', 20),
  chat('Old release', 30, { status: 'archived' }),
  chat('Old plan', 40, { status: 'archived', agent_id: 'scout' }),
];
const agent = (name: string) => ({
  id: name.toLowerCase(),
  name,
  status: 'idle',
  runtime_bound: true,
});
const serve = (all: ReadonlyArray<object>) => phone.answer(sessionsPath, () => json(200, all));

const start = async () => {
  await phone.start();
  await phone.pass('3 seconds');
};
/** The titles of the conversations on the screen in front, in order. */
const titles = () =>
  screen
    .queryAllByRole('button', { name: /, (Sage|Scout)\b.*, \d/ })
    .map(({ props }) => String(props.accessibilityLabel).split(', ')[0]);
const filterButton = () => screen.queryByRole('button', { name: /^Filter/ });
const fold = () => screen.queryByRole('button', { name: new RegExp(`^${archivedTitle}, `) });
const choose = (name: string) => userEvent.press(screen.getByRole('radio', { name }));
const filterBy = async (...names: ReadonlyArray<string>) => {
  await press(/^Filter/);
  for (const name of names) await choose(name);
  await press(/^Show \d/);
};
const back = () => act(async () => navigation.goBack());
const searchFor = async (text: string) => {
  await press('Search');
  await userEvent.type(screen.getByLabelText(searchLabel), text);
};

beforeEach(async () => {
  await signedIn();
  phone.answer('/api/workspaces', () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  phone.answer('/api/agents', () => json(200, ['Sage', 'Scout', 'Vega'].map(agent)));
  serve(chats);
});
afterEach(() => phone.reset());

describe('a filter of the conversations', () => {
  test('says on the list that it is on, how many it leaves and what hides the others', async () => {
    await start();
    expect(filterButton()).toHaveAccessibleName('Filter');

    await filterBy(unreadLabel, 'Scout');

    expect(titles()).toEqual(['Flaky tests']);
    expect(filterButton()).toHaveAccessibleName('Filter, on');
    expect(heading()).toContain(narrowedText(1, 4));
    expect(screen.getByRole('button', { name: removeFilterName(unreadLabel) })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: removeFilterName('Scout') })).toBeOnTheScreen();
    expect(screen.getByText(hiddenText(3))).toBeOnTheScreen();
  });

  test('loses one part at a time by its own chip, and with the last one every sign of it', async () => {
    await start();
    await filterBy(unreadLabel, 'Scout');

    await press(removeFilterName(unreadLabel));
    expect(titles()).toEqual(['Release notes', 'Flaky tests']);
    expect(heading()).toContain(narrowedText(2, 4));

    await press(removeFilterName('Scout'));
    expect(titles()).toEqual(['Release branch', 'Release notes', 'Flaky tests', 'Sign-in']);
    expect(filterButton()).toHaveAccessibleName('Filter');
    expect(heading()).not.toContain(narrowedText(4, 4));
    expect(screen.queryByRole('button', { name: clearFiltersLabel })).toBeNull();
  });

  test('is gone after the app starts again', async () => {
    await start();
    await filterBy(unreadLabel, 'Scout');

    await phone.restart();
    await phone.pass('3 seconds');

    expect(titles()).toHaveLength(4);
    expect(filterButton()).toHaveAccessibleName('Filter');
  });

  test('tells how many it leaves before it is used, and changes nothing when the sheet is only closed', async () => {
    await start();
    await press('Filter');
    expect(screen.getByRole('button', { name: showFilteredLabel(4, 2) })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: allChatsLabel })).toBeChecked();
    expect(screen.getByRole('radio', { name: anyAgentLabel })).toBeChecked();
    // One nobody had a conversation with would leave nothing.
    expect(screen.queryByRole('radio', { name: 'Vega' })).toBeNull();

    await choose(unreadLabel);
    expect(screen.getByRole('button', { name: showFilteredLabel(2, 0) })).toBeOnTheScreen();
    await choose('Sage');
    expect(screen.getByRole('button', { name: showFilteredLabel(1, 0) })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: anyAgentLabel })).not.toBeChecked();

    await back();
    expect(titles()).toHaveLength(4);
    expect(filterButton()).toHaveAccessibleName('Filter');
  });

  test('of an agent holds in the archived ones and their number, and of unread ones leaves them out', async () => {
    await start();
    expect(fold()).toHaveAccessibleName(`${archivedTitle}, 2`);

    await filterBy('Scout');
    expect(fold()).toHaveAccessibleName(`${archivedTitle}, 1`);
    await press(`${archivedTitle}, 1`);
    expect(titles()).toEqual(['Release notes', 'Flaky tests', 'Old plan']);

    await filterBy(unreadLabel);
    expect(fold()).toBeNull();
  });

  test('that leaves nothing says what was asked, with the way back to them all', async () => {
    serve(chats.map((its) => ({ ...its, unread_count: 0 })));
    await start();
    await filterBy(unreadLabel, 'Scout');
    expect(titles()).toEqual([]);
    expect(screen.getByText(noneLeftTitle(true, 'Scout'))).toBeOnTheScreen();
    expect(screen.getByText(hiddenText(4))).toBeOnTheScreen();

    await press(clearFiltersLabel);
    expect(titles()).toHaveLength(4);
  });

  test('gives way to a link to the archived ones, which it could leave out', async () => {
    await start();
    await filterBy(unreadLabel);

    await act(async () => openUrl('/workspace/chats/archived'));
    await phone.pass('1 second');

    expect(titles()).toContain('Old plan');
    expect(filterButton()).toHaveAccessibleName('Filter');
  });

  test('has no say once the phone can read no conversation, in the heading as in the list', async () => {
    await start();
    await filterBy('Scout');

    serve([{ id: 7 }, { id: 8 }]);
    // The list loads again as the person comes back to it.
    await userEvent.press(screen.getByRole('tab', { name: /^Team/ }));
    await userEvent.press(screen.getByRole('tab', { name: /^Chats/ }));
    await phone.pass('3 seconds');
    expect(screen.getAllByText(unreadableItemText)).toHaveLength(2);
    expect(heading()).toContain(chatsText(2));
    expect(heading()).not.toContain(narrowedText(0, 2));
  });

  test('is not offered, nor is a search, where there is no conversation', async () => {
    serve([]);
    await start();
    expect(filterButton()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
  });
});

describe('a search of the conversations', () => {
  test('finds titles and agents offline, archived ones apart, and asks the server for nothing', async () => {
    //* Given
    await start();
    await phone.disconnect();
    await phone.pass('1 second');
    const sent = phone.sent().length;

    //* When
    await searchFor('RELEASE');

    //* Then
    expect(titles()).toEqual(['Release branch', 'Release notes', 'Old release']);
    expect(screen.getByText(resultsText(3))).toBeOnTheScreen();
    expect(screen.getByText(archivedTitle)).toBeOnTheScreen();
    expect(phone.sent()).toHaveLength(sent);
    await userEvent.clear(screen.getByLabelText(searchLabel));
    await userEvent.type(screen.getByLabelText(searchLabel), 'scout');
    expect(titles()).toEqual(['Release notes', 'Flaky tests', 'Old plan']);
    expect(phone.sent()).toHaveLength(sent);
  });

  test('looks at every conversation while the list is filtered, which stays so', async () => {
    await start();
    await filterBy('Scout');

    await searchFor('sign');
    expect(titles()).toEqual(['Sign-in']);

    await back();
    expect(titles()).toEqual(['Release notes', 'Flaky tests']);
    expect(filterButton()).toHaveAccessibleName('Filter, on');
  });

  test('that finds nothing says so and that messages are not searched, and Clear leads to the list', async () => {
    await start();
    await searchFor('deploy key');
    expect(screen.getByText(noneFoundTitle('deploy key'))).toBeOnTheScreen();
    expect(screen.getByText(searchScopeText)).toBeOnTheScreen();

    const clears = screen.getAllByRole('button', { name: clearSearchLabel });
    await userEvent.press(clears[clears.length - 1]);
    expect(routes()).toEqual(['Places:Chats']);
    expect(titles()).toHaveLength(4);
  });

  test('opens the conversation tapped, from which Back leads to what was found', async () => {
    await start();
    await searchFor('flaky');

    await press(/^Flaky tests/);
    expect(routes()).toEqual(['Places:Chats', 'SearchChats', 'Conversation']);
    expect(navigation.getCurrentRoute()?.params).toEqual({ conversation: 'flaky-tests' });

    await back();
    expect(titles()).toEqual(['Flaky tests']);
  });

  test('offers on an archived one what the list does, and never deletes an active one', async () => {
    await start();
    await searchFor('release');

    await userEvent.longPress(screen.getByRole('button', { name: /^Old release/ }));
    await phone.pass('500 millis');
    expect(screen.getByRole('button', { name: chatActionLabel.delete })).toBeOnTheScreen();
    await back();
    await userEvent.longPress(screen.getByRole('button', { name: /^Release notes/ }));
    await phone.pass('500 millis');
    expect(screen.queryByRole('button', { name: chatActionLabel.delete })).toBeNull();
  });
});
