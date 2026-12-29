/** @module-tag e2e */
// Leaving Appearance in the moment its title bar is redrawn, which only Android's own title bar can fail: without
// `patches/react-native-screens@4.31.0.patch` the app closes, or stops drawing in a debug build. What the page shows is checked on the host, in
// `test/mobile/appearance.test.tsx`.
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, describe, expect, it } from 'vitest';
import {
  appearanceSummary,
  appearanceTitle,
  modeLine,
  modeNames,
} from '../../src/app/appearance/messages';
import { appId, keep, openLink, placeOf, shell, waitForText } from './screen';
import { selfHosted, setupTimeout } from './self-hosted';

const tries = 6;
const row = `${appearanceTitle}, ${appearanceSummary('system', { light: 'selectric', dark: 'selectric' })}`;
const processId = () => shell(`pidof ${appId} || true`).trim();
const tapAt = ({ x, y }: { readonly x: number; readonly y: number }) => `input tap ${x} ${y}`;

describe('leaving Appearance', { tags: 'functional' }, () => {
  const step = selfHosted();
  // Runs before the hook of `selfHosted`, so the emulator is still there.
  afterAll(() => shell('cmd uimode night no'));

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
