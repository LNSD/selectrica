// Runs in an agent's session as the `typegraph` MCP server, from the library entry that typegraph-entry.ts prints. The
// session starts before its checkout exists, and some runtimes start no turn until every server has answered. So this
// answers from the server info and tool list in its arguments, and starts `just typegraph-mcp` on the first call.
//
// It travels as text (`node -e`): it may import only from Node, use only types that can be stripped, and hold no dollar
// sign, because the runtimes replace environment references in an entry's arguments.
// biome-ignore-all lint/style/useTemplate: a template needs a dollar sign.
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

const [serverInfo, tools] = process.argv.slice(-2).map((argument) => JSON.parse(argument));
// `multica repo checkout` creates this folder in the directory the session starts in.
const checkout = resolve('selectrica');
const START_LIMIT_MS = 120_000;
const STOP_LIMIT_MS = 2_000;
const INITIALIZE = 'typegraph-launcher';
type Id = string | number;
type Message = { id?: Id; method?: string; params?: { protocolVersion?: string } };
type Server = { child: ChildProcessWithoutNullStreams; ready: boolean; queue: string[] };
let server: Server | undefined;
let stopping = false;
const pending = new Set<Id>();

const send = (message: object) =>
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
const refuse = (id: Id, text: string) =>
  send({ id, result: { content: [{ type: 'text', text }], isError: true } });

const missing = () => {
  const install =
    'Run `nix develop -c just install` in it, wait for it to finish, then call again.';
  if (!existsSync(checkout))
    return 'typegraph is not ready: there is no checkout at ' + checkout + ' yet. ' + install;
  // pnpm writes this file last.
  if (!existsSync(checkout + '/node_modules/.modules.yaml'))
    return 'typegraph is not ready: dependencies are not installed in ' + checkout + '. ' + install;
  if (!existsSync(checkout + '/node_modules/typegraph-mcp'))
    return (
      'typegraph is unavailable: the revision installed in ' + checkout + ' has no typegraph-mcp.'
    );
};

// The recipe runs under nix, just and pnpm, so signals go to the whole group.
const signal = ({ child }: Server, name: NodeJS.Signals) => {
  try {
    if (child.pid) process.kill(-child.pid, name);
  } catch {
    // Already gone.
  }
};

const start = () => {
  const child = spawn('nix', ['develop', '-c', 'just', 'typegraph-mcp'], {
    cwd: checkout,
    detached: true,
    env: { ...process.env, PATH: process.env.PATH + ':/nix/var/nix/profiles/default/bin' },
  });
  const started: Server = { child, ready: false, queue: [] };
  let log = '';
  let late = false;
  const deadline = setTimeout(() => {
    late = true;
    signal(started, 'SIGKILL');
  }, START_LIMIT_MS);
  const ended = (reason: string) => {
    if (server !== started) return;
    clearTimeout(deadline);
    // The child can end before the processes it started, which stay in its group.
    signal(started, 'SIGKILL');
    server = undefined;
    if (stopping) process.exit(0);
    const why = late ? 'did not start within ' + START_LIMIT_MS / 1000 + ' seconds' : reason;
    for (const id of pending)
      refuse(id, 'typegraph ' + why + '. The next call starts it again.\n' + log.trim());
    pending.clear();
  };
  child.on('error', (error) => ended('could not start: ' + error.message));
  child.on('close', (code, by) => ended('stopped (' + (by ?? 'exit ' + code) + ')'));
  // Writing to a server that just died fails here. `close` answers those calls, and unhandled this would end the launcher.
  child.stdin.on('error', () => {});
  child.stderr.on('data', (chunk) => {
    log = (log + chunk).slice(-2000);
  });
  createInterface({ input: child.stdout }).on('line', (line) => {
    let message: Message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.id === INITIALIZE) {
      clearTimeout(deadline);
      child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
      for (const queued of started.queue) child.stdin.write(queued + '\n');
      started.ready = true;
      return;
    }
    if (message.id !== undefined) pending.delete(message.id);
    process.stdout.write(line + '\n');
  });
  const params = {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: INITIALIZE, version: '1' },
  };
  child.stdin.write(
    JSON.stringify({ jsonrpc: '2.0', id: INITIALIZE, method: 'initialize', params }) + '\n',
  );
  return started;
};

const forward = (to: Server, line: string) => {
  if (to.ready) to.child.stdin.write(line + '\n');
  else to.queue.push(line);
};

const receive = (line: string) => {
  let message: Message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = message;
  if (method === 'notifications/cancelled' && server) forward(server, line);
  if (id === undefined || method === undefined) return;
  if (method === 'initialize')
    send({
      id,
      result: {
        protocolVersion: params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo,
      },
    });
  else if (method === 'ping') send({ id, result: {} });
  else if (method === 'tools/list') send({ id, result: { tools } });
  else if (method === 'tools/call') {
    const problem = server ? undefined : missing();
    if (problem) return refuse(id, problem);
    server ??= start();
    pending.add(id);
    forward(server, line);
  } else send({ id, error: { code: -32601, message: 'Method not found: ' + method } });
};

const stop = () => {
  if (!server) process.exit(0);
  if (stopping) return;
  stopping = true;
  signal(server, 'SIGTERM');
  setTimeout(() => {
    if (server) signal(server, 'SIGKILL');
    process.exit(0);
  }, STOP_LIMIT_MS);
};
// An agent that is killed sends nothing: its end of the pipes closes.
createInterface({ input: process.stdin }).on('line', receive).on('close', stop);
process.stdout.on('error', stop);
for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(name, stop);
