/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Option, Schema } from 'effect';
import { AccountId } from '../client/account';
import { Agent } from '../client/agents';
import { Runtime, RuntimeId } from '../client/computers';
import { tolerantArray } from '../client/tolerant';
import { toCopy as toAgentsCopy } from './agents';
import { agentsOn, type KeptRuntime, shortVersion, toComputers, toCopy } from './computers';

/** An entry as the server sends it, for one tool on the computer `d1`. */
const wire = {
  id: 'r1',
  workspace_id: 'w',
  daemon_id: 'd1',
  name: 'Claude (studio.local)',
  custom_name: null,
  runtime_mode: 'local',
  provider: 'claude',
  status: 'online',
  device_info: 'studio.local · 2.1.340',
  metadata: { version: '2.1.340 (Claude Code)', cli_version: '0.17.3', launched_by: 'secret' },
  owner_id: 'alice',
  visibility: 'private',
  shared_with: ['bob'],
  last_seen_at: '2026-12-24T10:00:00Z',
};

const read = (...entries: ReadonlyArray<unknown>) =>
  toCopy(Schema.decodeUnknownSync(tolerantArray(Runtime))(entries), 5);

const kept = (id: string, over: Partial<KeptRuntime> = {}): KeptRuntime => ({
  id: RuntimeId.make(id),
  name: `Tool ${id} (host)`,
  mode: 'local',
  status: 'online',
  daemon: 'd1',
  ...over,
});

/** The one computer that `runtimes` make. */
const only = (...runtimes: ReadonlyArray<KeptRuntime>) => {
  const computers = toComputers(runtimes);
  expect(computers).toHaveLength(1);
  return computers[0] as (typeof computers)[number];
};

const names = (runtimes: ReadonlyArray<KeptRuntime>) =>
  toComputers(runtimes).map(({ name }) => name);

describe('the copy of a runtime', () => {
  it('holds what the screens show and nothing else of the entry', () => {
    expect(read(wire)).toEqual({
      runtimes: [
        {
          id: 'r1',
          name: 'Claude (studio.local)',
          mode: 'local',
          status: 'online',
          daemon: 'd1',
          kind: 'claude',
          lastSeen: '2026-12-24T10:00:00Z',
          owner: 'alice',
          version: '2.1.340 (Claude Code)',
          multica: '0.17.3',
        },
      ],
      unreadable: 0,
      loadedAt: 5,
    });
  });

  it('holds the name a person gave it', () => {
    expect(read({ ...wire, custom_name: 'Studio' }).runtimes[0]?.given).toBe('Studio');
  });

  it('keeps a state it does not know as the server sent it', () => {
    expect(read({ ...wire, status: 'draining' }).runtimes[0]?.status).toBe('draining');
  });

  it.each([
    ['no metadata', undefined, {}],
    ['metadata that is null', null, {}],
    ['metadata that is text', 'v2', {}],
    ['metadata that is a list', ['v2'], {}],
    ['a version that is no text', { version: 2, cli_version: '0.17.3' }, { multica: '0.17.3' }],
    ['a Multica version that is no text', { version: '2.1', cli_version: {} }, { version: '2.1' }],
  ])('leaves out only the version it cannot read with %s', (_, metadata, versions) => {
    const { runtimes, unreadable } = read({ ...wire, metadata });
    const { version: _v, multica: _m, ...rest } = read(wire).runtimes[0] as KeptRuntime;
    expect(unreadable).toBe(0);
    expect(runtimes).toEqual([{ ...rest, ...versions }]);
  });

  it('keeps the first of two entries with one ID, as the agents do', () => {
    const { runtimes } = read(wire, { ...wire, status: 'offline' });
    expect(runtimes.map(({ status }) => status)).toEqual(['online']);
  });

  it('counts an unreadable entry and keeps the others', () => {
    const { runtimes, unreadable } = read({ id: 7 }, wire, 'nothing');
    expect(runtimes.map(({ id }) => id)).toEqual(['r1']);
    expect(unreadable).toBe(2);
  });
});

