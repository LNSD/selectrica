/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { isSwipe, neighbour, stepOnRelease, stepUnder } from './swipe';

const width = 200;

describe('a drag on the workspace bar', () => {
  it.each([
    ['sideways', { dx: -30, dy: 5 }, true],
    ['down, to pull', { dx: 5, dy: 60 }, false],
    ['up and mostly down the list, a little sideways', { dx: 30, dy: -40 }, false],
    ['too short to tell', { dx: 6, dy: 0 }, false],
  ])('%s is a swipe: %j %s', (_, drag, swipe) => {
    expect(isSwipe(drag)).toBe(swipe);
  });
});

describe('a swipe', () => {
  it('shows the workspace that fills more of the bar while the finger is down', () => {
    expect([-120, -80, 0, 80, 120].map((dx) => stepUnder(dx, width))).toEqual([1, 0, 0, 0, -1]);
  });

  it.each([
    ['slow and short stays', -40, -0.1, 0],
    ['slow and far enough shows the next', -60, -0.1, 1],
    ['slow and far enough the other way shows the previous', 60, 0.1, -1],
    ['a short flick shows the next', -20, -0.8, 1],
    ['a long swipe flicked back stays', -150, 0.8, 0],
    ['a swipe brought back fast to where it began stays', 4, 0.8, 0],
  ])('%s', (_, dx, vx, step) => {
    expect(stepOnRelease(dx, vx, width)).toBe(step);
  });
});

describe('the next and previous workspace', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('follow the order of the list and wrap at its ends', () => {
    expect(neighbour(list, 'a', 1)?.id).toBe('b');
    expect(neighbour(list, 'c', 1)?.id).toBe('a');
    expect(neighbour(list, 'a', -1)?.id).toBe('c');
  });
});
