/** @module-tag unit */

import { Option } from 'effect';
import { describe, expect, it } from 'vitest';
import { AgentId } from '../../client/agents';
import { RuntimeId } from '../../client/computers';
import { TaskId } from '../../client/tasks';
import type { Kept } from '../../services/agents';
import type { Computer } from '../../services/computers';
import type { KeptTask } from '../../services/tasks';
import { agentNow, inGroups, standingOf, workOf } from './standing';

const agent = (fields: Partial<Kept> = {}): Kept => ({
  id: AgentId.make('builder'),
  name: 'Builder',
  status: 'idle',
  bound: true,
  ...fields,
});
const task = (id: string, state: string, fields: Partial<KeptTask> = {}): KeptTask => ({
  id: TaskId.make(id),
  agent: AgentId.make('builder'),
  state,
  ...fields,
});
const online = { state: 'online' };
const offline = { state: 'offline' };

describe('the group of an agent', () => {
  it.each([
    ['idle, nothing to do', {}, online, [], 'idle'],
    ['a task running', {}, online, ['running'], 'working'],
    ['a task its computer has taken', {}, online, ['dispatched'], 'working'],
    ['a task waiting for an online runtime', {}, online, ['queued'], 'idle'],
    ['a task waiting for a runtime that is offline', {}, offline, ['queued'], 'runtime-away'],
    ['a deferred task and an offline runtime', {}, offline, ['deferred'], 'runtime-away'],
    ['a task waiting for its directory', {}, offline, ['waiting_local_directory'], 'runtime-away'],
    ['a runtime in an unknown state', {}, { state: 'draining' }, ['queued'], 'runtime-away'],
    ['a runtime nothing tells of', {}, undefined, ['queued'], 'idle'],
    ['an offline runtime and nothing waiting', {}, offline, [], 'idle'],
    ['one running and one waiting, offline', {}, offline, ['running', 'queued'], 'runtime-away'],
    ['a task in an unknown state', {}, offline, ['paused'], 'idle'],
    ['no runtime', { bound: false }, undefined, [], 'no-runtime'],
    ['no runtime and a task waiting', { bound: false }, undefined, ['queued'], 'no-runtime'],
    ['failed', { status: 'error' }, online, [], 'failed'],
    ['failed with a task running', { status: 'error' }, online, ['running'], 'failed'],
    ['blocked', { status: 'blocked' }, online, [], 'blocked'],
    ['said to work, with no task running', { status: 'working' }, online, [], 'idle'],
    ['a guest’s entry', { status: '', bound: false }, undefined, [], 'idle'],
    ['tasks never loaded, working', { status: 'working' }, online, undefined, 'working'],
    ['tasks never loaded, idle', {}, offline, undefined, 'idle'],
    ['tasks never loaded, no runtime', { bound: false }, undefined, undefined, 'no-runtime'],
  ] as const)('%s', (_, fields, runtime, states, expected) => {
    const subject = agent(fields);
    const tasks = states?.map((state, index) => task(`${index}`, state));
    const standing = standingOf(subject, runtime, tasks && workOf(subject, tasks));
    expect(standing.group === 'attention' ? standing.reason.why : standing.group).toBe(expected);
  });

  it.each(['offline', 'unstable'])(
    'needs a person when only the agent list tells its runtime is %s',
    (availability) => {
      const saved = { agents: false, tasks: false, computers: false };
      const known = { computers: [], tasks: [task('1', 'queued')], saved };
      expect(agentNow(agent({ availability }), known).standing).toEqual({
        group: 'attention',
        reason: { why: 'runtime-away', runtime: { state: 'offline' } },
      });
    },
  );

  it('comes in one order, keeps the server’s order inside, and is left out when empty', () => {
    const items = [
      { name: 'a', standing: { group: 'idle' } },
      { name: 'b', standing: { group: 'attention', reason: { why: 'failed' } } },
      { name: 'c', standing: { group: 'idle' } },
    ] as const;
    expect(
      inGroups(items).map(({ group, items }) => [group, items.map(({ name }) => name)]),
    ).toEqual([
      ['attention', ['b']],
      ['idle', ['a', 'c']],
    ]);
  });
});

describe('whether what is said of an agent may be out of date', () => {
  const tool = { id: RuntimeId.make('r'), name: 'Claude', status: 'offline' };
  const none = { kind: Option.none(), version: Option.none(), lastSeen: Option.none() };
  const studio: Computer = {
    ...{ key: 'c', name: 'studio', online: false, lastSeen: Option.none() },
    ...{ owner: Option.none(), multica: Option.none(), tools: [{ ...tool, ...none }] },
  };
  const placed = { runtime: RuntimeId.make('r') };
  it.each([
    ['at work, tasks', {}, 'running', [], 'tasks', true],
    ['at work, agents', {}, 'running', [], 'agents', false],
    ['at work, computers', placed, 'running', [studio], 'computers', false],
    ['stuck, tasks', placed, 'queued', [studio], 'tasks', true],
    ['stuck, agents', placed, 'queued', [studio], 'agents', true],
    ['stuck, computers', placed, 'queued', [studio], 'computers', true],
    [
      'stuck by the agent list, computers',
      { availability: 'offline' },
      'queued',
      [],
      'computers',
      false,
    ],
    ['failed, computers', { ...placed, status: 'error' }, 'running', [studio], 'computers', false],
    ['tasks never loaded, tasks', {}, undefined, [], 'tasks', false],
  ] as const)('%s', (_, fields, state, computers, stale, expected) => {
    const saved = { agents: false, tasks: false, computers: false, [stale]: true };
    const tasks = state && [task('1', state)];
    expect(agentNow(agent(fields), { computers, tasks, saved }).saved).toBe(expected);
  });
});

describe('the work of an agent', () => {
  it('is its own, with the longest running and the longest waiting first and no time last', () => {
    const at = (minute: number) => `2026-12-25T10:0${minute}:00Z`;
    const work = workOf(agent(), [
      task('late', 'running', { started: at(5) }),
      task('timeless', 'running'),
      task('early', 'running', { started: at(1) }),
      task('second', 'queued', { created: at(3) }),
      task('first', 'queued', { created: at(2) }),
      task('other', 'running', { agent: AgentId.make('critic') }),
      task('odd', 'paused'),
    ]);
    const ids = (tasks: ReadonlyArray<KeptTask>) => tasks.map(({ id }) => id);
    expect(ids(work.running)).toEqual(['early', 'late', 'timeless']);
    expect(ids(work.waiting)).toEqual(['first', 'second']);
    expect(ids(work.unknown)).toEqual(['odd']);
  });
});
