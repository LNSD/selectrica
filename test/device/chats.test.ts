/** @module-tag e2e */
// The conversations on the emulator against a disposable server: the app opens on them, a conversation opens at its
// newest message and is read, and what was loaded survives a lost connection and a time in the background. Back, the
// network, a return to the app and where a list opens are Android's own, which the screen tests do not have.
import { createServer, request } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import type { Duplex } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, describe, expect, it } from 'vitest';
import { goBackLabel } from '../../src/app/actions/messages';
import { autopilotsTitle } from '../../src/app/autopilots/messages';
import {
  chatGoneText,
  chatsTitle,
  copyLinkLabel,
  copyMessageLabel,
  followUpsTitle,
  messageLabel,
  messageToLabel,
  newChatTitle,
  notStartedText,
  offlineText,
  openChatsLabel,
  returnedText,
  sendingLine,
  startText,
  stepsName,
  stepsNoteText,
  stoppedText,
  stoppingText,
  undoLabel,
  wasSentLabel,
  wasStartedLabel,
  workedLabel,
  workingText,
  writeAgainLabel,
} from '../../src/app/chats/messages';
import { welcomeQuestion } from '../../src/app/setup/messages';
import { confirmSignOutTitle, signOutLabel } from '../../src/app/sign-in/messages';
import { squadsTitle } from '../../src/app/squads/messages';
import { teamTitle } from '../../src/app/team/messages';
import { get, makeToken, makeWorkspace, post, signInAccount } from '../bounds/server';
import {
  adb,
  appId,
  boundsOf,
  keep,
  launch,
  openLink,
  placeOf,
  readTree,
  shell,
  showsDate,
  tap,
  tapTile,
  typeText,
  waitForDate,
  waitForNoText,
  waitForText,
} from './screen';
import { filesHolding, openSignIn, selfHosted, setupTimeout, signInWithToken } from './self-hosted';

const longTitle = 'Release notes';
const shortTitle = 'Flaky tests';
const sendingTitle = 'Notes to send';
const returningTitle = 'Away for a while';
const stoppingTitle = 'Notes to stop';
const losingTitle = 'Notes that get lost';
const otherTitle = 'Another matter';
/** More than a screen holds and more than one part, so the oldest is neither in sight nor loaded at first. */
const turns = 30;
const newest = 'The notes are ready to read.';

type Of = { readonly server: { readonly url: string }; readonly signIn: string };

