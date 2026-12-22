#!/usr/bin/env node
// Prints the shared daemon's state and the latest events. It only reads: it never starts a daemon.
import { Effect } from 'effect';
import { explain, queryState } from './runner-client.ts';
import { DAEMON_STARTED, DAEMON_STOPPED } from './runner-log.ts';
import type { DaemonState } from './runner-protocol.ts';
import { SETTINGS_FILE } from './runner-settings.ts';
import { MAX_LOG_BYTES, paths, ROTATED_LOGS, readEventLines } from './runner-state.ts';

const count = Number(process.argv[2] ?? 20);
if (!Number.isSafeInteger(count) || count < 1) {
  console.error('android-diagnostics: EVENTS must be a positive number');
  process.exit(2);
}

type Event = Record<string, unknown>;

// A line cut short by a full disk or a crash must not hide the others.
const events = readEventLines().flatMap((line): Event[] => {
  try {
    const event: unknown = JSON.parse(line);
    return typeof event === 'object' && event !== null ? [{ ...event }] : [];
  } catch {
    return [];
  }
});

const pairs = (fields: Event) =>
  Object.entries(fields)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ');

// The log holds the full record. A line here leaves out what is the same on every line or only links spans.
const HIDDEN = ['level', 'host', 'start', 'pid', 'protocol', 'trace', 'span', 'parent', 'metrics'];

function describe({ at, type, source, name, message, ...rest }: Event) {
  const fields = Object.fromEntries(
    Object.entries(rest)
      .filter(([key]) => !HIDDEN.includes(key))
      .map(([key, value]) => [key, key === 'revision' ? String(value).slice(0, 12) : value]),
  );
  return `${String(at)} ${String(source)} ${type === 'span' ? `[${String(name)}]` : String(message)} ${pairs(fields)}`;
}

function printState(state: DaemonState) {
  console.log(`daemon: running, pid ${state.daemonPid}, protocol ${state.protocol}`);
  console.log(`  id ${state.daemonId}, started ${state.startedAt}`);
  console.log(`  started from ${state.worktree} at ${state.revision}`);
  console.log(
    `emulator limit: ${state.emulatorLimit}, boots ${state.staggerBoots ? 'one at a time' : 'together'} (set in ${SETTINGS_FILE})`,
  );
  console.log(`queue depth: ${state.queue.length}`);
  for (const [index, { revision, ...caller }] of state.queue.entries()) {
    console.log(`  ${index + 1}. ${pairs({ ...caller, revision: revision.slice(0, 12) })}`);
  }
  console.log(`leases: ${state.leases.length}`);
  for (const { stage, unconfirmed, host: _host, revision, runEvidence, ...lease } of state.leases) {
    const warning = unconfirmed ? ' RELEASE NOT CONFIRMED, still counted' : '';
    console.log(`  ${stage}${warning} ${pairs({ ...lease, revision: revision.slice(0, 12) })}`);
    for (const path of runEvidence) console.log(`    run evidence: ${path}`);
  }
  console.log(`runs on a target: ${state.runs.length}`);
  for (const { stage, command, host: _host, revision, ...run } of state.runs) {
    console.log(
      `  ${stage} android-${command} ${pairs({ ...run, revision: revision.slice(0, 12) })}`,
    );
  }
  console.log(`unmanaged, counted against the limit: ${state.unmanaged.length}`);
  for (const { managed: _managed, ...holder } of state.unmanaged) {
    console.log(`  ${pairs(holder)}`);
  }
  console.log(`active requests: ${state.active.length}`);
  for (const { command, ...request } of state.active) {
    console.log(`  android-${command} ${pairs(request)}`);
  }
  console.log('metrics:');
  for (const { name, labels, values } of state.metrics) {
    console.log(`  ${name}{${pairs(labels)}} ${pairs(values)}`);
  }
}

function printStopped() {
  console.log('daemon: not running; the next Android command starts one');
  const last = events.findLast(
    ({ message }) => message === DAEMON_STARTED || message === DAEMON_STOPPED,
  );
  if (!last) console.log('last shutdown: none recorded');
  else if (last.message === DAEMON_STARTED) {
    console.log(`last shutdown: not recorded; pid ${String(last.pid)} was killed or crashed`);
  } else console.log(`last shutdown: ${String(last.at)}, reason: ${String(last.reason)}`);
}

await Effect.runPromise(
  queryState.pipe(
    Effect.map(printState),
    Effect.catchTag(['NotListening', 'ConnectionClosed'], () => Effect.sync(printStopped)),
    Effect.catch((failure) => Effect.sync(() => console.log(`daemon: ${explain(failure)}`))),
  ),
);
console.log(`events: ${paths.events} (${MAX_LOG_BYTES} bytes, then rotated, ${ROTATED_LOGS} kept)`);
for (const event of events.slice(-count)) console.log(`  ${describe(event)}`);
process.exit(0);
