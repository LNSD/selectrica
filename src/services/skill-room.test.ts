/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { roomFor, textLimits } from './skill-room';

const quarter = textLimits.total / 4;
const kept = (skill: string, openedAt: number, bytes: number = quarter) => ({
  skill,
  openedAt,
  bytes,
});

describe('the room for a skill’s text', () => {
  it('takes nothing while all fit, to the last byte', () => {
    const others = [kept('a', 1), kept('b', 2), kept('c', 3)];
    expect(roomFor({ openedAt: 4, bytes: quarter }, others)).toEqual([]);
    expect(roomFor({ openedAt: 4, bytes: quarter + 1 }, others)).toEqual([others[0]]);
  });

  it('comes from those opened longest ago, in whatever order they are kept', () => {
    const [newer, empty, oldest, older] = [
      kept('newer', 3),
      kept('empty', 0, 0),
      kept('oldest', 1),
      kept('older', 2),
    ];
    expect(roomFor({ openedAt: 4, bytes: 3 * quarter }, [newer, empty, oldest, older])).toEqual([
      oldest,
      older,
    ]);
  });

  it('is never taken from one opened later, and then nothing goes at all', () => {
    const others = [kept('older', 1), kept('on screen', 9)];
    expect(roomFor({ openedAt: 5, bytes: 4 * quarter }, others)).toBeUndefined();
  });
});
