/** @module-tag e2e */
// Where Android draws the tiles of Home and of Team home when the phone turns while they are open, which the renderer of
// the screen tests does not lay out. What a width and a text size get is checked on the host, in
// `src/design/tile-layout.test.ts` and `test/mobile/team.test.tsx`.
import { afterAll, describe, expect, it } from 'vitest';
import { runtimesTitle } from '../../src/app/computers/messages';
import { skillsTitle } from '../../src/app/skills/messages';
import { squadsTitle } from '../../src/app/squads/messages';
import { teamTitle } from '../../src/app/team/messages';
import { keep, launch, readTree, shell, tap, waitForText } from './screen';
import { selfHosted, setupTimeout } from './self-hosted';

const rotations = { upright: 0, 'on its side': 1 } as const;
type Side = keyof typeof rotations;
const turn = (side: Side) => shell(`settings put system user_rotation ${rotations[side]}`);

const edges = (bounds = '') => {
  const [left = 0, top = 0, right = 0, bottom = 0] = bounds.match(/\d+/g)?.map(Number) ?? [];
  return { left, top, right, bottom };
};
/** How the screen now draws two of its tiles, in the window that the first node of the tree fills. */
const layout = async (first: string, second: string) => {
  const tree = await readTree();
  const tile = (name: string) =>
    edges(new RegExp(` content-desc="${name}, [^>]* bounds="([^"]*)"`).exec(tree)?.[1]);
  const [one, two] = [tile(first), tile(second)];
  const screen = edges(/ bounds="([^"]*)"/.exec(tree)?.[1]);
  const middle = screen.right / 2;
  return {
    side: screen.right > screen.bottom ? 'on its side' : 'upright',
    arranged:
      one.right > 0 && one.top === two.top && one.right < two.left
        ? 'side by side'
        : one.right > 0 && two.top > one.bottom && one.left === two.left && one.right === two.right
          ? 'one under the other'
          : 'neither',
    besideTheSummary: one.left > middle,
    insideTheScreen: two.right < screen.right,
  };
};
const expectLayout = (
  side: Side,
  tiles: readonly [string, string],
  expected: { readonly arranged: string; readonly besideTheSummary: boolean },
) => {
  // Set again before each reading: Android at times puts the rotation back after it was set, and leaves it there.
  const turned = () => {
    turn(side);
    return layout(...tiles);
  };
  return expect
    .poll(turned, { timeout: 30_000, interval: 500 })
    .toEqual({ side, insideTheScreen: true, ...expected });
};
/** Auto and Settings make a pair, under the whole row of Team, however the phone is held. */
const expectHome = (side: Side) =>
  expectLayout(side, ['Auto', 'Settings'], {
    arranged: 'side by side',
    besideTheSummary: false,
  });
/**
 * Agents and Squads each take the row of their section, under the summary or, with the phone on its side, beside it.
 * Skills and Runtimes share the row under them, which is below the fold on its side.
 */
const expectTeam = async (side: Side) => {
  await expectLayout(side, ['Agents', squadsTitle], {
    arranged: 'one under the other',
    besideTheSummary: side === 'on its side',
  });
  if (side === 'upright')
    await expectLayout(side, [skillsTitle, runtimesTitle], {
      arranged: 'side by side',
      besideTheSummary: false,
    });
};

describe('the layout of Home and of Team home', { tags: 'functional' }, () => {
  const step = selfHosted();
  // Runs before the hook of `selfHosted`, so the emulator is still there.
  afterAll(() => turn('upright'));

  const follows = (opened: Side, turned: Side) =>
    step({ needs: 'workspace' }, async () => {
      shell('settings put system accelerometer_rotation 0');
      const name = (screen: string) => `${screen} ${opened} then ${turned}`.replaceAll(' ', '-');
      turn(opened);
      launch();
      await expectHome(opened);
      turn(turned);
      try {
        await expectHome(turned);
      } finally {
        keep(name('home'));
      }
      turn(opened);
      await expectHome(opened);
      await tap(teamTitle);
      await waitForText(squadsTitle);
      await expectTeam(opened);
      turn(turned);
      try {
        await expectTeam(turned);
      } finally {
        keep(name('team'));
      }
    });

  it(
    'home-turned-to-its-side: lays out its tiles, and those of Team home, for each side when opened upright and then turned',
    follows('upright', 'on its side'),
    setupTimeout,
  );

  it(
    'home-turned-upright: lays out its tiles, and those of Team home, for each side when opened on its side and then turned',
    follows('on its side', 'upright'),
    setupTimeout,
  );
});
