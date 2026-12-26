/** @module-tag e2e */
// Where Android draws Home's tiles when the phone turns while Home is open, which the renderer of the screen tests does
// not lay out. How many columns a width and a text size get is checked on the host, in `test/mobile/home.test.tsx`.
import { afterAll, describe, expect, it } from 'vitest';
import { keep, launch, readTree, shell } from './screen';
import { selfHosted, setupTimeout } from './self-hosted';

const rotations = { upright: 0, 'on its side': 1 } as const;
type Side = keyof typeof rotations;
const turn = (side: Side) => shell(`settings put system user_rotation ${rotations[side]}`);

const edges = (bounds = '') => {
  const [left = 0, top = 0, right = 0, bottom = 0] = bounds.match(/\d+/g)?.map(Number) ?? [];
  return { left, top, right, bottom };
};
/** How the screen now draws the tiles, in the window that the first node of the tree fills. */
const layout = async () => {
  const tree = await readTree();
  const tile = (name: string) =>
    edges(new RegExp(` content-desc="${name}, [^>]* bounds="([^"]*)"`).exec(tree)?.[1]);
  const [agents, runtimes, settings] = [tile('Agents'), tile('Runtimes'), tile('Settings')];
  const screen = edges(/ bounds="([^"]*)"/.exec(tree)?.[1]);
  return {
    side: screen.right > screen.bottom ? 'on its side' : 'upright',
    pair: agents.right > 0 && agents.top === runtimes.top && agents.right < runtimes.left,
    lastBelow: settings.top > agents.bottom,
    lastAsWideAsThePair: settings.left === agents.left && settings.right === runtimes.right,
    insideTheScreen: settings.right < screen.right,
  };
};
const expectTwoColumns = (side: Side) => {
  // Set again before each reading: Android at times puts the rotation back after it was set, and leaves it there.
  const turned = () => {
    turn(side);
    return layout();
  };
  return expect.poll(turned, { timeout: 30_000, interval: 500 }).toEqual({
    side,
    pair: true,
    lastBelow: true,
    lastAsWideAsThePair: true,
    insideTheScreen: true,
  });
};

describe('the layout of Home', { tags: 'functional' }, () => {
  const step = selfHosted();
  // Runs before the hook of `selfHosted`, so the emulator is still there.
  afterAll(() => turn('upright'));

  const keepsTwoColumns = (opened: Side, turned: Side) =>
    step({ needs: 'workspace' }, async () => {
      shell('settings put system accelerometer_rotation 0');
      turn(opened);
      launch();
      await expectTwoColumns(opened);
      turn(turned);
      try {
        await expectTwoColumns(turned);
      } finally {
        keep(`${opened} then ${turned}`.replaceAll(' ', '-'));
      }
    });

  it(
    'home-turned-to-its-side: keeps its tiles in two columns when it is opened upright and then turned',
    keepsTwoColumns('upright', 'on its side'),
    setupTimeout,
  );

  it(
    'home-turned-upright: keeps its tiles in two columns when it is opened on its side and then turned',
    keepsTwoColumns('on its side', 'upright'),
    setupTimeout,
  );
});
