/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, test } from 'vitest';
import type { Computer } from '../../services/computers';
import type { AgentNow, Group } from '../agents/standing';
import { groupsOf, nothingOf, type Team, teamLine } from './summary';

const agent = (group: Group, name: string = group) =>
  ({ agent: { id: name, name }, standing: { group } }) as unknown as AgentNow;
const computer = (online: boolean, name = 'studio'): Computer => ({
  key: name,
  name,
  online,
  lastSeen: Option.none(),
  owner: Option.none(),
  multica: Option.none(),
  tools: [],
});

/** A team by how many of each it has. */
const team = (
  { attention = 0, working = 0, idle = 0, offline = 0, online = 0 },
  unreadable = { agents: 0, computers: 0 },
): Team => {
  const times = <A>(count: number, make: () => A) => Array.from({ length: count }, make);
  return {
    agents: {
      all: [
        ...times(idle, () => agent('idle')),
        ...times(working, () => agent('working')),
        ...times(attention, () => agent('attention')),
      ],
      unreadable: unreadable.agents,
    },
    computers: {
      all: [...times(online, () => computer(true)), ...times(offline, () => computer(false))],
      unreadable: unreadable.computers,
    },
  };
};

describe('the line of the Team tile', () => {
  test.each([
    [
      { attention: 1, working: 2, idle: 2, online: 4 },
      ['1 needs attention', '2 working'],
      'attention',
    ],
    [
      { attention: 2, working: 2, offline: 2 },
      ['2 need attention', '2 computers offline'],
      'attention',
    ],
    [{ working: 2, idle: 1, offline: 1 }, ['1 computer offline', '2 working'], 'offline'],
    [{ idle: 5, offline: 1 }, ['1 computer offline', '5 agents'], 'offline'],
    [{ working: 2, idle: 3, online: 4 }, ['2 working', '5 agents'], undefined],
    [{ idle: 5, online: 4 }, ['5 agents', '4 computers online'], undefined],
    [{ idle: 1 }, ['1 agent'], undefined],
    [{ online: 1 }, ['1 computer online'], undefined],
    [{}, ['No agents in this workspace'], undefined],
  ])('for %j says %j', (counts, parts, mark) => {
    expect(teamLine(team(counts))).toEqual({ parts, mark });
  });

  test('counts nothing from a list that has not loaded', () => {
    const { agents, computers } = team({ working: 1, offline: 1 });
    expect(teamLine({ agents })).toEqual({ parts: ['1 working', '1 agent'], mark: undefined });
    expect(teamLine({ computers })).toEqual({ parts: ['1 computer offline'], mark: 'offline' });
    expect(teamLine({ computers: { all: [], unreadable: 0 } })).toBe('unknown');
    expect(teamLine({})).toBe('unknown');
  });

  test('says that agents could not be shown rather than that there are none', () => {
    expect(teamLine(team({}, { agents: 2, computers: 0 }))).toMatchObject({
      parts: ['Agents could not be shown'],
    });
  });
});

test('the groups keep the order of their lists, with none that is idle or online', () => {
  const groups = groupsOf({
    agents: {
      all: [agent('working', 'b'), agent('attention', 'z'), agent('idle'), agent('attention', 'a')],
      unreadable: 0,
    },
    computers: { all: [computer(false, 'y'), computer(true), computer(false, 'c')], unreadable: 0 },
  });
  expect(groups.attention.map(({ agent }) => agent.name)).toEqual(['z', 'a']);
  expect(groups.working.map(({ agent }) => agent.name)).toEqual(['b']);
  expect(groups.offline.map(({ name }) => name)).toEqual(['y', 'c']);
});

describe('what the summary says of nothing', () => {
  const title = 'Nothing needs attention';
  test.each([
    [
      { idle: 5, online: 4 },
      { title, body: 'No agent is working · 4 computers online' },
    ],
    [
      { working: 2, online: 4 },
      { title, body: '4 computers online' },
    ],
    [{ working: 2 }, { title, body: undefined }],
    [{ attention: 1, online: 1 }, undefined],
    [{ idle: 1, offline: 1 }, undefined],
  ])('for %j', (counts, said) => {
    expect(nothingOf(team(counts))).toEqual(said && { unsure: false, ...said });
  });

  test('claims nothing for a list that has not loaded or an entry it could not read', () => {
    const { agents, computers } = team({ idle: 1, online: 1 });
    expect(nothingOf({ computers })).toBeUndefined();
    expect(nothingOf({ agents, computers, awaitsTasks: true })).toBeUndefined();
    expect(nothingOf({ agents })?.title).toBe('No agent needs attention');
    for (const unreadable of [
      { agents: 1, computers: 0 },
      { agents: 0, computers: 1 },
    ])
      expect(nothingOf(team({ online: 1 }, unreadable))).toEqual({
        unsure: true,
        title: 'Some agents or computers could not be shown',
        body: '1 computer online',
      });
    expect(computers).toBeDefined();
  });
});
