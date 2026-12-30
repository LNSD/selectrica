/** @module-tag e2e */
// The conversations on the emulator against a disposable server: the app opens on them, a conversation opens at its
// newest message and is read, and what was loaded survives a lost connection and a time in the background. Back, the
// network, a return to the app and where a list opens are Android's own, which the screen tests do not have.
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, describe, expect, it } from 'vitest';
import { chatsTitle, startText } from '../../src/app/chats/messages';
import { get, post } from '../bounds/server';
import {
  appId,
  boundsOf,
  keep,
  launch,
  readTree,
  shell,
  showsDate,
  tapTile,
  waitForDate,
  waitForNoText,
  waitForText,
} from './screen';
import { selfHosted, setupTimeout } from './self-hosted';

const longTitle = 'Release notes';
const shortTitle = 'Flaky tests';
/** More than a screen holds and more than one part, so the oldest is neither in sight nor loaded at first. */
const turns = 30;
const newest = 'The notes are ready to read.';

type Of = { readonly server: { readonly url: string }; readonly signIn: string };

/** Talks with an agent on the server, as the person does in the browser and the agent on its computer. */
const talker = async ({ server, signIn }: Of) => {
  const [workspace] = (await get(server.url, '/api/workspaces', signIn)) as Array<{ id: string }>;
  const inside = { 'x-workspace-id': workspace?.id ?? '' };
  const send = (path: string, body: object = {}) => post(server.url, path, body, signIn, inside);
  const { runtimes } = await send('/api/daemon/register', {
    workspace_id: workspace?.id,
    daemon_id: 'talking',
    device_name: 'talking',
    runtimes: [{ name: 'Claude (talking)', type: 'claude', status: 'online' }],
  });
  const runtime = (runtimes as Array<{ id: string }>)[0]?.id;
  const agent = await send('/api/agents', {
    name: 'Scribe',
    runtime_id: runtime,
    visibility: 'workspace',
  });
  return {
    make: async (title: string) =>
      String((await send('/api/chat/sessions', { agent_id: agent.id, title })).id),
    /** Says `content` in a conversation, which the agent answers with `output`. */
    talk: async (chat: string, content: string, output: string) => {
      await send(`/api/chat/sessions/${chat}/messages`, { content });
      const { task } = await send(`/api/daemon/runtimes/${runtime}/tasks/claim`);
      const { id } = task as { id: string };
      await send(`/api/daemon/tasks/${id}/start`);
      await send(`/api/daemon/tasks/${id}/complete`, { output });
    },
    /** Reads a conversation, as opening it in the browser does. It answers with no body. */
    read: async (chat: string) => {
      const reply = await fetch(`${server.url}/api/chat/sessions/${chat}/read`, {
        method: 'POST',
        headers: { authorization: `Bearer ${signIn}`, ...inside },
      });
      expect(reply.status).toBe(204);
    },
    unread: async (chat: string) => {
      const chats = (await get(server.url, '/api/chat/sessions', signIn, inside)) as Array<{
        id: string;
        unread_count: number;
      }>;
      return chats.find(({ id }) => id === chat)?.unread_count;
    },
  };
};

const back = () => shell('input keyevent KEYCODE_BACK');
/** How often the screen draws `text`. */
const timesShown = async (text: string) => (await readTree()).split(`text="${text}"`).length - 1;
/** What the bar says of Chats, its name and what is unread. */
const onBar = async () => /content-desc="(Chats[^"]*)"/.exec(await readTree())?.[1];

// Runs before the hook of `selfHosted`, so the emulator is still there.
afterAll(() => {
  shell('cmd uimode night no; cmd connectivity airplane-mode disable');
  shell('settings put system user_rotation 0');
});

