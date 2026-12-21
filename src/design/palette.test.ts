import { describe, expect, test } from 'vitest';
import { contrast } from './contrast';
import { colorsOf, exempt, type Mode, shownOn, surfaceNames, target } from './palette';

const modes: ReadonlyArray<Mode> = ['L', 'LH', 'D', 'DH'];

describe('the palette', () => {
  test.each(modes)(
    'meets every contrast target on every surface a member is shown on, in %s',
    (mode) => {
      const colors = colorsOf(mode);
      const below = shownOn.flatMap(({ member, use, on }) =>
        on
          .map((surface) => ({
            pair: `${member} on ${surface}`,
            ratio: contrast(colors[member], colors[surface]),
          }))
          .filter(({ ratio }) => ratio < target(use, mode)),
      );

      expect(below).toEqual([]);
    },
  );

  test('measures every member, or names why it is exempt', () => {
    const measured = new Set<string>([...surfaceNames, ...shownOn.map(({ member }) => member)]);
    const unmeasured = Object.keys(colorsOf('L')).filter(
      (member) => !measured.has(member) && !(member in exempt),
    );
    const both = Object.keys(exempt).filter((member) => measured.has(member));
    const unreasoned = Object.entries(exempt).filter(([, reason]) => !reason?.trim());

    expect({ unmeasured, both, unreasoned }).toEqual({ unmeasured: [], both: [], unreasoned: [] });
  });

  test('reproduces the contrast contract', () => {
    expect(contrast('#f43c29', '#ffffff')).toBeCloseTo(3.8, 2);
    expect(contrast('#cb3222', '#eeeef0')).toBeCloseTo(4.51, 2);
    expect(contrast('#fafafa', '#18181b')).toBeCloseTo(16.97, 2);
    expect(contrast('#18181b', '#e4e4e7')).toBeCloseTo(13.96, 2);
  });
});