describe('grouping runtimes into computers', () => {
  it.each<[string, ReadonlyArray<KeptRuntime>, ReadonlyArray<ReadonlyArray<string>>]>([
    ['one mode and daemon are one computer', [kept('a'), kept('b')], [['a', 'b']]],
    [
      'two daemons on hosts of one name are two',
      [kept('a'), kept('b', { daemon: 'd2' })],
      [['a'], ['b']],
    ],
    ['one daemon in two modes is two', [kept('a'), kept('b', { mode: 'cloud' })], [['a'], ['b']]],
    [
      'entries with no daemon stand alone, even under one name',
      [
        kept('a', { daemon: undefined, name: 'Cloud' }),
        kept('b', { daemon: undefined, name: 'Cloud' }),
        kept('c', { daemon: ' ', name: 'Cloud' }),
      ],
      [['a'], ['b'], ['c']],
    ],
    [
      'texts that join alike stay apart',
      [kept('a', { mode: 'x', daemon: 'y","z' }), kept('b', { mode: 'x","y', daemon: 'z' })],
      [['a'], ['b']],
    ],
  ])('%s', (_, runtimes, expected) => {
    const groups = toComputers(runtimes).map(({ tools }) => tools.map(({ id }) => id));
    expect(groups.toSorted()).toEqual(expected);
  });

  it.each<[string, ReadonlyArray<KeptRuntime>, string]>([
    [
      'the name a person gave it, when all its tools carry it',
      [kept('a', { given: 'Studio' }), kept('b', { given: 'Studio' })],
      'Studio',
    ],
    ['its host, when only one tool was named', [kept('a', { given: 'Studio' }), kept('b')], 'host'],
    [
      'its host, when its tools were named apart',
      [kept('a', { given: 'One' }), kept('b', { given: 'Two' })],
      'host',
    ],
    [
      'the host the tool seen last proposed, after the host was renamed',
      [
        kept('a', { name: 'A (old)', lastSeen: '2026-12-01T00:00:00Z' }),
        kept('b', { name: 'B (new)', lastSeen: '2026-12-02T00:00:00Z' }),
      ],
      'new',
    ],
    ['a host that holds brackets', [kept('a', { name: 'Claude (Mac (2))' })], 'Mac (2)'],
    ['its host after a tool that holds brackets', [kept('a', { name: 'Pi (beta) (mac)' })], 'mac'],
    [
      'its first tool, when no host was proposed',
      [kept('b', { name: 'Zed' }), kept('a', { name: 'Amp' })],
      'Amp',
    ],
    ['its tool, when the brackets are empty', [kept('a', { name: 'Amp ()' })], 'Amp ()'],
  ])('names a computer by %s', (_, runtimes, name) => {
    expect(only(...runtimes).name).toBe(name);
  });

  it('is online while any tool is, and seen when its latest tool was', () => {
    const offline = kept('a', { status: 'offline', lastSeen: '2026-12-24T10:00:00Z' });
    const later = { status: 'offline', lastSeen: '2026-12-24T12:00:00+01:00' };
    expect(only(offline, kept('b', later))).toMatchObject({
      online: false,
      lastSeen: Option.some(Date.parse('2026-12-24T11:00:00Z')),
    });
    expect(only(offline, kept('b')).online).toBe(true);
    expect(only(kept('a', { status: 'draining' })).online).toBe(false);
    expect(only(kept('a', { lastSeen: 'yesterday' })).lastSeen).toEqual(Option.none());
  });

  it('gives each tool its own name, state and whole version, in name order', () => {
    const { tools } = only(
      kept('b', { name: 'Codex (host)', status: 'offline', kind: 'codex' }),
      kept('a', { name: 'claude (host)', version: '2.1.340 (Claude Code)' }),
      kept('c', { name: 'Zed (host)', given: 'Mine' }),
    );
    expect(tools).toEqual([
      {
        id: 'a',
        name: 'claude',
        kind: Option.none(),
        status: 'online',
        version: Option.some('2.1.340 (Claude Code)'),
        lastSeen: Option.none(),
      },
      {
        id: 'b',
        name: 'Codex',
        kind: Option.some('codex'),
        status: 'offline',
        version: Option.none(),
        lastSeen: Option.none(),
      },
      {
        id: 'c',
        name: 'Mine',
        kind: Option.none(),
        status: 'online',
        version: Option.none(),
        lastSeen: Option.none(),
      },
    ]);
  });

  it('has the Multica version of the tool seen last, and an owner only when its tools agree', () => {
    const [alice, bob] = [AccountId.make('alice'), AccountId.make('bob')];
    const old = kept('a', { owner: alice, multica: '0.16.0', lastSeen: '2026-12-01T00:00:00Z' });
    const now = { multica: '0.17.3', lastSeen: '2026-12-02T00:00:00Z' };
    expect(only(old, kept('b', { ...now, owner: alice }))).toMatchObject({
      multica: Option.some('0.17.3'),
      owner: Option.some('alice'),
    });
    expect(only(old, kept('b', { ...now, owner: bob })).owner).toEqual(Option.none());
    expect(only(old, kept('b', now)).owner).toEqual(Option.none());
  });

  it('keeps computers in name order whichever goes offline', () => {
    const at = (name: string, status: string) =>
      kept(name, { daemon: name, name: `Tool (${name})`, status });
    const all = ['delta', 'Bravo', 'alpha', 'Charlie'];
    const inOrder = ['alpha', 'Bravo', 'Charlie', 'delta'];
    expect(names(all.map((name) => at(name, 'online')))).toEqual(inOrder);
    for (const down of all)
      expect(names(all.map((name) => at(name, name === down ? 'offline' : 'online')))).toEqual(
        inOrder,
      );
  });

  it.prop(
    'puts every runtime on exactly one computer, whatever order the server lists them in',
    {
      drawn: Schema.Array(
        Schema.Struct({
          mode: Schema.Literals(['local', 'cloud']),
          daemon: Schema.Literals(['', 'd1', 'd2']),
          status: Schema.Literals(['online', 'offline', 'other']),
        }),
      ),
    },
    ({ drawn }) => {
      const runtimes = drawn.map((over, n) => kept(`r${n}`, over));
      const computers = toComputers(runtimes);
      const ids = computers.flatMap(({ tools }) => tools.map(({ id }) => id));
      expect(ids.toSorted()).toEqual(runtimes.map(({ id }) => id).toSorted());
      expect(toComputers(runtimes.toReversed())).toEqual(computers);
    },
    { tags: 'property' },
  );
});

