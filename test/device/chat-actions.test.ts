/** @module-tag e2e */
// What a finger does to the chats on the emulator, against a disposable server: a swipe, a scroll and Android's own Back
// gesture share one row, and the screen tests have none of the three. What each action does is checked on the server.
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, describe, expect, it } from 'vitest';
import {
  actionName,
  archivedTitle,
  chatActionLabel,
  deleteChatLabel,
  deleteTitle,
  isArchivedText,
  keepChatLabel,
  messageLabel,
  pinnedTitle,
  renameTitle,
  saveTitleLabel,
} from '../../src/app/chats/messages';
import {
  barTopIn,
  inFront,
  keep,
  launch,
  openLink,
  readTree,
  shell,
  tap,
  tapTile,
  typeText,
  waitForNoText,
  waitForText,
} from './screen';
import { selfHosted, setupTimeout } from './self-hosted';
import { talker } from './talker';

const longTitle =
  'Compare the three ways to keep unsent messages on the phone and say which one loses the least';
const swiped = 'Release notes';
const other = 'Flaky tests';
const renamed = 'Notes for the release';
/** Enough others that the list scrolls. */
const fillers = Array.from({ length: 10 }, (_, at) => `Older chat ${at + 1}`);

const archiveOf = (title: string) => actionName(chatActionLabel.archive, title);
/** The oldest, at the end of the active ones. */
const lastActive = 'Older chat 1';

const isShown = async (name: string) => (await readTree()).includes(`content-desc="${name}"`);
const waitForName = (name: string, shown = true) =>
  expect.poll(() => isShown(name), { timeout: 30_000, interval: 500 }).toBe(shown);

/** The middle of the row of `title`, in pixels from the top. */
const heightOf = async (title: string) => {
  const row = new RegExp(
    `content-desc="${title}, [^"]*"[^>]*?bounds="\\[\\d+,(\\d+)\\]\\[\\d+,(\\d+)\\]"`,
  );
  await expect.poll(async () => row.test(await readTree()), { timeout: 30_000 }).toBe(true);
  const [, top, bottom] = (row.exec(await readTree()) ?? []).map(Number);
  return Math.round(((top ?? 0) + (bottom ?? 0)) / 2);
};
const drag = async (from: number, to: number, y: number, toY = y, time = 500) => {
  shell(`input swipe ${from} ${y} ${to} ${toY} ${time}`);
  await sleep(800);
};
/** Whether the row of `title` is on the screen and clear of the bar. */
const isClear = async (title: string) => {
  const row = new RegExp(
    `content-desc="${title}, [^"]*"[^>]*?bounds="\\[\\d+,\\d+\\]\\[\\d+,(\\d+)\\]"`,
  );
  const tree = await readTree();
  return Number(row.exec(tree)?.[1] ?? Infinity) < barTopIn(tree);
};
/** Scrolls up until the row of `title` is clear of the bar. */
const reveal = async (title: string) => {
  for (let swipes = 0; swipes < 10; swipes++) {
    if (await isClear(title)) return;
    await drag(540, 540, 1500, 900, 300);
  }
  throw new Error(`The row of "${title}" did not come clear of the bar.`);
};
const openFold = () => tapTile(archivedTitle);
/** What a swipe or the menu offers now, of `title` when given. */
const offers = async (title?: string) => {
  const tree = await readTree();
  return Object.values(chatActionLabel).filter((label) =>
    tree.includes(`content-desc="${title === undefined ? label : actionName(label, title)}"`),
  );
};
const shortSwipe = async (title: string) => drag(800, 500, await heightOf(title));
/** Presses a row long enough for its menu. */
const hold = async (title: string) => drag(540, 540, await heightOf(title), undefined, 900);
const longSwipe = async (title: string) => drag(950, 150, await heightOf(title));

afterAll(() => {
  shell('cmd uimode night no; settings put system user_rotation 0');
});

