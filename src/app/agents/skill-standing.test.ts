/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, it } from 'vitest';
import { SkillId } from '../../client/skills';
import { type SkillsRead, standingOfSkill } from './skill-standing';

const minute = 60_000;
const loadedAt = 10 * minute;
const commit = { id: SkillId.make('s1'), name: 'commit' };

/** The skills as the phone holds them: current, unless `over` says otherwise. */
const holding = (
  over: { readonly [K in 'behind' | 'refreshing' | 'savedCopy']?: boolean } & {
    readonly unreadable?: number;
  } = {},
): SkillsRead => {
  const { behind = false, refreshing = false, savedCopy = false, unreadable = 0 } = over;
  return {
    ready: {
      copy: Option.some({ skills: [commit], unreadable, loadedAt }),
      behind,
      refreshing,
    },
    savedCopy,
  };
};
const its = (over: object = {}) => ({
  id: SkillId.make('s1'),
  name: 'commit',
  enabled: true,
  restricted: false,
  ...over,
});
const other = its({ id: SkillId.make('s2'), name: 'plan' });

describe('one of an agent’s skills', () => {
  it('opens the skill of its ID, whatever either list calls it', () => {
    expect(standingOfSkill(its({ name: 'renamed' }), loadedAt, holding())).toEqual({
      kind: 'opens',
      skill: commit,
    });
  });

  it('is restricted when the server says so, listed or not', () => {
    for (const skill of [its({ restricted: true }), { ...other, restricted: true }])
      expect(standingOfSkill(skill, loadedAt, holding()).kind).toBe('restricted');
  });

  it('is gone when a current list lacks its ID, even one that has another of its name', () => {
    expect(standingOfSkill(other, loadedAt + 60 * minute, holding()).kind).toBe('gone');
    expect(standingOfSkill({ ...other, name: 'commit' }, loadedAt, holding()).kind).toBe('gone');
  });

  it('from a build that kept names opens by its name, and is not known when that is not found', () => {
    const { id: _, ...named } = its();
    expect(standingOfSkill(named, loadedAt, holding()).kind).toBe('opens');
    expect(standingOfSkill({ ...named, name: 'plan' }, loadedAt, holding()).kind).toBe('unknown');
  });

  it('is not known before the skills have loaded', () => {
    const { ready } = holding();
    if (ready === undefined) throw new Error('no list');
    const none = { ready: { ...ready, copy: Option.none() }, savedCopy: true };
    expect(standingOfSkill(its(), loadedAt, none).kind).toBe('unknown');
    expect(standingOfSkill(its(), loadedAt, { ready: undefined, savedCopy: false }).kind).toBe(
      'unknown',
    );
  });

  it.each([
    ['has an entry it could not read', { unreadable: 1 }, 0, 'unknown'],
    ['is a saved copy older than the agent', { savedCopy: true }, 2 * minute, 'unknown'],
    ['is a saved copy of the same load', { savedCopy: true }, minute, 'gone'],
    ['is a saved copy newer than the agent', { savedCopy: true }, -2 * minute, 'gone'],
    ['is older and loading again', { refreshing: true }, 2 * minute, 'unknown'],
    ['is behind and a moment older', { behind: true }, 1, 'unknown'],
  ])('missing from a list that %s is told right', (_, over, later, kind) => {
    expect(standingOfSkill(other, loadedAt + later, holding(over)).kind).toBe(kind);
  });
});
