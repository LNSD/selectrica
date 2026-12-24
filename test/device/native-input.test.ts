/** @module-tag e2e */
// What the host tests of sign-in and of trying again cannot show, on this worktree's Android emulator: Android's
// clipboard reaching the code field, both of the field's error lines above the real number pad, and two taps on one
// spot of the glass. What is submitted and how many requests are sent is checked on the host, in
// `test/mobile/sign-in.test.tsx` and `test/mobile/retry.test.tsx`.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, describe, expect, it } from 'vitest';
import { loadingAgentsText, noAgents } from '../../src/app/agents/messages';
import { tryAgainLabel } from '../../src/app/request-state/messages';
import {
  changeLabel,
  codeLabel,
  emailLabel,
  haveCodeLabel,
  refusedCode,
  sentTo,
  signOutLabel,
} from '../../src/app/sign-in/messages';
import { accountLabel, barName, switchText, switchToText } from '../../src/app/workspace/messages';
import { fresh, makeWorkspace, post, signInAs } from '../bounds/server';
import { evidence, keep, placeOf, readTree, shell, tap, typeText, waitForText } from './screen';
import { openSignIn, selfHosted, setupTimeout, stepTimeout } from './self-hosted';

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

/** The top edge of the open keyboard, in pixels. */
const keyboardTop = () => {
  const frame = /type=ime frame=\[-?\d+,(\d+)\]\[\d+,\d+\][^\n]*visible=true/.exec(
    shell('dumpsys window displays'),
  );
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

/** Leaves `clipboard` on the clipboard, then opens the code step for `email`, where the number pad opens by itself. */
const openCodeEntry = async (clipboard: string, email: string) => {
  await tap(emailLabel);
  await cut(clipboard);
  await typeText(email);
  await tap(haveCodeLabel);
  await waitForText(sentTo(email));
};

/** A 1080 by 2340 screen at 480 dpi is 360 by 780 units. */
const pixelsPerUnit = 3;
const lineHeight = 20;
const boxHeight = 56;

// `go` is where the emulator's keyboard draws the pad's go key. An Enter sent by adb is a hardware key instead, for which
// Android closes the pad.
const layouts = [
  { name: 'upright, 360 wide', rotation: 0, id: 'portrait', go: '940 2110', boxesFit: true },
  // Too low on its side for whole boxes, a known limit. The two lines must still be readable.
  { name: 'on its side, 360 tall', rotation: 1, id: 'landscape', go: '2062 874', boxesFit: false },
];

const measured: Record<string, object> = {};

describe('native input', { tags: 'functional' }, () => {
  const step = selfHosted();

  // Runs before the hook of `selfHosted`, so the emulator is still there.
  afterAll(() => {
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
      expect(keyboardTop()).toBeGreaterThan(0);
    }),
    stepTimeout,
  );

  for (const { name, rotation, id, go, boxesFit } of layouts)
    it(
      `keeps both error lines readable above the number pad, ${name}`,
      step(async () => {
        shell(`settings put system user_rotation ${rotation}`);
        await sleep(2000);
        const expectReadable = async (line: string, problem: string) => {
          // UIAutomator writes an apostrophe as it is, which `waitForText` does not look for.
          await expect.poll(readTree, { timeout: 20_000 }).toContain(`text="${line}"`);
          const tree = await readTree();
          const text = boundsOf(tree, line);
          const boxes = boundsOf(tree, codeLabel);
          const pad = keyboardTop();
          keep(`${id}-${problem}`);
          measured[`${id}-${problem}`] = { text, boxes, pad };
          expect(text.bottom).toBeLessThanOrEqual(pad);
          expect(text.height).toBeGreaterThanOrEqual(lineHeight * pixelsPerUnit);
          if (boxesFit) expect(boxes.height).toBeGreaterThanOrEqual(boxHeight * pixelsPerUnit);
        };

        await replaceText('41');
        paste();
        await expectReadable(notACode, 'rejected-paste');

        await replaceText('000000');
        shell(`input tap ${go}`);
        await expectReadable(refusedCode, 'refused-code');
      }),
      stepTimeout,
    );

  it(
    'signs in with a code pasted from the clipboard with a space in it',
    step(async ({ server }) => {
      shell('settings put system user_rotation 0');
      // The server sends one email no second code within a minute.
      await sleep(Math.max(2000, firstCodeAt + 61_000 - Date.now()));
      await post(server.url, '/auth/send-code', { email });
      await tap(changeLabel);
      await openCodeEntry(`${server.code.slice(0, 3)} ${server.code.slice(3)}`, email);
      paste();
      shell('input keyevent KEYCODE_ENTER');
      await placeOf(barName('Alpha'));
      keep('signed-in-by-paste');
    }),
    stepTimeout,
  );

  it(
    'keeps two quick taps on one spot of Try again on that button, away from Account',
    step(async ({ whilePaused }) => {
      await whilePaused(async () => {
        // Alpha opened by itself with the sign-in. Beta's first load has to run out of time, as nothing answers it.
        await tap(switchText);
        await tap('Beta');
        await tap(switchToText('Beta'));
        await waitForText(tryAgainLabel, 120_000);
        const before = await readTree();
        const button = boundsOf(before, tryAgainLabel);
        // Low on the button, the part the Account row reaches first if what is above it shrinks.
        const spot = `${Math.round((button.left + button.right) / 2)} ${button.bottom - 4}`;
        shell(`input tap ${spot}; input tap ${spot}`);
        await waitForText(loadingAgentsText);
        const after = await readTree();
        keep('retry-tapped-twice');
        const account = boundsOf(before, accountLabel);
        measured.retry = { button, account };
        expect(after).not.toContain(`text="${signOutLabel}"`);
        expect(boundsOf(after, loadingAgentsText)).toEqual(button);
        expect(boundsOf(after, accountLabel)).toEqual(account);
      });
      await waitForText(noAgents.title);
      keep('retry-answered');
    }),
    setupTimeout,
  );
});
