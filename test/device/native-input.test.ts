/** @module-tag e2e */
// What the host tests of sign-in and of trying again cannot show, on this worktree's Android emulator: Android's
// clipboard reaching the code field, "Sign in" and both of the field's error lines above the real number pad, and two
// taps on one spot of the glass. What is submitted and how many requests are sent is checked on the host, in
// `test/mobile/sign-in.test.tsx` and `test/mobile/retry.test.tsx`.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, describe, expect, it } from 'vitest';
import { agentsTitle, noAgents } from '../../src/app/agents/messages';
import { tryingText } from '../../src/app/connection/messages';
import { tryAgainLabel } from '../../src/app/request-state/messages';
import {
  changeLabel,
  codeLabel,
  emailLabel,
  refusedCode,
  sendCodeLabel,
  sentTo,
  signInLabel,
} from '../../src/app/sign-in/messages';
import { teamTitle } from '../../src/app/team/messages';
import { barName, switchText } from '../../src/app/workspace/messages';
import { fresh, makeWorkspace, signInAs } from '../bounds/server';
import {
  evidence,
  keep,
  placeOf,
  readTree,
  shell,
  tap,
  tapTile,
  typeText,
  waitForNoText,
  waitForText,
} from './screen';
import { openSignIn, selfHosted, setupTimeout, stepTimeout } from './self-hosted';

/** The title of the sign-in pages of a self-hosted server. */
const titleBar = 'Self-hosted';
const notACode = "That isn't a 6-digit code.";

/** Where `text` is drawn, in pixels. A control's name comes first: a field's label is a separate element above it. */
const boundsOf = (tree: string, text: string) => {
  const nodes = tree.match(/<node\b[^>]*>/g) ?? [];
  const node =
    nodes.find((tag) => tag.includes(` content-desc="${text}"`)) ??
    nodes.find((tag) => tag.includes(` text="${text}"`));
  const [left, top, right, bottom] = (
    /bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(node ?? '') ?? []
  )
    .slice(1)
    .map(Number);
  if (bottom === undefined) throw new Error(`"${text}" is not on the screen`);
  return { left, top, right, bottom, height: bottom - top };
};

const keyboardFrame = () =>
  /type=ime frame=\[-?\d+,(\d+)\]\[\d+,\d+\][^\n]*visible=true/.exec(
    shell('dumpsys window displays'),
  );
const keyboardIsOpen = () => keyboardFrame() !== null;

/** The top edge of the open keyboard, in pixels. */
const keyboardTop = () => {
  const frame = keyboardFrame();
  if (frame === null) throw new Error('the keyboard is not open');
  return Number(frame[1]);
};

/** Presses `key` with everything in the focused field selected, and lets the app take the emptied field in. */
const emptyWith = async (key: string) => {
  shell('input keycombination KEYCODE_CTRL_LEFT KEYCODE_A');
  shell(key);
  // Text that adb types before the app has emptied the field can be lost with what was in it.
  await sleep(1000);
};
const replaceText = async (text: string) => {
  await emptyWith('input keyevent KEYCODE_DEL');
  await typeText(text);
};
/** Puts `text` on Android's clipboard by typing it in the focused field and cutting it, as no adb command can. */
const cut = async (text: string) => {
  await replaceText(text);
  await emptyWith('input keycombination KEYCODE_CTRL_LEFT KEYCODE_X');
};
const paste = () => shell('input keyevent KEYCODE_PASTE');

/** How long the server sends one email no second code, with a second to spare. */
const resendWait = 61_000;

/**
 * Leaves `clipboard` on the clipboard, then asks for a code for `email`. The keyboard stays open from the email to the
 * code, as in the hand: `tap` would close it first, and Android tells the app nothing when it only changes fields.
 */
const openCodeEntry = async (clipboard: string, email: string) => {
  await tap(emailLabel);
  await cut(clipboard);
  await typeText(email);
  const send = boundsOf(await readTree(), sendCodeLabel);
  expect(send.bottom).toBeLessThanOrEqual(keyboardTop());
  shell(`input tap ${(send.left + send.right) / 2} ${(send.top + send.bottom) / 2}`);
  // UIAutomator reads only a screen that stands still, and the time left to a new code changes each second.
  await sleep(resendWait);
  await waitForText(sentTo(email));
};

/** A 1080 by 2340 screen at 480 dpi is 360 by 780 units. */
const pixelsPerUnit = 3;
const lineHeight = 20;
const boxHeight = 56;

const layouts = [
  { name: 'upright, 360 wide', rotation: 0, id: 'portrait', titleBarStays: true },
  // Too low on its side for the boxes under the title bar, which gives way to them.
  {
    name: 'on its side, 360 tall',
    rotation: 1,
    id: 'landscape',
    titleBarStays: false,
  },
];

const measured: Record<string, object> = {};