describe('the conversations', { tags: 'functional' }, () => {
  const step = selfHosted();

  it(
    'chats: opens on them, reads one at its newest message, keeps it offline and brings it up to date with none repeated',
    step({ needs: 'workspace' }, async ({ server, signIn, whilePaused }) => {
      const { make, talk, read, unread } = await talker({ server, signIn });
      const short = await make(shortTitle);
      await talk(short, 'Which tests fail at times?', 'Two of them, both on a slow network.');
      const long = await make(longTitle);
      for (let n = 1; n < turns; n += 1) await talk(long, `Question ${n}`, `Answer ${n}`);
      await talk(
        long,
        'Write them down, please.',
        `## Notes\n\n- **Chats** open first\n- \`Back\` leads to the list\n\n${newest}`,
      );

      // With the app closed, a start lands on Chats, with the marks and the count.
      launch();
      await waitForText(chatsTitle);
      await waitForText(longTitle);
      await expect.poll(onBar, { timeout: 30_000 }).toBe(`Chats, ${turns + 1} unread`);
      keep('chats-unread');

      await tapTile(longTitle);
      await waitForText(newest);
      expect(await readTree()).not.toContain('text="Answer 1"');
      keep('conversation');
      await expect.poll(() => unread(long), { timeout: 30_000 }).toBe(0);
      back();
      await expect.poll(onBar, { timeout: 30_000 }).toBe('Chats, 1 unread');
      keep('chats-read');

      // Read in the browser, the other loses its mark here too.
      await read(short);
      await expect.poll(onBar, { timeout: 30_000 }).toBe('Chats');

      await tapTile(longTitle);
      await waitForText(newest);
      // The server is silent too: it is reached through the cable, which airplane mode does not cut.
      await whilePaused(async () => {
        shell('cmd connectivity airplane-mode enable');
        await waitForDate(true);
        await waitForText(newest);
        keep('conversation-offline');
        back();
        await waitForText(shortTitle);
        expect(await showsDate()).toBe(true);
        keep('chats-offline');
        await tapTile(longTitle);
        await waitForText(newest);
      });
      await talk(long, 'Anything else?', 'Nothing else for today.');
      shell('cmd connectivity airplane-mode disable');
      await waitForText('Nothing else for today.');
      await waitForDate(false);
      expect(await timesShown(newest)).toBe(1);
      expect(await timesShown('Nothing else for today.')).toBe(1);
      keep('conversation-back-online');

      // What came while the app was in the background shows on return, with nothing tapped.
      shell('input keyevent KEYCODE_HOME');
      await sleep(2000);
      await talk(long, 'And tomorrow?', 'The release.');
      shell(`monkey -p ${appId} -c android.intent.category.LAUNCHER 1`);
      await waitForText('The release.');
      expect(await timesShown('The release.')).toBe(1);
      expect(await timesShown('Nothing else for today.')).toBe(1);

      // The way back to the first message, over the parts before the one that opened.
      const height = Number(/x(\d+)/.exec(shell('wm size'))?.[1]);
      const until = Date.now() + 90_000;
      while (Date.now() < until && !(await readTree()).includes(`text="${startText}"`))
        shell(`input swipe 540 ${Math.round(height * 0.35)} 540 ${Math.round(height * 0.85)} 200`);
      await waitForText(startText);
      expect(await timesShown('Question 1')).toBe(1);
      keep('conversation-start');
    }),
    setupTimeout,
  );

  it(
    'chats-dark: draws the list and a conversation in the dark theme',
    step(async () => {
      shell('cmd uimode night yes');
      launch();
      await waitForText(longTitle);
      keep('chats-dark');
      await tapTile(longTitle);
      await waitForText('The release.');
      keep('conversation-dark');
      back();
      await waitForText(shortTitle);
      back();
      await waitForNoText(shortTitle);
    }),
    setupTimeout,
  );

  it(
    'chats-turned: keeps the messages clear of the camera with their title, whichever side it is on',
    step(async () => {
      const edges = async (text: string) => {
        const [left = 0, , right = 0] = (await boundsOf(text)).match(/\d+/g)?.map(Number) ?? [];
        return { left, right };
      };
      shell('cmd uimode night no; settings put system accelerometer_rotation 0');
      launch();
      await tapTile(longTitle);
      await waitForText('The release.');
      for (const [rotation, cameraIs] of [
        [1, 'left'],
        [3, 'right'],
      ] as const) {
        // Set again before each reading, as Android at times puts the rotation back after it was set.
        const drawn = async () => {
          shell(`settings put system user_rotation ${rotation}`);
          const [title, reply] = [await edges(longTitle), await edges('The release.')];
          const [, , , width = 0] =
            / bounds="\[(\d+),(\d+)\]\[(\d+),/.exec(await readTree())?.map(Number) ?? [];
          const camera = title.left > width - title.right ? 'left' : 'right';
          return { camera, isInLine: title.left === reply.left && title.right === reply.right };
        };
        try {
          await expect
            .poll(drawn, { timeout: 30_000, interval: 500 })
            .toEqual({ camera: cameraIs, isInLine: true });
        } finally {
          keep(`conversation-camera-${cameraIs}`);
        }
      }
    }),
    setupTimeout,
  );
});
