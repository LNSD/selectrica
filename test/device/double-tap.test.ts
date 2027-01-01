/** @module-tag e2e */
// Which view Android gives the second tap of a double tap on More to, as the menu arrives over a Material bar. The renderer
// of the screen tests lays nothing out; how long the menu guards the spot is checked there, in `test/mobile/places.test.tsx`.
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { moreTitle } from '../../src/app/places/messages';
import { settingsTitle } from '../../src/app/settings/messages';
import { switchText } from '../../src/app/workspace/messages';
import {
  inFront,
  keep,
  launch,
  openLink,
  placeOf,
  readTree,
  shell,
  tap,
  waitForNoText,
  waitForText,
} from './screen';
import { openTeam, selfHosted, setAnimationScales, setupTimeout } from './self-hosted';

const back = () => shell('input keyevent KEYCODE_BACK');

describe('a double tap on More in a Material bar', { tags: 'functional' }, () => {
  const step = selfHosted();

  it(
    'double-tap-more: leaves the menu open, and a tap on Settings then opens it',
    step({ needs: 'workspace' }, async () => {
      openLink('multica://settings/appearance');
      await tap('Material');
      launch();
      await openTeam();
      const { x, y } = await placeOf(moreTitle);
      const spot = `${x} ${y}`;
      const expectMenu = async (name: string) => {
        await waitForText(switchText);
        // A screen opened by the second tap would have come by now.
        await sleep(1000);
        expect(await readTree()).toContain(`text="${switchText}"`);
        keep(name);
      };
      // As on a phone: the sheet fades in while the second tap comes.
      setAnimationScales('1');
      try {
        for (const gap of [0.15, 0.3, 0.4]) {
          shell(`input tap ${spot}; sleep ${gap}; input tap ${spot}`);
          await expectMenu(`double-tap-${gap * 1000}`);
          back();
          await waitForNoText(switchText);
        }
        // A second touch that stays down past the guard: nothing looks pressed, and nothing opens as it lifts.
        shell(
          `input tap ${spot}; sleep 0.2; input swipe ${spot} ${spot} 3000 >/dev/null 2>&1 & sleep 1.5`,
        );
        keep('second-tap-held');
        await sleep(2500);
        await expectMenu('second-tap-lifted');
        // The same spot, as a person who has read the menu taps it.
        shell(`input tap ${spot}`);
        await expect.poll(readTree, { timeout: 30_000 }).not.toContain(`text="${switchText}"`);
        await waitForText(settingsTitle);
        expect(inFront()).toBe(true);
        keep('settings');
      } finally {
        setAnimationScales('0');
      }
    }),
    setupTimeout,
  );
});
