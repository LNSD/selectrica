/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { imageBox } from './image-box';
import { around, kept, whole, zoomLimits } from './zoom';

const frame = { width: 400, height: 800 };
const picture = { width: 400, height: 200 };

describe('an image made larger', () => {
  it('keeps what is under the fingers there', () => {
    const point = { x: 100, y: 50 };
    const zoom = around({ scale: 2, x: 30, y: -10 }, 1.5, point);
    const under = (at: { scale: number; x: number; y: number }) => [
      (point.x - at.x) / at.scale,
      (point.y - at.y) / at.scale,
    ];
    expect(under(zoom)).toEqual(under({ scale: 2, x: 30, y: -10 }));
  });

  it('is never smaller than it opened, nor larger than its limit', () => {
    expect(around(whole, 0.2, { x: 0, y: 0 }).scale).toBe(1);
    expect(around(whole, 100, { x: 0, y: 0 }).scale).toBe(zoomLimits.most);
  });

  it('cannot be moved out of its frame, nor along a side that fits in it', () => {
    expect(kept({ scale: 2, x: 900, y: 900 }, picture, frame)).toEqual({ scale: 2, x: 200, y: 0 });
    expect(kept({ scale: 1, x: 50, y: 50 }, picture, frame)).toEqual(whole);
  });
});

describe('the room of an image', () => {
  const screen = { width: 360, screenHeight: 800 };

  it.each([
    ['a wide one fills the width', { width: 1600, height: 1200 }, { width: 360, height: 270 }],
    ['a tall one is bounded', { width: 1080, height: 2400 }, { width: 208, height: 360 }],
    ['a small one leaves room for words', { width: 16, height: 16 }, { width: 208, height: 132 }],
    ['one of unknown size', undefined, { width: 360, height: 270 }],
  ])('%s', (_, size, box) => {
    expect(imageBox(size, screen).box).toEqual(box);
  });

  it('is never wider than what holds it, and a small image is not blown up in it', () => {
    expect(imageBox({ width: 16, height: 16 }, { width: 150, screenHeight: 300 })).toEqual({
      box: { width: 150, height: 132 },
      drawn: { width: 16, height: 16 },
    });
  });
});
