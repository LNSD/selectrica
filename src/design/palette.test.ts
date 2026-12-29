/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import { contrast } from './contrast';
import { colorsOf, exempt, type Mode, shownOn, surfaceNames, target, themeNames } from './palette';

const modes: ReadonlyArray<Mode> = ['L', 'D'];
const palettes = themeNames.flatMap((theme) => modes.map((mode) => [theme, mode] as const));

/**
 * The least two states may differ. Colour is what sets two marks apart at a glance, so it is just under the closest pair
 * Selectric had before there were themes: working and offline in light, at 0.152.
 */
const leastBetweenStates = 0.15;
/**
 * The least a state may differ from a tinted theme's accent. It is lower, because an accent never marks a state and a
 * state has a symbol or a word beside its colour, but still four times what the eye can tell. The closest pair is
 * offline and the light accent of teal, at 0.083. A tint that falls below it is to be changed, not this.
 */
const leastFromAccent = 0.08;

/** How far apart two colours look, as their distance in OKLab, where about 0.02 is the least the eye tells. */
const difference = (one: string, other: string) => {
  const lab = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const s = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const to = lab(other);
  return Math.hypot(...lab(one).map((value, at) => value - to[at]));
};

describe('the palette', () => {
  test.each(palettes)(
    'of %s meets every contrast target on every surface a member is shown on, in %s',
    (theme, mode) => {
      const colors = colorsOf(theme, mode);
      const below = shownOn.flatMap(({ member, use, on }) =>
        on
          .map((surface) => ({
            pair: `${member} on ${surface}`,
            ratio: contrast(colors[member], colors[surface]),
          }))
          .filter(({ ratio }) => ratio < target(use)),
      );

      expect(below).toEqual([]);
    },
  );

  test.each(palettes)(
    'of %s tells each state from the others and from its accent, in %s',
    (theme, mode) => {
      const colors = colorsOf(theme, mode);
      const states = ['working', 'idle', 'failed', 'warning', 'offline'] as const;
      const pairs = states.flatMap((state, at) => [
        ...states.slice(at + 1).map((other) => ({ one: state, other, least: leastBetweenStates })),
        // Selectric's accent and its failure are both red: a word and an octagon tell them apart (adr-016 decision 4).
        ...(theme === 'selectric' && state === 'failed'
          ? []
          : [{ one: state, other: 'accent' as const, least: leastFromAccent }]),
      ]);
      const close = pairs
        .map(({ one, other, least }) => ({
          pair: `${one} and ${other}`,
          least,
          apart: difference(colors[one], colors[other]),
        }))
        .filter(({ apart, least }) => apart < least);

      expect(close).toEqual([]);
    },
  );

  test.each(palettes.filter(([theme]) => theme !== 'selectric'))(
    'of %s fills the primary button with its accent, in %s',
    (theme, mode) => {
      const { primaryFill, accent } = colorsOf(theme, mode);

      expect(primaryFill).toBe(accent);
    },
  );

  test('measures every member, or names why it is exempt', () => {
    const measured = new Set<string>([...surfaceNames, ...shownOn.map(({ member }) => member)]);
    const unmeasured = Object.keys(colorsOf('selectric', 'L')).filter(
      (member) => !measured.has(member) && !(member in exempt),
    );
    const both = Object.keys(exempt).filter((member) => measured.has(member));
    const unreasoned = Object.entries(exempt).filter(([, reason]) => !reason?.trim());

    expect({ unmeasured, both, unreasoned }).toEqual({ unmeasured: [], both: [], unreasoned: [] });
  });

  test('reproduces the contrast contract', () => {
    expect(contrast('#f43c29', '#ffffff')).toBeCloseTo(3.8, 2);
    expect(contrast('#fafafa', '#18181b')).toBeCloseTo(16.97, 2);
    expect(contrast('#18181b', '#e4e4e7')).toBeCloseTo(13.96, 2);
  });
});
