/** @module-tag e2e */
// What only a device shows of Appearance: where its controls stand, as no host test lays anything out, and leaving it in the
// moment its title bar is redrawn. That is Android's own title bar: without `patches/react-native-screens@4.31.0.patch` the
// app closes, or stops drawing in a debug build. The rest is checked on the host, in `test/mobile/appearance.test.tsx`.
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, describe, expect, it } from 'vitest';
import {
  appearanceSummary,
  appearanceTitle,
  barNames,
  largerTextName,
  modeLine,
  modeNames,
  smallerTextName,
  textSizeWords,
} from '../../src/app/appearance/messages';
import { appId, keep, openLink, placeOf, readTree, shell, waitForText } from './screen';
import { selfHosted, setupTimeout } from './self-hosted';

const tries = 6;
const row = `${appearanceTitle}, ${appearanceSummary('system', { light: 'selectric', dark: 'selectric' })}`;
const processId = () => shell(`pidof ${appId} || true`).trim();
const tapAt = ({ x, y }: { readonly x: number; readonly y: number }) => `input tap ${x} ${y}`;
/** The top and the bottom of the control named `name`, in pixels. */
const sidesOf = async (name: string) => {
  const box = new RegExp(
    `content-desc="${name}"[^>]*?bounds="\\[\\d+,(\\d+)\\]\\[\\d+,(\\d+)\\]"`,
  ).exec(await readTree());
  if (!box) throw new Error(`"${name}" is not on the screen`);
  return { top: Number(box[1]), bottom: Number(box[2]) };
};
const toEnd = async () => {
  for (let swipe = 0; swipe < 4; swipe++) shell('input swipe 540 1700 540 700 200');
  await sleep(1000);
};

describe('Appearance', { tags: 'functional' }, () => {
  const step = selfHosted();
  // Runs before the hook of `selfHosted`, so the emulator is still there.
  afterAll(() => shell('cmd uimode night no'));

  it(
    'appearance-navigation-in-view: shows both Navigation cards without scrolling, also when reopened',
    step({ needs: 'workspace' }, async () => {
      const height = Number(/size: \d+x(\d+)/.exec(shell('wm size'))?.[1]);
      const density = Number(/density: (\d+)/.exec(shell('wm density'))?.[1]);
      // Android's gesture bar is 24 dp high.
      const end = height - (24 * density) / 160;
      openLink('multica://settings');
      for (const time of ['opened', 'reopened']) {
        shell(tapAt(await placeOf(row)));
        for (const name of [barNames.floating, barNames.material]) {
          await placeOf(name);
          expect((await sidesOf(name)).bottom, `${name}, ${time}`).toBeLessThanOrEqual(end);
        }
        keep(`appearance-${time}`);
        shell('input keyevent KEYCODE_BACK');
      }
    }),
    setupTimeout,
  );

  it(
    'appearance-size-to-default: keeps the size button under the finger at the end of the page',
    step({ needs: 'workspace' }, async () => {
      openLink('multica://settings');
      // The step to the default size takes the most from under the buttons: the whole page's reset goes with it.
      for (const [away, words, back] of [
        [largerTextName, textSizeWords(110), smallerTextName],
        [smallerTextName, textSizeWords(90), largerTextName],
      ] as const) {
        // Opened anew each time: room the page added for the step before would help this one.
        shell(tapAt(await placeOf(row)));
        await placeOf(modeNames.system);
        await toEnd();
        shell(tapAt(await placeOf(away)));
        await waitForText(words);
        await toEnd();
        const finger = await placeOf(back);
        shell(tapAt(finger));
        await waitForText(textSizeWords(100));
        await sleep(1000);
        const { top, bottom } = await sidesOf(back);
        keep(`size-from-${words.replace('%', '')}`);
        expect(finger.y, `from ${words}`).toBeGreaterThan(top);
        expect(finger.y, `from ${words}`).toBeLessThan(bottom);
        shell('input keyevent KEYCODE_BACK');
      }
    }),
    setupTimeout,
  );

  it(
    'appearance-left-at-once: stays open when Appearance is left right after System is tapped',
    step({ needs: 'workspace' }, async () => {
      // The harness turns Android's animations off, and only a page that is still leaving can fail here.
      shell('settings put global transition_animation_scale 1');
      shell('settings put global animator_duration_scale 1');
      openLink('multica://settings');
      for (const [night, forced, drawn] of [
        ['no', 'dark', 'D'],
        ['yes', 'light', 'L'],
      ] as const) {
        shell(`cmd uimode night ${night}`);
        for (let attempt = 1; attempt <= tries; attempt++) {
          shell(tapAt(await placeOf(row)));
          const system = await placeOf(modeNames.system);
          shell(tapAt(await placeOf(modeNames[forced])));
          await waitForText(modeLine(forced, drawn));
          const before = processId();
          expect(before).not.toBe('');

          // Back lands while the page is redrawn. After the whole tap it would come too late in a debug build, and with
          // no pause it can overtake the tap. Without the patch about one try in five fails, hence the number of tries.
          shell(`${tapAt(system)} & sleep 0.1; input keyevent KEYCODE_BACK; wait`);
          await sleep(1000);

          expect(processId(), `the app closed on try ${attempt} from ${forced}`).toBe(before);
          // A debug build outlives the failure without a screen, so its process alone does not tell.
          await placeOf(row, 15_000);
        }
      }
      keep('settings-after-leaving-appearance');
    }),
    setupTimeout,
  );
});