/** Talks with an agent on the server, as the person does in the browser and the agent on its computer. */
const talker = async ({ server, signIn }: Of, name = 'Scribe') => {
  const [workspace] = (await get(server.url, '/api/workspaces', signIn)) as Array<{ id: string }>;
  const inside = { 'x-workspace-id': workspace?.id ?? '' };
  const send = (path: string, body: object = {}) => post(server.url, path, body, signIn, inside);
  const { runtimes } = await send('/api/daemon/register', {
    workspace_id: workspace?.id,
    daemon_id: `talking-${name}`,
    device_name: 'talking',
    runtimes: [{ name: 'Claude (talking)', type: 'claude', status: 'online' }],
  });
  const runtime = (runtimes as Array<{ id: string }>)[0]?.id;
  const agent = await send('/api/agents', {
    name,
    runtime_id: runtime,
    visibility: 'workspace',
  });
  /** The agent takes the message that waits. */
  const take = async () => {
    // The server gives a computer it has not heard from for a while no work, and a journey can outlast that.
    await send('/api/daemon/heartbeat', { runtime_id: runtime });
    const { task } = await send(`/api/daemon/runtimes/${runtime}/tasks/claim`);
    const { id } = task as { id: string };
    await send(`/api/daemon/tasks/${id}/start`);
    return {
      tell: (...messages: ReadonlyArray<object>) =>
        send(`/api/daemon/tasks/${id}/messages`, { messages }),
      complete: (output: string) => send(`/api/daemon/tasks/${id}/complete`, { output }),
      fail: (failure_reason: string) =>
        send(`/api/daemon/tasks/${id}/fail`, { error: 'raw words', failure_reason }),
    };
  };
  /** The agent takes the message that waits and answers it with `output`. */
  const answer = async (output: string) => {
    await (await take()).complete(output);
  };
  return {
    id: String(agent.id),
    take,
    say: (chat: string, content: string) =>
      send(`/api/chat/sessions/${chat}/messages`, { content }),
    make: async (title: string) =>
      String((await send('/api/chat/sessions', { agent_id: agent.id, title })).id),
    answer,
    /** The agent takes the message that waits and has written `content` so far. */
    write: async (content: string) => {
      await (await take()).tell({ seq: 1, type: 'text', content });
    },
    /** Says `content` in a conversation, which the agent answers with `output`. */
    talk: async (chat: string, content: string, output: string) => {
      await send(`/api/chat/sessions/${chat}/messages`, { content });
      await answer(output);
    },
    /** Deletes a conversation, as in the browser. */
    remove: async (chat: string) => {
      const reply = await fetch(`${server.url}/api/chat/sessions/${chat}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${signIn}`, ...inside },
      });
      expect(reply.ok).toBe(true);
    },
    /** Puts the agent away, after which it takes no message, or brings it back. */
    setAway: (isAway: boolean) => send(`/api/agents/${agent.id}/${isAway ? 'archive' : 'restore'}`),
    /** What the server holds of a conversation, from the oldest. */
    history: async (chat: string) => {
      const page = (await get(
        server.url,
        `/api/chat/sessions/${chat}/messages/page?limit=50`,
        signIn,
        inside,
      )) as { messages: Array<{ content: string }> };
      return page.messages.map(({ content }) => content);
    },
    /** Reads a conversation, as opening it in the browser does. It answers with no body. */
    read: async (chat: string) => {
      const reply = await fetch(`${server.url}/api/chat/sessions/${chat}/read`, {
        method: 'POST',
        headers: { authorization: `Bearer ${signIn}`, ...inside },
      });
      expect(reply.status).toBe(204);
    },
    /** The titles of the conversations with this agent. */
    titles: async () => {
      const chats = (await get(server.url, '/api/chat/sessions', signIn, inside)) as Array<{
        agent_id: string;
        title: string;
      }>;
      return chats.filter(({ agent_id }) => agent_id === agent.id).map(({ title }) => title);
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

/**
 * Stands between the phone and the server, to see each message sent, each conversation asked for and each stop, and to keep
 * the reply back. `hold` keeps the reply to a message, or a stop before the server has it, until the function it returns is
 * called; `lose` breaks the connection in place of a reply to any of them, once the server has it. `cut` keeps
 * the phone from the server, live updates included, while the server and its agents go on. `change` may rewrite the reply
 * to a GET.
 */
const between = async (url: string, change?: (path: string, body: string) => string) => {
  const target = new URL(url);
  const sends: Array<{ content: string; submission_id: string }> = [];
  /** The agent of each conversation asked for. */
  const starts: Array<string> = [];
  /** The path of each stop. */
  const stops: Array<string> = [];
  let mode: 'pass' | 'lose' = 'pass';
  let held: Promise<void> = Promise.resolve();
  let isCut = false;
  const live = new Set<Duplex>();
  const proxy = createServer((incoming, outgoing) => {
    if (isCut) return void incoming.socket.destroy();
    const isSend = incoming.method === 'POST' && /\/messages$/.test(incoming.url ?? '');
    const isStart = incoming.method === 'POST' && incoming.url === '/api/chat/sessions';
    const isStop =
      incoming.method === 'POST' && /^\/api\/tasks\/.+\/cancel$/.test(incoming.url ?? '');
    const parts: Array<Buffer> = [];
    incoming.on('data', (part: Buffer) => parts.push(part));
    incoming.on('end', async () => {
      const body = Buffer.concat(parts);
      if (isSend) sends.push(JSON.parse(body.toString()));
      if (isStart) starts.push(JSON.parse(body.toString()).agent_id);
      if (isStop) {
        stops.push(incoming.url ?? '');
        await held;
      }
      const isChanged = change !== undefined && incoming.method === 'GET';
      // A reply to be read here comes as it is, not packed.
      if (isChanged) delete incoming.headers['accept-encoding'];
      const forwarded = request(
        {
          host: target.hostname,
          port: target.port,
          method: incoming.method,
          path: incoming.url,
          headers: incoming.headers,
        },
        async (reply) => {
          if (isSend) await held;
          if ((isSend || isStart || isStop) && mode === 'lose') {
            reply.resume();
            incoming.socket.destroy();
            return;
          }
          if (isChanged) {
            const read: Array<Buffer> = [];
            for await (const part of reply) read.push(part);
            const { 'content-length': _, 'transfer-encoding': __, ...headers } = reply.headers;
            outgoing.writeHead(reply.statusCode ?? 502, headers);
            outgoing.end(change(incoming.url ?? '', Buffer.concat(read).toString()));
            return;
          }
          outgoing.writeHead(reply.statusCode ?? 502, reply.headers);
          reply.pipe(outgoing);
        },
      );
      forwarded.on('error', () => incoming.socket.destroy());
      forwarded.end(body);
    });
  });
  // As long as the server keeps an idle connection. Node closes it after a few seconds, and a
  // send on it can then be lost.
  proxy.keepAliveTimeout = 120_000;
  proxy.on('upgrade', (incoming, socket, head) => {
    if (isCut) return void socket.destroy();
    live.add(socket);
    socket.on('close', () => live.delete(socket));
    const upstream = connect(Number(target.port), target.hostname, () => {
      const headers = incoming.rawHeaders.flatMap((name, at, all) =>
        at % 2 === 0 ? [`${name}: ${all[at + 1]}`] : [],
      );
      upstream.write(`GET ${incoming.url} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
      upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    socket.on('close', () => upstream.destroy());
  });
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  const reach = (port: string | number) => adb('reverse', `tcp:${target.port}`, `tcp:${port}`);
  reach((proxy.address() as AddressInfo).port);
  return {
    sends,
    starts,
    stops,
    lose: (isLost: boolean) => {
      mode = isLost ? 'lose' : 'pass';
    },
    dropLive: () => {
      for (const socket of live) socket.destroy();
    },
    cut: (isGone: boolean) => {
      isCut = isGone;
      if (!isGone) return;
      for (const socket of live) socket.destroy();
      proxy.closeAllConnections();
    },
    hold: () => {
      let release = () => {};
      held = new Promise((resolve) => {
        release = resolve;
      });
      return release;
    },
    close: () => {
      reach(target.port);
      proxy.closeAllConnections();
      proxy.close();
    },
  };
};

const back = () => shell('input keyevent KEYCODE_BACK');
/** How often the screen draws `text`. */
const timesShown = async (text: string) => (await readTree()).split(`text="${text}"`).length - 1;
const waitForNoPart = (part: string) =>
  expect.poll(readTree, { timeout: 60_000, interval: 500 }).not.toContain(part);
const waitForPart = (part: string) =>
  expect.poll(readTree, { timeout: 60_000, interval: 500 }).toContain(part);
/** Two taps as quick as the shell makes them, with the keyboard still up. */
const tapTwice = async (name: string) => {
  const { x, y } = await placeOf(name);
  shell(`input tap ${x} ${y} & input tap ${x} ${y}; wait`);
};
const isKeyboardUp = () => shell('dumpsys input_method').includes('mInputShown=true');
/** Taps a control where it is, as `tap` would hide the keyboard first and scroll what is beside the bar. */
const tapHere = async (name: string) => {
  const { x, y } = await placeOf(name);
  shell(`input tap ${x} ${y}`);
};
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

  it(
    'chats-send: sends a message once and shows its reply, and keeps the text of one refused or unconfirmed',
    step({ needs: 'workspace' }, async ({ server, signIn, whilePaused }) => {
      const { make, talk, answer, setAway, history } = await talker({ server, signIn }, 'Clerk');
      const chat = await make(sendingTitle);
      await talk(chat, 'Are you there?', 'Ready.');
      const wire = await between(server.url);
      const contents = () => wire.sends.map(({ content }) => content);
      try {
        shell('cmd uimode night no; settings put system user_rotation 0');
        launch();
        await tapTile(sendingTitle);
        await waitForText('Ready.');
        keep('field-empty');

        // Sent with a double tap over the open keyboard.
        await tap(messageLabel);
        await typeText('Write the notes');
        await expect.poll(isKeyboardUp).toBe(true);
        keep('field-written');
        const release = wire.hold();
        await tapTwice('Send');
        await waitForText(sendingLine);
        expect(isKeyboardUp()).toBe(true);
        keep('send-pending');
        release();
        await waitForPart(' · Delivered"');
        await waitForText(workingText('Clerk'));
        keep('send-delivered');
        await answer('The notes are written.');
        await waitForText('The notes are written.');
        await waitForNoText(workingText('Clerk'));
        keep('send-replied');
        expect(await timesShown('Write the notes')).toBe(1);
        expect(await timesShown('The notes are written.')).toBe(1);
        expect(contents()).toEqual(['Write the notes']);
        const first = ['Are you there?', 'Ready.', 'Write the notes', 'The notes are written.'];
        expect(await history(chat)).toEqual(first);

        // Refused by the server, as its agent was put away meanwhile.
        await typeText('Now print them');
        await setAway(true);
        await tapTwice('Send');
        await waitForPart('Not sent.');
        keep('send-refused');
        expect(await readTree()).toContain('Now print them');
        expect(contents()).toEqual(['Write the notes', 'Now print them']);
        expect(await history(chat)).toEqual(first);
        await setAway(false);

        // The server has the message and its answer is lost.
        await typeText('Then send them');
        wire.lose(true);
        await tapTwice('Send');
        await waitForPart('may not have been sent');
        keep('send-unconfirmed');
        wire.lose(false);
        // Sent once by the phone's network layer too, which kept the connection it then lost.
        expect(contents().slice(2)).toEqual(['Then send them']);
        const attempts = wire.sends.length;
        await whilePaused(async () => {
          shell('cmd connectivity airplane-mode enable');
          await waitForText(offlineText);
          keep('field-offline-keyboard');
          expect(isKeyboardUp()).toBe(true);
          back();
          await expect.poll(isKeyboardUp).toBe(false);
          keep('field-offline');
        });
        shell('cmd connectivity airplane-mode disable');
        await waitForNoText(offlineText);
        await answer('They are sent.');
        await waitForText('They are sent.');
        await sleep(15_000);
        expect(wire.sends).toHaveLength(attempts);
        expect(await history(chat)).toEqual([...first, 'Then send them', 'They are sent.']);
        expect(await timesShown('They are sent.')).toBe(1);
        expect(await readTree()).toContain('may not have been sent');
        keep('send-unconfirmed-reconnected');

        // More text than the field grows to, with the end in sight, then on its side and in the dark.
        await tap(messageLabel);
        const long = `${'A long message goes on and on. '.repeat(14)}The end`;
        await typeText('');
        // In pieces, as one call loses the end of a text this long, in the fields of other apps too.
        for (let at = 0; at < long.length; at += 60)
          shell(`input text '${long.slice(at, at + 60).replaceAll(' ', '%s')}'`);
        await waitForText(long);
        keep('field-long');
        await expect.poll(isKeyboardUp).toBe(true);
        shell('settings put system accelerometer_rotation 0; settings put system user_rotation 1');
        await sleep(3000);
        // Android puts its own editor over the whole screen here while the keyboard is open.
        keep('field-long-editor');
        back();
        await placeOf('Send');
        keep('field-long-turned');
        shell('settings put system user_rotation 0; cmd uimode night yes');
        await sleep(3000);
        keep('field-long-dark');
        shell('cmd uimode night no');
      } finally {
        shell('cmd connectivity airplane-mode disable');
        wire.close();
      }
    }),
    setupTimeout,
  );

  it(
    'chats-recover: keeps a message whose answer is lost while the person is elsewhere, and the server holds it once',
    step({ needs: 'workspace' }, async ({ server, signIn }) => {
      const { make, talk, answer, remove, history } = await talker({ server, signIn }, 'Mira');
      const [chat, other] = [await make(losingTitle), await make(otherTitle)];
      await talk(chat, 'Are you there?', 'Go ahead.');
      await talk(other, 'And here?', 'Here too.');
      const wire = await between(server.url);
      try {
        shell('cmd uimode night no; settings put system user_rotation 0');
        launch();
        await tapTile(losingTitle);
        await waitForText('Go ahead.');
        await tap(messageLabel);
        await typeText('Publish the notes');
        const release = wire.hold();
        wire.lose(true);
        await tapHere('Send');
        await waitForText(sendingLine);

        // In another conversation, then away from the app, as the connection breaks.
        if (isKeyboardUp()) back();
        await expect.poll(isKeyboardUp, { timeout: 30_000 }).toBe(false);
        back();
        await tapTile(otherTitle);
        await waitForText('Here too.');
        await tap(messageLabel);
        await typeText('Half a thought');
        shell('input keyevent KEYCODE_HOME');
        release();
        await sleep(5000);
        wire.lose(false);
        shell(`monkey -p ${appId} -c android.intent.category.LAUNCHER 1`);
        await waitForPart('Send a message: may not have been sent');
        expect(await readTree()).toContain('Half a thought');
        await waitForText(losingTitle);
        keep('recover-notice');
        await tapHere(goBackLabel);
        await waitForPart('This message may not have been sent');
        await waitForPart('Publish the notes');
        keep('recover-uncertain');
        // Once in the conversation, as the server had it, and once in the field.
        await expect.poll(() => timesShown('Publish the notes'), { timeout: 30_000 }).toBe(2);
        await tapHere(wasSentLabel);
        await placeOf(undoLabel);
        await expect.poll(() => timesShown('Publish the notes'), { timeout: 30_000 }).toBe(1);
        keep('recover-marked-sent');
        await tapHere(undoLabel);
        await waitForPart('This message may not have been sent');
        await expect.poll(() => timesShown('Publish the notes'), { timeout: 30_000 }).toBe(2);
        keep('recover-undone');
        expect(wire.sends).toHaveLength(1);

        // The server had it. Sent again unchanged, it is still there once.
        await answer('The notes are published.');
        await waitForText('The notes are published.');
        await tapHere('Send');
        await waitForNoText('Send a message: may not have been sent');
        await expect.poll(() => wire.sends.length, { timeout: 30_000 }).toBe(2);
        await expect
          .poll(async () => (await readTree()).includes('may not have been sent'), {
            timeout: 30_000,
          })
          .toBe(false);
        expect(wire.sends[1]).toEqual(wire.sends[0]);
        const said = [
          'Are you there?',
          'Go ahead.',
          'Publish the notes',
          'The notes are published.',
        ];
        expect(await history(chat)).toEqual(said);
        // The agent was given nothing new.
        await waitForNoText(workingText('Mira'));
        keep('recover-sent-again');

        // The other conversation goes with text in its field.
        if (isKeyboardUp()) back();
        await expect.poll(isKeyboardUp, { timeout: 30_000 }).toBe(false);
        openLink(`multica://workspace/chats/${other}`);
        await waitForText('Here too.');
        await waitForPart('Half a thought');
        await remove(other);
        await waitForText(chatGoneText);
        await waitForText('Half a thought');
        await placeOf(copyMessageLabel);
        keep('gone-with-text');
      } finally {
        wire.close();
      }
    }),
    setupTimeout,
  );

  it(
    'chats-return: shows each reply once after the background, a network change and a dropped live connection',
    step({ needs: 'workspace' }, async ({ server, signIn }) => {
      const { make, talk, answer, history } = await talker({ server, signIn }, 'Porter');
      const chat = await make(returningTitle);
      await talk(chat, 'Are you in?', 'Yes, all day.');
      const wire = await between(server.url);
      const said = ['Are you in?', 'Yes, all day.'];
      const given: Array<string> = [];
      /** Sends `text` and waits until the agent works on it. */
      const give = async (text: string) => {
        await tap(messageLabel);
        await typeText(text);
        await tapHere('Send');
        await waitForText(workingText('Porter'));
        said.push(text);
        given.push(text);
      };
      /** The reply shows by itself, and everything said is there once, here and on the server, each message sent once. */
      const comesBack = async (reply: string) => {
        await waitForText(reply);
        await waitForNoText(workingText('Porter'));
        said.push(reply);
        // Any reload still due would bring a second one.
        await sleep(5000);
        for (const text of said.slice(-2)) expect(await timesShown(text)).toBe(1);
        expect(await history(chat)).toEqual(said);
        expect(wire.sends.map(({ content }) => content)).toEqual(given);
      };
      const goAway = () => shell('input keyevent KEYCODE_HOME');
      const comeBack = () => shell(`monkey -p ${appId} -c android.intent.category.LAUNCHER 1`);
      try {
        shell('cmd uimode night no; settings put system user_rotation 0');
        launch();
        await tapTile(returningTitle);
        await waitForText('Yes, all day.');

        // Longer than the live connection is kept in the background.
        await give('Sort the parcels');
        goAway();
        await sleep(35_000);
        await answer('The parcels are sorted.');
        comeBack();
        await comesBack('The parcels are sorted.');
        keep('return-background');

        // The network goes with the app in front, and the agent answers meanwhile.
        await give('Weigh the parcels');
        shell('cmd connectivity airplane-mode enable');
        wire.cut(true);
        await waitForDate(true);
        await placeOf('Try again');
        // Over the keyboard there is room for the newest message and the work alone.
        if (isKeyboardUp()) back();
        await waitForText('The parcels are sorted.');
        expect(await timesShown('The parcels are sorted.')).toBe(1);
        expect(await timesShown('Weigh the parcels')).toBe(1);
        keep('return-offline');
        await answer('The parcels are weighed.');
        wire.cut(false);
        shell('cmd connectivity airplane-mode disable');
        await comesBack('The parcels are weighed.');
        await waitForDate(false);
        keep('return-online');

        // The network goes and comes back while the app is in the background.
        await give('Label the parcels');
        goAway();
        await sleep(2000);
        shell('cmd connectivity airplane-mode enable');
        wire.cut(true);
        await answer('The parcels are labelled.');
        await sleep(10_000);
        wire.cut(false);
        shell('cmd connectivity airplane-mode disable');
        comeBack();
        await comesBack('The parcels are labelled.');
        keep('return-background-network');

        // Only the live connection drops, just before the reply.
        await give('Ship the parcels');
        wire.dropLive();
        await answer('The parcels are shipped.');
        await comesBack('The parcels are shipped.');
        keep('return-live-dropped');
      } finally {
        shell('cmd connectivity airplane-mode disable');
        wire.close();
      }
    }),
    setupTimeout,
  );

  it(
    'chats-stop: stops a reply once and keeps what was written, and puts a message back that was stopped before its reply',
    step({ needs: 'workspace' }, async ({ server, signIn }) => {
      const agent = 'Vesta';
      const { make, talk, write, history } = await talker({ server, signIn }, agent);
      const chat = await make(stoppingTitle);
      await talk(chat, 'Are you there?', 'Ready to write.');
      const wire = await between(server.url);
      const leaveAndReturn = async () => {
        shell('input keyevent KEYCODE_HOME');
        await sleep(2000);
        shell(`monkey -p ${appId} -c android.intent.category.LAUNCHER 1`);
      };
      const writeInField = async (text: string) => {
        await tap(messageLabel);
        await typeText(text);
      };
      try {
        shell('cmd uimode night no; settings put system user_rotation 0');
        launch();
        await tapTile(stoppingTitle);
        await waitForText('Ready to write.');

        // During a reply, with a double tap, and the app left and opened again while the stop is on its way.
        await writeInField('Write the report');
        await tapHere('Send');
        await waitForText(workingText(agent));
        await write('The report has two parts. The first');
        await placeOf('Stop');
        keep('stop-offered');
        const release = wire.hold();
        await tapTwice('Stop');
        await waitForText(stoppingText);
        keep('stop-pending');
        await leaveAndReturn();
        release();
        await waitForText(stoppedText);
        await waitForText('The report has two parts. The first');
        await waitForNoText(workingText(agent));
        keep('stop-during-reply');
        expect(wire.stops).toHaveLength(1);
        const first = ['Are you there?', 'Ready to write.', 'Write the report', 'Stopped.'];
        expect(await history(chat)).toEqual(first);

        // Before the first word, and the app left and opened again after it.
        await writeInField('Send it to the team');
        await tapHere('Send');
        await waitForText(workingText(agent));
        await tapHere('Stop');
        await waitForText(returnedText(agent));
        expect(await timesShown('Send it to the team')).toBe(1);
        expect(await history(chat)).toEqual(first);
        keep('stop-before-first-word');
        await leaveAndReturn();
        await waitForText('Send it to the team');
        await waitForText(returnedText(agent));
        keep('stop-before-first-word-reopened');

        // Again, with something else written before the server answers the stop.
        await tapHere('Send');
        await waitForText(workingText(agent));
        const releaseSecond = wire.hold();
        await tapHere('Stop');
        await waitForText(stoppingText);
        await writeInField('Not before noon');
        await waitForText('Not before noon');
        expect(await history(chat)).toEqual([...first, 'Send it to the team']);
        releaseSecond();
        await waitForText(returnedText(agent));
        const both = await readTree();
        expect(both).toContain('Send it to the team');
        expect(both).toContain('Not before noon');
        expect(await history(chat)).toEqual(first);
        keep('stop-with-text-in-field');

        // The server stops it and its answer is lost, with the only copy of the text.
        await writeInField('Keep a copy');
        await tapHere('Send');
        await waitForText(workingText(agent));
        wire.lose(true);
        await tapHere('Stop');
        await waitForText(returnedText(agent));
        wire.lose(false);
        await waitForText('Keep a copy');
        expect(await history(chat)).toEqual(first);
        keep('stop-answer-lost');
      } finally {
        wire.close();
      }
    }),
    setupTimeout,
  );

  it(
    'chats-new: starts one conversation from the bar, returns where it was opened, and keeps what could not be sent',
    step({ needs: 'workspace' }, async ({ server, signIn, whilePaused }) => {
      const agent = 'Nia';
      const field = messageToLabel(agent);
      const { titles } = await talker({ server, signIn }, agent);
      const wire = await between(server.url);
      const openSheet = async () => {
        await tapHere(newChatTitle);
        await placeOf('Send');
        await expect.poll(isKeyboardUp, { timeout: 30_000 }).toBe(true);
      };
      const isOn = async (place: string) =>
        new RegExp(`content-desc="${place}[^"]*"[^>]*selected="true"`).test(await readTree());
      const waitForPlace = (place: string) =>
        expect.poll(() => isOn(place), { timeout: 60_000, interval: 500 }).toBe(true);
      try {
        shell('cmd uimode night no; settings put system user_rotation 0');
        launch();
        await waitForText(chatsTitle);
        await tapTile(teamTitle);
        await waitForText(squadsTitle);
        keep('new-chat-entry-team');

        // From Team, with a double tap over the keyboard that opened with the sheet.
        await openSheet();
        keep('new-chat-open');
        await tapHere(agent);
        await placeOf(field);
        shell("input text 'Plan%sthe%ssprint'");
        await waitForText('Plan the sprint');
        expect(isKeyboardUp()).toBe(true);
        keep('new-chat-written');
        await tapTwice('Send');
        await waitForPart(' · Delivered"');
        await waitForText(workingText(agent));
        keep('new-chat-started');
        expect(wire.starts).toHaveLength(1);
        expect(wire.sends.map(({ content }) => content)).toEqual(['Plan the sprint']);
        expect(await titles()).toEqual(['Plan the sprint']);
        await expect.poll(isKeyboardUp).toBe(false);
        back();
        await waitForPlace(teamTitle);
        keep('new-chat-back-on-team');
        await tapTile(chatsTitle);
        await waitForText('Plan the sprint');
        keep('new-chat-listed');

        // From Autopilots and closed with Back, which leaves nothing on the server and keeps the text.
        await tapTile(autopilotsTitle);
        await waitForPlace(autopilotsTitle);
        keep('new-chat-entry-autopilots');
        await openSheet();
        await tapHere(agent);
        shell("input text 'Then%swrite%sit%sdown'");
        await waitForText('Then write it down');
        back();
        await expect.poll(isKeyboardUp).toBe(false);
        back();
        await waitForPlace(autopilotsTitle);
        expect(wire.starts).toHaveLength(1);
        expect(await titles()).toEqual(['Plan the sprint']);

        // Offline.
        await openSheet();
        await waitForText('Then write it down');
        await whilePaused(async () => {
          shell('cmd connectivity airplane-mode enable');
          await waitForText(offlineText);
          expect(await readTree()).toContain('Then write it down');
          keep('new-chat-offline');
          await tapTwice('Send');
          expect(wire.starts).toHaveLength(1);
        });
        shell('cmd connectivity airplane-mode disable');
        await waitForNoText(offlineText);

        // The server makes it and its answer is lost, on a connection the phone had kept.
        wire.lose(true);
        await tapTwice('Send');
        const lost = {
          is: 'unknown',
          failure: { kind: 'unreachable', nextStep: 'try-again' },
          isLastRefused: false,
          mustCheck: false,
        } as const;
        await waitForText(notStartedText(lost) ?? '');
        keep('new-chat-unconfirmed');
        await sleep(15_000);
        expect(wire.starts).toHaveLength(2);
        expect(await titles()).toHaveLength(2);
        wire.lose(false);
        await tapHere(openChatsLabel);
        await waitForPlace(chatsTitle);
        keep('new-chat-check-chats');
        expect(wire.starts).toHaveLength(2);

        // On its side and in the dark.
        await openSheet();
        await waitForText('Then write it down');
        await tapHere(wasStartedLabel);
        await waitForNoText('Then write it down');
        await placeOf(undoLabel);
        keep('new-chat-marked-started');
        await tapHere(undoLabel);
        await waitForText('Then write it down');
        await waitForText(notStartedText(lost) ?? '');
        shell('cmd uimode night yes');
        await sleep(3000);
        keep('new-chat-dark');
        shell('settings put system accelerometer_rotation 0; settings put system user_rotation 1');
        await sleep(3000);
        if (isKeyboardUp()) back();
        await placeOf('Send');
        keep('new-chat-turned');

        // Over the bar that runs from edge to edge.
        shell('settings put system user_rotation 0; cmd uimode night no');
        openLink('multica://settings/appearance');
        await tap('Material');
        launch();
        await waitForText('Plan the sprint');
        keep('new-chat-entry-material');
        await openSheet();
        keep('new-chat-open-material');
        openLink('multica://settings/appearance');
        // The covered field closes it, and a Back meant for the keyboard would close Appearance instead.
        await expect.poll(isKeyboardUp, { timeout: 30_000 }).toBe(false);
        await tap('Floating');
      } finally {
        shell('settings put system user_rotation 0; cmd uimode night no');
        shell('cmd connectivity airplane-mode disable');
        wire.close();
      }
    }),
    setupTimeout,
  );

  it(
    'chats-steps: shows the work of a reply, where its links lead, and what to write next',
    step({ needs: 'workspace' }, async ({ server, signIn }) => {
      const title = 'Slow tests';
      const { id, make, talk, take, say } = await talker({ server, signIn }, 'Rigel');
      const chat = await make(title);
      await talk(chat, 'Are you there?', 'Ready.');
      const issue = '0b7e4c1a-5d2f-4e83-9a6c-3f1d8e2b70a1';
      const prompt = 'Which test is the slowest?';
      const suggests = 'The sign-in tests wait too long.';
      // The server names no web app, and suggests nothing without a language model, so both are put into its replies.
      const wire = await between(server.url, (path, body) => {
        if (path === '/api/config')
          return JSON.stringify({
            ...JSON.parse(body),
            daemon_app_url: 'https://web.example.test',
          });
        if (!path.startsWith(`/api/chat/sessions/${chat}/messages/page`)) return body;
        const page = JSON.parse(body) as { messages: Array<{ content: string }> };
        const quick_actions = [{ label: 'Show the slowest', prompt }];
        return JSON.stringify({
          ...page,
          messages: page.messages.map((message) =>
            message.content.startsWith(suggests) ? { ...message, quick_actions } : message,
          ),
        });
      });
      try {
        shell('cmd uimode night no; settings put system user_rotation 0');
        launch();
        await tapTile(title);
        await waitForText('Ready.');
        await tap(messageLabel);
        await typeText('Run the tests');
        await tapTwice('Send');
        await waitForPart(' · Delivered"');

        // The steps come one by one. The one that runs now stands last.
        const work = await take();
        const uses = (seq: number, tool: string, input: object) => ({
          seq,
          type: 'tool_use',
          call_id: `c${seq}`,
          tool,
          input,
        });
        const gives = (seq: number, of: number, output: string) => ({
          seq,
          type: 'tool_result',
          call_id: `c${of}`,
          output,
        });
        await work.tell(uses(1, 'Read', { file_path: 'test/sign-in.test.ts' }), gives(2, 1, 'ok'));
        await work.tell(uses(3, 'Bash', { command: 'just test sign-in' }));
        await waitForPart('content-desc="Running just test sign-in"');
        keep('steps-live');

        // The answer starts while the app is away, which closes the list.
        shell('input keyevent KEYCODE_HOME');
        await sleep(2000);
        await work.tell(gives(4, 3, '12 passed, 1 failed\nsession-expiry waits 30 s'), {
          seq: 5,
          type: 'text',
          content: `${suggests} See [ACM-1](mention://iss`,
        });
        shell(`monkey -p ${appId} -c android.intent.category.LAUNCHER 1`);
        await waitForPart(`content-desc="${stepsName(workedLabel, false)}"`);
        expect(await readTree()).not.toContain('Ran just test sign-in');
        await waitForPart('See [ACM-1](mention://iss');
        keep('steps-answering');

        await work.complete(
          `${suggests} See [ACM-1](mention://issue/${issue}), which [@Rigel](mention://agent/${id}) took, and [the fix](https://github.com/acme/app/pull/234) for it. The command is \`just test\`, and [the notes](https://example.com/notes) say more.`,
        );
        await waitForText(followUpsTitle);
        keep('reply-chips');
        // Over an open keyboard too, which would hide where the chip leads.
        await tapHere('ACM-1');
        await waitForPart(`/issues/${issue}"`);
        await expect.poll(isKeyboardUp).toBe(false);
        back();
        await waitForNoText(copyLinkLabel);
        // The list grows from its end, so what is opened needs the room of the keyboard to stay in sight.
        await tapHere(stepsName(workedLabel, false));
        await tapHere('Ran just test sign-in');
        await waitForPart('12 passed, 1 failed');
        await waitForText(stepsNoteText.done);
        keep('steps-opened');
        await tapHere(stepsName(workedLabel, true));

        // The sheet says where the chip leads, whatever its words are, and Back leaves the conversation as it was.
        await tapHere('ACM-1');
        await waitForPart(`/issues/${issue}"`);
        expect(await readTree()).toContain('text="https://web.example.test/');
        keep('leave-app');
        back();
        await waitForNoText(copyLinkLabel);

        await tapHere('Show the slowest');
        await waitForText(prompt);
        await waitForNoText(followUpsTitle);
        expect(wire.sends).toHaveLength(1);
        keep('suggestion-in-field');
        await tap(messageLabel);
        await typeText(' ');
        back();

        // A message put back in the field has its chip, whose tap opens the same sheet.
        await say(chat, `[ACM-1](mention://issue/${issue}) again`);
        await (await take()).fail('agent_error.provider_quota_limit');
        await waitForPart(writeAgainLabel);
        expect(await readTree()).not.toContain('mention://');
        keep('reply-failed');
        await tapHere(writeAgainLabel);
        await sleep(1000);
        keep('draft-chip');
        const [left = 0, top = 0, , bottom = 0] =
          new RegExp(
            `content-desc="${messageLabel}"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`,
          )
            .exec(await readTree())
            ?.slice(1)
            .map(Number) ?? [];
        shell(`input tap ${left + 90} ${Math.round((top + bottom) / 2)}`);
        await waitForPart(`/issues/${issue}"`);
        await expect.poll(isKeyboardUp).toBe(false);
        keep('leave-app-from-field');
        back();
        await waitForNoText(copyLinkLabel);
        await waitForPart('ACM-1 again');
        expect(wire.sends).toHaveLength(1);

        shell('cmd uimode night yes');
        await sleep(3000);
        keep('steps-dark');
      } finally {
        shell('cmd uimode night no');
        wire.close();
      }
    }),
    setupTimeout,
  );

  // Last, for it signs out and leaves another account signed in.
  it(
    'chats-restart: keeps unsent text over a force-stop, each in its own field, and shows none of it to another account',
    step({ needs: 'workspace' }, async ({ server, signIn, serverAddress }) => {
      const agent = 'Vera';
      const { make, talk, answer, history } = await talker({ server, signIn }, agent);
      const [first, second] = [await make('Plans'), await make('Bugs')];
      await talk(first, 'Are you there?', 'Ready to plan.');
      await talk(second, 'And here?', 'Ready to fix.');
      const wire = await between(server.url);
      const open = async (chat: string, reply: string) => {
        openLink(`multica://workspace/chats/${chat}`);
        await waitForText(reply);
      };
      const writeIn = async (chat: string, reply: string, text: string) => {
        await open(chat, reply);
        await tap(messageLabel);
        await typeText(text);
        await waitForPart(text);
      };
      const openSheet = async () => {
        await waitForText(chatsTitle);
        await tapHere(newChatTitle);
        await placeOf('Send');
      };
      try {
        shell('cmd uimode night no; settings put system user_rotation 0');
        launch();
        await openSheet();
        await tapHere(agent);
        await placeOf(messageToLabel(agent));
        shell("input text 'Begin%sanew'");
        await waitForPart('Begin anew');
        await writeIn(first, 'Ready to plan.', 'Plan the week');
        await writeIn(second, 'Ready to fix.', 'Fix the build');

        // `launch` force-stops the app first.
        launch();
        await waitForText(chatsTitle);
        await open(first, 'Ready to plan.');
        await waitForPart('Plan the week');
        expect(await readTree()).not.toContain('Fix the build');
        keep('restart-first');
        await open(second, 'Ready to fix.');
        await waitForPart('Fix the build');
        expect(await readTree()).not.toContain('Plan the week');
        keep('restart-second');
        launch();
        await openSheet();
        await waitForPart('Begin anew');
        keep('restart-new-chat');

        // Stopped while the server has the message and its answer is on the way.
        await open(first, 'Ready to plan.');
        const release = wire.hold();
        await tapHere('Send');
        await waitForText(sendingLine);
        await expect.poll(() => wire.sends.length, { timeout: 30_000 }).toBe(1);
        shell(`am force-stop ${appId}`);
        release();
        launch();
        await waitForText(chatsTitle);
        await open(first, 'Ready to plan.');
        await waitForPart('This message may not have been sent');
        keep('restart-uncertain');
        const said = ['Are you there?', 'Ready to plan.', 'Plan the week'];
        expect(await history(first)).toEqual(said);
        // Send is off while the agent has the message, so its answer comes first.
        await answer('The week is planned.');
        await waitForText('The week is planned.');
        await tapHere('Send');
        await expect.poll(() => wire.sends.length, { timeout: 30_000 }).toBe(2);
        await waitForNoPart('This message may not have been sent');
        expect(wire.sends[1]).toEqual(wire.sends[0]);
        expect(await history(first)).toEqual([...said, 'The week is planned.']);

        // Signs out, and another account signs in on the same server.
        expect(filesHolding('Fix the build')).not.toEqual([]);
        expect(filesHolding('Begin anew')).not.toEqual([]);
        openLink('multica://account');
        await tap(signOutLabel);
        await waitForText(confirmSignOutTitle);
        await tap(signOutLabel);
        await waitForText(welcomeQuestion);
        expect(filesHolding('Fix the build')).toEqual([]);
        expect(filesHolding('Begin anew')).toEqual([]);
        const other = await signInAccount(server, 'other');
        await makeWorkspace(server.url, 'Elsewhere', 'elsewhere', other);
        await talker({ server, signIn: other }, agent);
        await openSignIn(serverAddress);
        await tap('Access token');
        await signInWithToken(await makeToken(server.url, 'other', {}, other));
        await openSheet();
        await tapHere(agent);
        await placeOf(messageToLabel(agent));
        expect(await readTree()).not.toContain('Begin anew');
        keep('other-account-new-chat');
        openLink(`multica://workspace/chats/${second}`);
        await waitForText(chatGoneText);
        expect(await readTree()).not.toContain('Fix the build');
        keep('other-account-chat');
      } finally {
        wire.close();
      }
    }),
    setupTimeout,
  );
});
