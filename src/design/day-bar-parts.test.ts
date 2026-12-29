/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { contrast } from './contrast';
import { barParts, type DayCount, partColor, partGap, plotHeight } from './day-bar-parts';
import { colorsOf, shownOn, surfaceNames, target, themeNames } from './palette';

const tall = (day: DayCount, highest: number) => {
  const parts = barParts(day, highest);
  return parts.reduce((sum, { height }) => sum + height, (parts.length - 1) * partGap);
};
const kinds = (day: DayCount, highest: number) => barParts(day, highest).map(({ kind }) => kind);

describe('a day bar', () => {
  it('is as tall as its share of the highest day', () => {
    expect(tall({ total: 12, failed: 0 }, 12)).toBe(plotHeight);
    expect(tall({ total: 6, failed: 0 }, 12)).toBe(plotHeight / 2);
    expect(tall({ total: 6, failed: 2 }, 12)).toBe(plotHeight / 2);
    expect(tall({ total: 12, failed: 12 }, 12)).toBe(plotHeight);
  });

  it('splits what it draws between the failed part, on top, and the rest', () => {
    const [failed, rest] = barParts({ total: 12, failed: 6 }, 12);

    expect(failed).toEqual({ kind: 'failed', height: (plotHeight - partGap) / 2 });
    expect(rest).toEqual({ kind: 'rest', height: (plotHeight - partGap) / 2 });
  });

  it('is a stub on a day with nothing, also when every day is zero', () => {
    expect(barParts({ total: 0, failed: 0 }, 9)).toEqual([{ kind: 'stub', height: 2 }]);
    expect(barParts({ total: 0, failed: 0 }, 0)).toEqual([{ kind: 'stub', height: 2 }]);
  });

  it('keeps a single run taller than a stub beside a day with a hundred', () => {
    expect(barParts({ total: 1, failed: 0 }, 100)).toEqual([{ kind: 'rest', height: 4 }]);
  });

  it('keeps a single failed run visible, set apart on a stub, beside a day with a hundred', () => {
    expect(barParts({ total: 1, failed: 1 }, 100)).toEqual([
      { kind: 'failed', height: 4 },
      { kind: 'stub', height: 2 },
    ]);
  });

  it('keeps one failure among a hundred, and one success among a hundred, visible', () => {
    expect(barParts({ total: 100, failed: 1 }, 100)[0]).toEqual({ kind: 'failed', height: 4 });
    expect(barParts({ total: 100, failed: 99 }, 100)[1]).toEqual({ kind: 'rest', height: 4 });
  });
});

describe('every day of up to a hundred', () => {
  it('shows each kind it has, never too small to see and never taller than the plot', () => {
    //* Given
    const days = Array.from({ length: 101 }, (_, total) =>
      Array.from({ length: total + 1 }, (_, failed) => ({ total, failed })),
    ).flat();

    //* When
    const wrong = days.filter((day) => {
      const least = { failed: 4, rest: 4, stub: 2 };
      const expected = [
        ...(day.failed > 0 ? ['failed'] : []),
        day.total > day.failed ? 'rest' : 'stub',
      ];
      return (
        kinds(day, 100).join() !== expected.join() ||
        barParts(day, 100).some(({ kind, height }) => height < least[kind]) ||
        tall(day, 100) > plotHeight + 1e-9
      );
    });

    //* Then
    expect(wrong).toEqual([]);
  });
});

describe('the colours of the day bars', () => {
  it.each(['L', 'D'] as const)('stand out from every surface a card can have, in %s', (mode) => {
    const below = themeNames.flatMap((theme) => {
      const colors = colorsOf(theme, mode);
      return Object.values(partColor).flatMap((member) =>
        surfaceNames
          .filter((surface) => contrast(colors[member], colors[surface]) < target('non-text'))
          .map((surface) => `${theme}: ${member} on ${surface}`),
      );
    });

    expect(below).toEqual([]);
  });

  it('are measured by the palette on every surface, and never the brand red', () => {
    for (const member of Object.values(partColor)) {
      expect(shownOn.find((shown) => shown.member === member)?.on).toEqual(surfaceNames);
    }
    expect(Object.values(partColor)).not.toContain('accent');
  });
});
