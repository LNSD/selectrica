/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Option } from 'effect';
import { AccountId } from '../../client/account';
import { AgentId } from '../../client/agents';
import { RuntimeId } from '../../client/computers';
import type { Kept } from '../../services/agents';
import { type KeptRuntime, toComputers } from '../../services/computers';
import { cardOf } from './card';

const me = AccountId.make('me');
const now = new Date(2026, 11, 21, 9, 41).getTime();

const tool = (id: string, over: Partial<KeptRuntime> = {}): KeptRuntime => ({
  id: RuntimeId.make(id),
  name: `${id} (build-box)`,
  mode: 'local',
  status: 'online',
  daemon: 'd1',
  ...over,
});
const agent = (id: string, runtime: string | undefined, over: Partial<Kept> = {}): Kept => ({
  id: AgentId.make(id),
  name: id,
  status: 'idle',
  bound: true,
  ...(runtime === undefined ? {} : { runtime: RuntimeId.make(runtime) }),
  ...over,
});

/** The card of the one computer that `runtimes` make. */
const card = (runtimes: ReadonlyArray<KeptRuntime>, agents?: ReadonlyArray<Kept>) => {
  const [computer, ...others] = toComputers(runtimes);
  if (computer === undefined || others.length > 0) throw new Error('one computer expected');
  return cardOf(computer, {
    agents: {
      copy: Option.map(Option.fromUndefinedOr(agents), (list) => ({ agents: list })),
      failure: Option.none(),
    },
    account: me,
    now,
  });
};

describe('the agents line of a card', () => {
  const [up, down] = [[tool('a'), tool('b')], [tool('a', { status: 'offline' })]];
  it.each<[string, ReadonlyArray<KeptRuntime>, ReadonlyArray<Kept> | undefined, string]>([
    [
      'counts those on any of its tools, and none of another computer’s',
      up,
      [
        agent('1', 'a', { status: 'working' }),
        agent('2', 'b', { status: 'working' }),
        agent('3', 'b'),
        agent('4', 'elsewhere', { status: 'working' }),
      ],
      '2 working · 3 agents',
    ],
    ['says that none works', up, [agent('1', 'a')], '0 working · 1 agent'],
    [
      'counts as working only what the Agents screen calls so',
      up,
      [agent('1', 'a', { status: 'working', availability: 'offline' })],
      '0 working · 1 agent',
    ],
    [
      'says how many cannot start',
      down,
      [agent('1', 'a'), agent('2', 'a')],
      '2 agents cannot start',
    ],
    ['says that one cannot start', down, [agent('1', 'a')], '1 agent cannot start'],
    ['says that it has none, online', up, [agent('1', 'elsewhere')], 'No agents'],
    ['says that it has none, offline', down, [], 'No agents'],
    ['claims nothing before the agents load', up, undefined, 'Agents not loaded yet'],
    [
      'claims nothing from a list that does not say where they run',
      up,
      [agent('1', undefined)],
      'Agents not loaded yet',
    ],
    [
      'is not held back by an agent that has no runtime',
      up,
      [agent('1', undefined, { bound: false })],
      'No agents',
    ],
  ])('%s', (_, runtimes, agents, line) => {
    expect(card(runtimes, agents).agents).toBe(line);
  });
});

describe('a card', () => {
  it.each<[string, Partial<KeptRuntime>, string | undefined]>([
    ['the signed-in person', { owner: me }, 'You'],
    ['someone else', { owner: AccountId.make('ada') }, undefined],
    ['nobody the server named', {}, undefined],
  ])('names the owner of a computer of %s', (_, over, owner) => {
    expect(card([tool('a', over)], []).owner).toBe(owner);
  });

  it('says when a computer was last seen only while it is offline', () => {
    const lastSeen = new Date(2026, 11, 20, 18, 2).toISOString();
    expect(card([tool('a', { lastSeen })], []).seen).toBeUndefined();
    expect(card([tool('a', { lastSeen, status: 'offline' })], []).seen).toMatch(
      /^last seen yesterday, \d\d:02/,
    );
    expect(card([tool('a', { status: 'offline' })], []).seen).toBeUndefined();
  });

  it('shortens each version, and invents none', () => {
    const { tools } = card(
      [
        tool('Claude', { version: '2.1.340 (Claude Code)' }),
        tool('Codex', { version: 'codex-cli 0.180.0' }),
        tool('Pi', { version: 'nightly' }),
        tool('Zed'),
      ],
      [],
    );
    expect(tools.map(({ name, version }) => [name, version])).toEqual([
      ['Claude', '2.1.340'],
      ['Codex', '0.180.0'],
      ['Pi', 'nightly'],
      ['Zed', undefined],
    ]);
  });
});