describe('what can be done to a chat', { tags: 'functional' }, () => {
  const step = selfHosted();

  it(
    'chat-actions: swipes act on the swiped chat alone, and a scroll or Back does nothing to one',
    step({ needs: 'workspace' }, async ({ server, signIn }) => {
      const { make, talk, chats } = await talker({ server, signIn });
      const stateOf = async (title: string) =>
        (await chats()).find((chat) => chat.title === title)?.status;
      const archived = async () =>
        (await chats()).filter(({ status }) => status === 'archived').map(({ title }) => title);
      const pinned = async () =>
        (await chats()).filter((chat) => chat.pinned).map(({ title }) => title);
      const until = <A>(read: () => Promise<A>) => expect.poll(read, { timeout: 30_000 });

      for (const title of fillers) await talk(await make(title), 'A question', 'An answer');
      await talk(await make(longTitle), 'Which one?', 'The second.');
      const otherChat = await make(other);
      await talk(otherChat, 'Which tests fail at times?', 'Two of them.');
      await talk(await make(swiped), 'Write them down.', 'They are ready.');
      launch();
      await waitForText(swiped);
      keep('chats');

      // A reply moves the other chat above the open row, which stays open and stays with its chat.
      await shortSwipe(swiped);
      await waitForName(archiveOf(swiped));
      keep('swiped');
      const before = await heightOf(other);
      await talk(otherChat, 'And today?', 'None today.');
      await until(() => heightOf(other)).toBeLessThan(before);
      expect(await isShown(archiveOf(swiped))).toBe(true);
      expect(await isShown(archiveOf(other))).toBe(false);
      keep('swiped-reordered');
      await tap(archiveOf(swiped));
      await until(archived).toEqual([swiped]);
      // Only drawn: the tree cannot be read while the notice's time runs out.
      await sleep(1000);
      keep('archived-notice');
      await waitForNoText(swiped);

      // A second row closes the first, and a scroll that begins on a row and drifts sideways only scrolls.
      await shortSwipe(other);
      await waitForName(archiveOf(other));
      await shortSwipe(longTitle);
      await waitForName(archiveOf(longTitle));
      expect(await isShown(archiveOf(other))).toBe(false);
      const from = await heightOf(longTitle);
      await drag(700, 560, from + 500, from, 400);
      expect(await isShown(archiveOf(longTitle))).toBe(false);
      expect(await archived()).toEqual([swiped]);
      launch();
      await waitForText(other);

      // The fold opens in place, under rows that stay where they are.
      launch();
      await waitForText(other);
      await reveal(lastActive);
      for (const _ of [1, 2, 3]) await drag(540, 540, 1500, 900, 300);
      keep('fold-closed');
      const still = await heightOf(lastActive);
      await openFold();
      await waitForText(swiped);
      expect(await heightOf(lastActive)).toBe(still);
      await reveal(swiped);
      keep('fold-open');

      // The last active row and the first archived one touch the heading between them, and each offers its own alone.
      await shortSwipe(lastActive);
      await waitForName(archiveOf(lastActive));
      expect(await offers(lastActive)).toEqual(['Pin', 'Archive']);
      expect(await offers(swiped)).toEqual([]);
      keep('fold-swiped-active');
      await shortSwipe(swiped);
      await waitForName(actionName(chatActionLabel.delete, swiped));
      expect(await offers(swiped)).toEqual(['Unarchive', 'Delete']);
      expect(await offers(lastActive)).toEqual([]);
      keep('fold-swiped-archived');
      await tap(actionName(chatActionLabel.delete, swiped));
      await waitForText(deleteTitle);
      await tap(keepChatLabel);
      await waitForNoText(deleteTitle);
      expect(await stateOf(swiped)).toBe('archived');
      await waitForText(swiped);

      await hold(lastActive);
      await waitForText(chatActionLabel.rename);
      expect(await offers()).toEqual(['Pin', 'Rename', 'Archive']);
      keep('fold-menu-active');
      shell('input keyevent KEYCODE_BACK');
      await waitForNoText(chatActionLabel.rename);
      await hold(swiped);
      await waitForText(chatActionLabel.unarchive);
      expect(await offers()).toEqual(['Unarchive', 'Delete']);
      keep('fold-menu-archived');
      shell('input keyevent KEYCODE_BACK');
      await waitForNoText(chatActionLabel.unarchive);
      expect(await archived()).toEqual([swiped]);

      // Android's Back gesture from either side is Back, on rows that swipe the same way. Chats is the last screen.
      for (const [start, end] of [
        [1078, 500],
        [1, 580],
      ] as const) {
        await drag(start, end, await heightOf(swiped), undefined, 200);
        await expect.poll(inFront, { timeout: 30_000 }).toBe(false);
        expect(await stateOf(swiped)).toBe('archived');
        launch();
        await openFold();
        await reveal(swiped);
      }

      // The link of the archived chats, followed from the top of the open list, goes to them.
      launch();
      await waitForText(other);
      openLink('multica://workspace/chats/archived');
      await expect.poll(() => isClear(swiped), { timeout: 30_000 }).toBe(true);

      // Archived, it opens with its title, and cannot be written in until it is unarchived.
      launch();
      await openFold();
      await tapTile(swiped);
      await waitForText(isArchivedText);
      keep('conversation-archived');
      await tap(chatActionLabel.unarchive);
      await until(archived).toEqual([]);
      await waitForName(messageLabel);

      // A long swipe archives as the finger lifts.
      launch();
      await longSwipe(other);
      await until(archived).toEqual([other]);
      await waitForNoText(other);

      // Without a swipe: pin and rename from the menu, above the keyboard.
      await hold(swiped);
      await waitForText(chatActionLabel.rename);
      keep('menu');
      await tap(chatActionLabel.pin);
      await until(pinned).toEqual([swiped]);
      await waitForText(pinnedTitle);
      keep('pinned');
      await hold(swiped);
      await tap(chatActionLabel.rename);
      await waitForText(renameTitle);
      await typeText(renamed);
      await sleep(1000);
      keep('rename');
      // Android writes a field's text again when its colour changes, which must be the one typed.
      shell('cmd uimode night yes');
      await sleep(3000);
      await waitForText(renamed);
      shell('cmd uimode night no');
      await sleep(3000);
      await waitForText(renamed);
      await tap(saveTitleLabel);
      await waitForText(renamed);
      expect((await chats()).map(({ title }) => title)).toContain(renamed);

      // Deleting asks first, and Back at the question deletes nothing.
      await openFold();
      await reveal(other);
      await hold(other);
      await tap(chatActionLabel.delete);
      await waitForText(deleteTitle);
      keep('delete');
      shell('input keyevent KEYCODE_BACK');
      await waitForNoText(deleteTitle);
      expect(await stateOf(other)).toBe('archived');
      await hold(other);
      await tap(chatActionLabel.delete);
      await tap(deleteChatLabel);
      await until(() => stateOf(other)).toBe(undefined);
      await waitForNoText(other);
      keep('deleted');
    }),
    setupTimeout,
  );

  it(
    'chat-actions-themes: draws the rows and the menu in the dark theme and on the side',
    step(async () => {
      shell('cmd uimode night yes');
      launch();
      await shortSwipe(renamed);
      await waitForName(archiveOf(renamed));
      keep('swiped-dark');
      launch();
      await hold(longTitle);
      await waitForText(chatActionLabel.rename);
      keep('menu-dark');
      launch();
      await longSwipe('Older chat 10');
      await openFold();
      await reveal('Older chat 10');
      keep('fold-dark');
      shell('settings put system accelerometer_rotation 0; settings put system user_rotation 1');
      launch();
      await waitForText(renamed);
      await sleep(1000);
      keep('chats-turned');
      await hold(renamed);
      await waitForText(chatActionLabel.rename);
      keep('menu-turned');
    }),
    setupTimeout,
  );
});