describe('the short form of a version', () => {
  it.each([
    ['2.1.340 (Claude Code)', '2.1.340'],
    ['codex-cli 0.180.0', '0.180.0'],
    ['1.6.4', '1.6.4'],
    ['amp 12.4.0', '12.4.0'],
    ['v3', '3'],
    ['nightly', 'nightly'],
    ['', ''],
  ])('of %j is %j', (version, short) => {
    expect(shortVersion(version)).toBe(short);
  });
});

describe('the agents on a computer', () => {
  const agent = (id: string, over: object = {}) => ({
    id,
    name: id,
    status: 'idle',
    runtime_bound: true,
    created_at: '2026-12-03T10:00:00Z',
    ...over,
  });

  it('are those whose runtime is one of its tools, in name order', () => {
    const { agents } = toAgentsCopy(
      Schema.decodeUnknownSync(tolerantArray(Agent))([
        agent('on-b', { runtime_id: 'b' }),
        agent('elsewhere', { runtime_id: 'z' }),
        agent('on-a', { runtime_id: 'a' }),
        // A guest's entry, or an agent with no runtime; one whose runtime is no text; and a copy of an earlier build.
        agent('blank', { runtime_id: '' }),
        agent('odd', { runtime_id: 7 }),
        agent('earlier'),
      ]),
      0,
      Option.none(),
    );
    expect(agents).toHaveLength(6);
    expect(agentsOn(only(kept('a'), kept('b')), agents).map(({ id }) => id)).toEqual([
      'on-a',
      'on-b',
    ]);
  });
});
