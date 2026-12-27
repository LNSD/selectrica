/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { AgentId } from '../../client/agents';
import { TaskId } from '../../client/tasks';
import type { KeptTask } from '../../services/tasks';
import {
  noticeText,
  reasonLine,
  runtimeText,
  sinceText,
  taskText,
  workingLine,
} from './work-messages';

const now = new Date(2026, 11, 25, 9, 41).getTime();
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const issue = { id: 'i', identifier: 'APP-7', title: 'Draw the bar' };
const task = (fields: Partial<KeptTask> = {}): KeptTask => ({
  id: TaskId.make('task-1'),
  agent: AgentId.make('builder'),
  state: 'running',
  ...fields,
});
const work = (running: ReadonlyArray<KeptTask>, waiting: ReadonlyArray<KeptTask> = []) => ({
  running,
  waiting,
  unknown: [],
});

describe('the time since', () => {
  it.each([
    [-5, 'now'],
    [0.9, 'now'],
    [1, '1 min'],
    [59, '59 min'],
    [60, '1 h'],
    [23 * 60 + 59, '23 h'],
    [24 * 60, '1 d'],
  ])('%d minutes reads %s', (minutes, text) => {
    expect(sinceText(now - minutes * 60_000, now)).toBe(text);
  });
});

describe('the line of an agent at work', () => {
  it('names the longest running task, how many more, and since when', () => {
    const tasks = work([task({ issue, started: ago(12) }), task(), task()]);
    expect(workingLine(tasks, now, false)).toEqual({
      text: 'APP-7 · Draw the bar',
      aside: '+2 · 12 min',
    });
    expect(workingLine(tasks, now, true)?.aside).toBe('+2 · last known');
  });

  it.each([
    [{ kind: 'chat' }, 'Chat'],
    [{ kind: 'autopilot' }, 'Scheduled work'],
    [{ kind: 'comment', restricted: true }, 'Work in a private project'],
    [{ kind: 'something-new' }, 'Other work'],
    [{}, 'Other work'],
  ] as const)('names a task with no issue by its kind: %j', (fields, text) => {
    expect(workingLine(work([task(fields)]), now, false)).toEqual({ text, aside: undefined });
  });
});

describe('why an agent needs a person', () => {
  const away = {
    why: 'runtime-away',
    runtime: {
      state: 'offline',
      seen: {
        computer: 'studio',
        tool: 'Claude',
        kind: 'claude',
        at: new Date(2026, 11, 25, 9, 2).getTime(),
      },
    },
  } as const;
  const two = work([], [task({ created: ago(38) }), task({ created: ago(21) })]);

  it('is in its row with the age of the oldest waiting task', () => {
    expect(reasonLine(away, two, now, false)).toEqual({
      text: 'Runtime offline · 2 tasks waiting',
      aside: '38 min',
    });
    expect(reasonLine(away, two, now, true).aside).toBe('last known');
    expect(reasonLine({ why: 'no-runtime' }, undefined, now, false)).toEqual({
      text: 'No runtime',
      aside: undefined,
    });
  });

  it('is in its notice with since when, how many wait and what ends it', () => {
    const { title, body } = noticeText(away, two, now, false);
    expect(title).toMatch(/^Runtime offline since 0?9:02/);
    expect(body).toBe('2 tasks are waiting. They start when studio is back online.');
    expect(noticeText(away, two, now, true)).toEqual({
      title: 'Runtime offline when last updated',
      body: '2 tasks were waiting. They start when studio is back online.',
    });
  });

  it('is in its notice for one task on a runtime this person may not see', () => {
    const hidden = { why: 'runtime-away', runtime: { state: 'offline' } } as const;
    expect(noticeText(hidden, work([], [task()]), now, false)).toEqual({
      title: 'Runtime offline',
      body: '1 task is waiting. It starts when its computer is back online.',
    });
  });

  it.each([
    ['no-runtime', 'No runtime'],
    ['failed', 'Stopped by an error'],
    ['blocked', 'Blocked'],
  ] as const)('says what ends %s', (why, title) => {
    const notice = noticeText({ why }, undefined, now, false);
    expect(notice.title).toBe(title);
    expect(notice.body).not.toBe('');
  });
});

describe('a task in Now', () => {
  it.each([
    ['running', { started: ago(12) }, false, 'APP-7 · Running', 'Started 12 min ago'],
    ['waiting', { created: ago(38) }, false, 'APP-7 · Waiting', 'Waiting 38 min'],
    ['running', { started: ago(12) }, true, 'APP-7', 'Running when last updated'],
    ['running', { state: 'dispatched', created: ago(3) }, false, 'APP-7 · Starting', 'Starting'],
    ['unknown', { created: ago(3) }, false, 'APP-7 · Unknown state', 'Created 3 min ago'],
  ] as const)('%s, %j, saved %s', (kind, fields, saved, short, detail) => {
    const shown = taskText(task({ issue, ...fields }), kind, now, saved);
    expect(shown).toEqual({ id: 'task-1', short, title: 'Draw the bar', detail });
  });

  it('with no issue is never named by an ID', () => {
    const shown = taskText(task({ kind: 'chat' }), 'running', now, false);
    expect(shown).toMatchObject({ short: 'Running', title: 'Chat' });
  });
});

describe('the runtime in About', () => {
  it('names the tool before its computer, and once when the computer goes by the same name', () => {
    expect(runtimeText('Codex', 'studio', 'online', false)).toBe('Codex · studio · Online');
    expect(runtimeText('Codex', 'Codex', 'offline', false)).toBe('Codex · Offline');
  });
});
