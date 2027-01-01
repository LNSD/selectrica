/** @module-tag unit */
import { Option, Result, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { Agent } from '../../client/agents';
import { Skill, SkillId } from '../../client/skills';
import { tolerantArray } from '../../client/tolerant';
import { toCopy as toAgentsCopy } from '../../services/agents';
import { agentsWith, toCopy } from '../../services/skills';
import { usersNotKnownText } from './messages';
import { usageOf } from './usage';

const read = (...entries: ReadonlyArray<unknown>) =>
  toCopy(Schema.decodeUnknownSync(tolerantArray(Skill))(entries), 5);

const wire = {
  id: 's1',
  workspace_id: 'w',
  name: 'commit',
  description: 'Write a message',
  config: { origin: { type: 'github', source_url: 'https://github.test/private' } },
  visibility: 'private',
  visible_to: ['bob'],
  created_by: 'alice',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-18T10:00:00Z',
};

describe('the copy of the skills', () => {
  it('holds what the screens show and nothing else of an entry', () => {
    expect(read(wire)).toEqual({
      skills: [
        {
          id: 's1',
          name: 'commit',
          description: 'Write a message',
          updated: '2026-12-18T10:00:00Z',
          origin: 'github',
        },
      ],
      unreadable: 0,
      loadedAt: 5,
    });
  });

  it('keeps the server’s order, each skill once, and counts what it could not read', () => {
    const { skills, unreadable } = read(
      { id: 'b', name: 'Zebra' },
      { id: 7 },
      { id: 'a', name: 'apple' },
      { id: 'b', name: 'Zebra again' },
    );
    expect(skills).toEqual([
      { id: 'b', name: 'Zebra' },
      { id: 'a', name: 'apple' },
    ]);
    expect(unreadable).toBe(1);
  });

  it.each([
    ['a null config', { config: null }],
    ['a config that is text', { config: 'github' }],
    ['an origin with no type', { config: { origin: {} } }],
    ['an origin that is text', { config: { origin: 'github' } }],
  ])('keeps a skill with %s, as one not imported', (_, over) => {
    const { skills, unreadable } = read({ ...wire, ...over });
    expect(skills.map(({ id }) => id)).toEqual(['s1']);
    expect(skills[0]).not.toHaveProperty('origin');
    expect(unreadable).toBe(0);
  });
});

const commit = { id: SkillId.make('s1'), name: 'commit' };
const agent = (name: string, skills?: unknown) => ({
  id: name,
  name,
  status: 'idle',
  runtime_bound: true,
  ...(skills === undefined ? {} : { skills }),
});
const agents = (...entries: ReadonlyArray<unknown>) =>
  toAgentsCopy(Schema.decodeUnknownSync(tolerantArray(Agent))(entries), 0, Option.none());
const names = (all: ReadonlyArray<{ readonly name: string }>) => all.map(({ name }) => name);

describe('the agents with a skill', () => {
  it('are in name order, those that have it turned off apart', () => {
    const use = agentsWith(
      commit,
      agents(
        agent('Watchdog', [{ id: 's1', name: 'commit', enabled: true }]),
        agent('builder', [{ id: 's1', name: 'commit' }]),
        agent('Scout', [{ id: 's1', name: 'commit', enabled: false }]),
        agent('Chief', [{ id: 's2', name: 'plan', enabled: true }]),
      ),
    );
    expect(names(use.on)).toEqual(['builder', 'Watchdog']);
    expect(names(use.off)).toEqual(['Scout']);
    expect(use.isWhole).toBe(true);
  });

  it('are found by the ID, so a renamed skill keeps them and another with its old name has none', () => {
    const having = agents(agent('Builder', [{ id: 's1', name: 'old name' }]));
    expect(names(agentsWith(commit, having).on)).toEqual(['Builder']);
    expect(names(agentsWith({ id: SkillId.make('s9'), name: 'old name' }, having).on)).toEqual([]);
  });

  it('are found by the name in a copy with no IDs, which does not tell every use', () => {
    const having = agents(agent('Builder', [{ name: 'commit' }]));
    const use = agentsWith(commit, having);
    expect(names(use.on)).toEqual(['Builder']);
    expect(use.isWhole).toBe(false);
  });
});

describe('who uses a skill, as the phone can tell', () => {
  const minute = 60_000;
  const loaded = 10 * minute;
  const using = agents(agent('Builder', [{ id: 's1', name: 'commit' }]));
  const none = agents(agent('Builder', []));
  const usage = (
    copy: typeof none,
    { at = loaded, savedCopy = false, refreshing = false, behind = false } = {},
  ) =>
    Result.match(
      usageOf(commit, loaded, {
        copy: Option.some({ ...copy, loadedAt: at }),
        failure: Option.none(),
        refreshing,
        behind,
        savedCopy,
      }),
      { onFailure: (why) => why, onSuccess: ({ on }) => names(on) },
    );

  it('is nobody only while the agents are as new as the skills', () => {
    const older = loaded - 2 * minute;
    expect(usage(none)).toEqual([]);
    // Loaded side by side, the two never end at the same moment.
    expect(usage(none, { at: loaded - 1_000, savedCopy: true })).toEqual([]);
    expect(usage(none, { at: older, savedCopy: true })).toBe(usersNotKnownText);
    expect(usage(none, { at: older, refreshing: true })).toBe(usersNotKnownText);
    expect(usage(none, { at: loaded - 1_000, behind: true })).toBe(usersNotKnownText);
    // A change to an agent that comes after both says nothing against what they say.
    expect(usage(none, { at: loaded + 1_000, behind: true })).toEqual([]);
    // Kept current by live events, however long ago it loaded.
    expect(usage(none, { at: older })).toEqual([]);
  });

  it('names those an older copy has', () => {
    expect(usage(using, { at: 0, savedCopy: true })).toEqual(['Builder']);
  });

  it.each([
    ['an agent whose skills the server did not give', agents(agent('Builder'))],
    ['an agent that could not be read', agents(agent('Builder', []), { id: 7 })],
    ['a skill with no ID', agents(agent('Builder', [{ name: 'other' }]))],
  ])('is not known with %s', (_, copy) => {
    expect(usage(copy)).toBe(usersNotKnownText);
  });
});
