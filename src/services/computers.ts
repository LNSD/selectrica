import { Context, Effect, Layer, Option, Schema, Stream } from 'effect';
import { AccountId } from '../client/account';
import { type Runtime, RuntimeId, readRuntimes } from '../client/computers';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { Kept as KeptAgent } from './agents';
import { type ListView, makeWorkspaceList, type WorkspaceList } from './workspace-list';

/**
 * A runtime as the phone keeps it (adr-014 decision 15): what the server sent, so a computer is worked out when it is
 * read. A value is absent when the server gave none.
 */
const KeptRuntime = Schema.Struct({
  id: RuntimeId,
  name: Schema.String,
  mode: Schema.String,
  /** The state as sent, unknown values included. */
  status: Schema.String,
  daemon: Schema.optionalKey(Schema.String),
  /** The name a person gave it. */
  given: Schema.optionalKey(Schema.String),
  /** The server's word for the kind of tool. */
  kind: Schema.optionalKey(Schema.String),
  lastSeen: Schema.optionalKey(Schema.String),
  owner: Schema.optionalKey(AccountId),
  version: Schema.optionalKey(Schema.String),
  multica: Schema.optionalKey(Schema.String),
});
export type KeptRuntime = typeof KeptRuntime.Type;

/** The last successful runtime list of one workspace and when it loaded, as the agents' `Copy` is. */
const StoredCopy = Schema.Struct({
  runtimes: Schema.Array(KeptRuntime),
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
type StoredCopy = typeof StoredCopy.Type;

/** One tool on a computer, such as a coding agent's command line: the runtime an agent runs on. */
export interface Tool {
  readonly id: RuntimeId;
  readonly name: string;
  /** The server's word for the kind of tool, when it gave one. */
  readonly kind: Option.Option<string>;
  /** The state as sent: `online`, `offline`, or one the app does not know. */
  readonly status: string;
  /** Its version as it reports it; `shortVersion` shortens it. */
  readonly version: Option.Option<string>;
  /** When it was last seen, in milliseconds. */
  readonly lastSeen: Option.Option<number>;
}

/** A computer that runs a workspace's agents. */
export interface Computer {
  /** Tells it from the workspace's other computers, and stays the same when its name or its tools change. */
  readonly key: string;
  readonly name: string;
  /** Online when any of its tools is. */
  readonly online: boolean;
  /** When any of its tools was last seen, in milliseconds. */
  readonly lastSeen: Option.Option<number>;
  /** Whose it is; none when the server did not say, or named more than one account. */
  readonly owner: Option.Option<AccountId>;
  /** The Multica version it runs. */
  readonly multica: Option.Option<string>;
  /** In name order. */
  readonly tools: ReadonlyArray<Tool>;
}

/** The computers of one workspace and when they loaded. `unreadable` counts the entries the app could not read. */
export interface Computers {
  readonly computers: ReadonlyArray<Computer>;
  readonly unreadable: number;
  readonly loadedAt: number;
}

const filled = (text: string | null | undefined) =>
  Option.filter(Option.fromNullishOr(text), (value) => value.trim() !== '');

/** Splits the name a computer proposes, "Tool (host)", at its last bracket pair, so either part may hold brackets. */
const splitName = (
  name: string,
): { readonly tool: string; readonly host: Option.Option<string> } => {
  const whole = { tool: name, host: Option.none() };
  const text = name.trimEnd();
  if (!text.endsWith(')')) return whole;
  let depth = 0;
  for (let at = text.length - 1; at > 0; at--) {
    if (text[at] === ')') depth += 1;
    if (text[at] === '(') depth -= 1;
    if (depth > 0) continue;
    const tool = text.slice(0, at).trim();
    const host = filled(text.slice(at + 1, -1).trim());
    return tool === '' || Option.isNone(host) ? whole : { tool, host };
  }
  return whole;
};

/** By name as a person reads it, then by ID, so two of one name keep their places. */
const byName =
  <A>(name: (item: A) => string, id: (item: A) => string) =>
  (a: A, b: A) =>
    name(a).localeCompare(name(b)) || (id(a) < id(b) ? -1 : 1);

const seenAt = ({ lastSeen }: KeptRuntime) => {
  const at = lastSeen === undefined ? Number.NaN : Date.parse(lastSeen);
  return Number.isNaN(at) ? Option.none() : Option.some(at);
};

/** The one value all of `values` have, none when they differ or one is missing. */
const shared = <A>(values: ReadonlyArray<Option.Option<A>>): Option.Option<A> => {
  const [first = Option.none()] = values;
  const isShared = values.every(
    (value) => Option.isSome(value) && Option.isSome(first) && value.value === first.value,
  );
  return isShared ? first : Option.none();
};

const toComputer = (key: string, runtimes: ReadonlyArray<KeptRuntime>): Computer => {
  const given = shared(runtimes.map((runtime) => filled(runtime.given)));
  const tools = runtimes
    .map(
      (runtime): Tool => ({
        id: runtime.id,
        // A name the whole computer carries is the computer's, and says nothing of one tool.
        name: Option.getOrElse(
          Option.isSome(given) ? Option.none<string>() : filled(runtime.given),
          () => splitName(runtime.name).tool,
        ),
        kind: filled(runtime.kind),
        status: runtime.status,
        version: filled(runtime.version),
        lastSeen: seenAt(runtime),
      }),
    )
    .sort(
      byName(
        ({ name }) => name,
        ({ id }) => id,
      ),
    );
  // A tool no longer installed keeps what it last said, so the one seen last speaks for the computer.
  const latest = [...runtimes].sort(
    (a, b) =>
      Option.getOrElse(seenAt(b), () => 0) - Option.getOrElse(seenAt(a), () => 0) ||
      (a.id < b.id ? -1 : 1),
  );
  const first = <A>(read: (runtime: KeptRuntime) => Option.Option<A>) =>
    Option.firstSomeOf(latest.map(read));
  return {
    key,
    name: given.pipe(
      Option.orElse(() => first(({ name }) => splitName(name).host)),
      Option.getOrElse(() => tools[0]?.name ?? ''),
    ),
    online: runtimes.some(({ status }) => status === 'online'),
    lastSeen: first(seenAt),
    owner: shared(runtimes.map(({ owner }) => Option.fromUndefinedOr(owner))),
    multica: first(({ multica }) => filled(multica)),
    tools,
  };
};

/**
 * Groups runtimes into computers (adr-004 decision 32): those that share a mode and a daemon are one, and one with no
 * daemon is a computer of its own. In name order, whatever their state, so none moves when it goes offline.
 */
export const toComputers = (runtimes: ReadonlyArray<KeptRuntime>): ReadonlyArray<Computer> => {
  const groups = new Map<string, Array<KeptRuntime>>();
  for (const runtime of runtimes) {
    const { mode, daemon, id } = runtime;
    // As JSON, so no two pairs of texts can join into one key.
    const key = JSON.stringify(Option.isSome(filled(daemon)) ? [mode, daemon] : [id]);
    groups.set(key, [...(groups.get(key) ?? []), runtime]);
  }
  return [...groups]
    .map(([key, group]) => toComputer(key, group))
    .sort(
      byName(
        ({ name }) => name,
        ({ key }) => key,
      ),
    );
};

/** A version in short: the first run of numbers and dots in a tool's text, or the whole text when it has none. */
export const shortVersion = (version: string) => version.match(/\d+(?:\.\d+)*/)?.[0] ?? version;

/** The tool `runtime` names and its computer, none when it is not among those this person may see. */
export const toolOf = (
  computers: ReadonlyArray<Computer>,
  runtime: RuntimeId | undefined,
): Option.Option<{ readonly tool: Tool; readonly computer: Computer }> => {
  for (const computer of computers) {
    const tool = computer.tools.find(({ id }) => id === runtime);
    if (tool !== undefined) return Option.some({ tool, computer });
  }
  return Option.none();
};

/** Those of `agents` that run on one of the computer's tools, in name order. */
export const agentsOn = ({ tools }: Computer, agents: ReadonlyArray<KeptAgent>) => {
  const ids = new Set(tools.map(({ id }) => id));
  return agents
    .filter(({ runtime }) => runtime !== undefined && ids.has(runtime))
    .sort(
      byName(
        ({ name }) => name,
        ({ id }) => id,
      ),
    );
};

const keep = (runtime: Runtime): KeptRuntime => {
  const { status, daemon_id, custom_name, provider, last_seen_at, owner_id, metadata } = runtime;
  return {
    id: runtime.id,
    name: runtime.name,
    mode: runtime.runtime_mode,
    status: typeof status === 'string' ? status : status.value,
    ...(daemon_id ? { daemon: daemon_id } : {}),
    ...(custom_name ? { given: custom_name } : {}),
    ...(provider ? { kind: provider } : {}),
    ...(last_seen_at ? { lastSeen: last_seen_at } : {}),
    ...(owner_id ? { owner: owner_id } : {}),
    ...(metadata?.version ? { version: metadata.version } : {}),
    ...(metadata?.cli_version ? { multica: metadata.cli_version } : {}),
  };
};

/** The runtimes of a successful list, each once, and how many entries could not be read. */
export const toCopy = (
  entries: ReadonlyArray<Runtime | UnreadableItem>,
  loadedAt: number,
): StoredCopy => {
  const seen = new Set<RuntimeId>();
  const runtimes: Array<KeptRuntime> = [];
  for (const entry of entries) {
    if (isUnreadable(entry) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    runtimes.push(keep(entry));
  }
  return { runtimes, unreadable: entries.filter(isUnreadable).length, loadedAt };
};

/** What the screen shows of the chosen workspace's computers. */
export type ComputersView = ListView<Computers>;

export class ComputerList extends Context.Service<
  ComputerList,
  Pick<WorkspaceList<Computers>, 'view' | 'refresh'>
>()('computers/ComputerList') {}

/**
 * The kinds of live event after which a computer or one of its tools may differ.
 *
 * @server since Multica v0.1.8
 */
const reloadKinds = ['daemon'];

/**
 * The computers of the chosen workspace (prd-007, "See which computers are up"), kept and kept current as every such
 * list is.
 */
export const layer = Layer.effect(
  ComputerList,
  Effect.map(
    makeWorkspaceList({
      name: 'runtime',
      record: { key: 'runtimes', schema: StoredCopy },
      read: readRuntimes,
      toCopy,
      reloadKinds,
      retriesFirstLoad: true,
    }),
    ({ view, refresh }) =>
      ComputerList.of({
        refresh,
        view: Stream.map(view, (shown) =>
          shown.status === 'none'
            ? shown
            : {
                ...shown,
                copy: Option.map(shown.copy, ({ runtimes, ...rest }) => ({
                  ...rest,
                  computers: toComputers(runtimes),
                })),
              },
        ),
      }),
  ),
);