describe('native input', { tags: 'functional' }, () => {
  const step = selfHosted();

  // Runs before the hook of `selfHosted`, so the emulator is still there.
  afterAll(() => {
    shell('cmd uimode night no');
    shell('settings put system user_rotation 0');
    shell('wm size reset; wm density reset');
    writeFileSync(join(evidence, 'bounds.json'), `${JSON.stringify(measured, null, 2)}\n`);
  });

  /** The account the pasted code signs in. Its first code is spent making its workspaces. */
  const email = `paste-${fresh()}@example.test`;
  let firstCodeAt = 0;

  it(
    'opens the number pad with the code step on a phone 360 units wide',
    step(async ({ server, serverAddress }) => {
      firstCodeAt = Date.now();
      const signIn = await signInAs(server, email);
      await makeWorkspace(server.url, 'Alpha', 'alpha', signIn);
      await makeWorkspace(server.url, 'Beta', 'beta', signIn);
      shell('settings put system accelerometer_rotation 0');
      shell('wm size 1080x2340; wm density 480');
      await openSignIn(serverAddress);
      await openCodeEntry('hello', 'person@example.test');
      const button = boundsOf(await readTree(), signInLabel);
      const pad = keyboardTop();
      keep('sign-in-above-pad');
      measured['sign-in-above-pad'] = { button, pad };
      expect(button.bottom).toBeLessThanOrEqual(pad);
    }),
    stepTimeout,
  );

  for (const { name, rotation, id, titleBarStays } of layouts)
    it(
      `keeps the boxes and both error lines whole above the number pad, ${name}`,
      step(async () => {
        shell(`settings put system user_rotation ${rotation}`);
        await sleep(2000);
        const expectWholeBoxes = (tree: string) => {
          const boxes = boundsOf(tree, codeLabel);
          expect(boxes.height).toBeGreaterThanOrEqual(boxHeight * pixelsPerUnit);
          expect(boxes.bottom).toBeLessThanOrEqual(keyboardTop());
        };
        const expectReadable = async (line: string, problem: string) => {
          // UIAutomator writes an apostrophe as it is, which `waitForText` does not look for.
          await expect.poll(readTree, { timeout: 20_000 }).toContain(`text="${line}"`);
          const tree = await readTree();
          const text = boundsOf(tree, line);
          const pad = keyboardTop();
          keep(`${id}-${problem}`);
          measured[`${id}-${problem}`] = { text, boxes: boundsOf(tree, codeLabel), pad };
          expect(text.bottom).toBeLessThanOrEqual(pad);
          expect(text.height).toBeGreaterThanOrEqual(lineHeight * pixelsPerUnit);
          expectWholeBoxes(tree);
        };

        await emptyWith('input keyevent KEYCODE_DEL');
        // A busy emulator takes a moment to drop the title from the tree after the bar is gone from the screen.
        await (titleBarStays ? waitForText : waitForNoText)(titleBar);
        const empty = await readTree();
        keep(`${id}-empty`);
        measured[`${id}-empty`] = { boxes: boundsOf(empty, codeLabel), pad: keyboardTop() };
        expectWholeBoxes(empty);

        await replaceText('41');
        paste();
        await expectReadable(notACode, 'rejected-paste');

        // The last digit sends the code.
        await replaceText('000000');
        await expectReadable(refusedCode, 'refused-code');

        // Back closes the pad first, which brings the title bar back, and stays on the page.
        shell('input keyevent KEYCODE_BACK');
        await waitForText(titleBar);
        await waitForText(refusedCode);
        keep(`${id}-pad-closed`);

        // The pad opening on an empty field, with no key pressed since: a key makes Android scroll to the field.
        const openPad = async () => {
          await tap(codeLabel);
          await expect.poll(keyboardIsOpen, { timeout: 20_000 }).toBe(true);
        };
        await openPad();
        await emptyWith('input keyevent KEYCODE_DEL');
        shell('input keyevent KEYCODE_BACK');
        await waitForText(titleBar);
        await openPad();
        await (titleBarStays ? waitForText : waitForNoText)(titleBar);
        const justOpened = await readTree();
        keep(`${id}-pad-just-opened`);
        measured[`${id}-pad-just-opened`] = {
          boxes: boundsOf(justOpened, codeLabel),
          pad: keyboardTop(),
        };
        expectWholeBoxes(justOpened);
      }),
      stepTimeout,
    );

  // Only Android lays the title bar out, so no host test can show it back without a height.
  it(
    'brings the title bar back when the phone went dark while it was away',
    step(async () => {
      await waitForNoText(titleBar);
      shell('cmd uimode night yes');
      await sleep(2000);
      shell('input keyevent KEYCODE_BACK');
      await waitForText(titleBar);
      keep('landscape-dark-pad-closed');
    }),
    stepTimeout,
  );

  it(
    'signs in with a code pasted from the clipboard with a space in it',
    step(async ({ server }) => {
      shell('settings put system user_rotation 0');
      await sleep(Math.max(2000, firstCodeAt + resendWait - Date.now()));
      await tap(changeLabel);
      await openCodeEntry(`${server.code.slice(0, 3)} ${server.code.slice(3)}`, email);
      paste();
      await placeOf(barName('Alpha'));
      keep('signed-in-by-paste');
    }),
    stepTimeout,
  );

  it(
    'keeps two quick taps on one spot of Try again on that button',
    step(async ({ whilePaused }) => {
      await whilePaused(async () => {
        // Alpha opened by itself with the sign-in. Beta's first load has to run out of time, as nothing answers it.
        await tap(switchText);
        await tap('Beta');
        await tap(teamTitle);
        await tapTile(agentsTitle);
        await waitForText(tryAgainLabel, 120_000);
        const before = await readTree();
        const button = boundsOf(before, tryAgainLabel);
        // Low on the button, where a tap would first miss it if the connection bar shrank or left.
        const spot = `${Math.round((button.left + button.right) / 2)} ${button.bottom - 4}`;
        shell(`input tap ${spot}; input tap ${spot}`);
        await waitForText(tryingText);
        const after = await readTree();
        keep('retry-tapped-twice');
        measured.retry = { button };
        const { top, bottom } = boundsOf(after, tryingText);
        expect({ top, bottom }).toEqual({ top: button.top, bottom: button.bottom });
      });
      await waitForText(noAgents.title);
      keep('retry-answered');
    }),
    setupTimeout,
  );
});
