/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import { partWidths, tilePlaces } from './tile-layout';

const above = { paired: true, beside: false };
const row = { paired: false, beside: true };

// A 360 wide phone leaves a menu 328, and an 800 wide one on its side 768.
describe('the places of three tiles', () => {
  test.each([
    ['two columns at the default text size', 328, 1, [above, above, row]],
    ['two columns with text at 115%', 328, 1.15, [above, above, row]],
    ['one column with text at 130%', 328, 1.3, Array(3).fill({ paired: false, beside: false })],
    ['one column with text at 200%', 328, 2, Array(3).fill({ paired: false, beside: false })],
    [
      'two columns, never three, on a phone on its side',
      768,
      1,
      [{ paired: true, beside: true }, { paired: true, beside: true }, row],
    ],
  ])('are %s', (_name, width, fontScale, places) => {
    expect(tilePlaces(3, { width, fontScale })).toEqual(places);
  });

  test('change at the least widths themselves', () => {
    const [first] = tilePlaces(2, { width: 276, fontScale: 1 });
    const [narrower] = tilePlaces(2, { width: 275, fontScale: 1 });
    expect([first?.paired, narrower?.paired]).toEqual([true, false]);
    const [wide] = tilePlaces(2, { width: 572, fontScale: 1 });
    const [lessWide] = tilePlaces(2, { width: 571, fontScale: 1 });
    expect([wide?.beside, lessWide?.beside]).toEqual([true, false]);
  });
});

test('an even number of tiles leaves none alone on its row', () => {
  expect(tilePlaces(4, { width: 328, fontScale: 1 })).toEqual([above, above, above, above]);
});

test('a tile of a group takes a whole row, and the tiles after it pair among themselves', () => {
  const places = (count: number) => tilePlaces(count, { width: 328, fontScale: 1, groups: 1 });
  expect(places(2)).toEqual([row, row]);
  expect(places(3)).toEqual([row, above, above]);
  expect(places(4)).toEqual([row, above, above, row]);
});

describe('a summary and its menu', () => {
  test.each([
    ['a phone upright', 328, 1, undefined],
    ['a phone on its side', 768, 1, { summary: 447, menu: 297 }],
    ['the least width for both', 584, 1, { summary: 280, menu: 280 }],
    ['one less than that', 583, 1, undefined],
    ['a phone on its side with text at 200%', 768, 2, undefined],
  ])('in %s', (_name, width, fontScale, widths) => {
    expect(partWidths({ width, fontScale })).toEqual(widths);
  });
});
