#!/usr/bin/env node
// Prints what the runner and its devices logged. It only reads: it never starts a daemon or touches a device.
import { parseArgs } from 'node:util';
import { Effect, Option, Result, Schema } from 'effect';
import { describe, pairs } from './event-text.ts';
import { explain } from './runner-client.ts';
import { readLogs } from './runner-logs.ts';
import {
  type Capacity,
  type EndReason,
  type Entry,
  MAX_READ_LINES,
  ReadQuery,
} from './runner-protocol.ts';

const USAGE = `android-logs: usage: just android-logs <log> [options]
  events    what the runner did; all of it, or for --request, --run, --lease or --worktree <path>,
            and from --since to --until <ISO time, or an age such as 10m>
  emulator  the emulator's log, for --request, --run or --lease <id>
  device    the app's lines in the device's log, for --request, --run or --lease <id>
  metrics   the runner's current figures
  --lines <n>     the latest n lines (500, at most ${MAX_READ_LINES})
  --follow        keep printing what is added
  --seconds <n>   stop after n seconds (30, or 1800 with --follow)
  --plain         text for people instead of JSON lines`;

const EXIT_CODES = {
  complete: 0,
  ended: 0,
  'time-limit': 0,
  'not-found': 3,
  'not-kept': 3,
  'no-device': 3,
  'app-not-installed': 3,
  'daemon-exited': 4,
  dropped: 5,
  'too-many-readers': 5,
  'device-lost': 5,
  'adb-unavailable': 5,
} satisfies Record<EndReason, number>;
const UNUSABLE_DAEMON = 6;

function usage(problem: string): never {
  console.error(`android-logs: ${problem}\n${USAGE}`);
  process.exit(2);
}

const UNITS = { s: 1000, m: 60_000, h: 3_600_000 };

function timeOf(name: string, value: string | undefined) {
  if (value === undefined) return {};
  const age = /^(\d{1,6})([smh])$/.exec(value);
  const unit = age?.[2];
  const at =
    age && (unit === 's' || unit === 'm' || unit === 'h')
      ? Date.now() - Number(age[1]) * UNITS[unit]
      : Date.parse(value);
  if (Number.isNaN(at)) usage(`--${name} is not a time: ${value}`);
  return { [name]: new Date(at).toISOString() };
}

const SUBJECTS = ['request', 'run', 'lease'] as const;

function readArguments() {
  const text = { type: 'string' } as const;
  const flag = { type: 'boolean', default: false } as const;
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      request: text,
      run: text,
      lease: text,
      worktree: text,
      since: text,
      until: text,
      lines: text,
      seconds: text,
      follow: flag,
      plain: flag,
    },
  });
  const { worktree, since, until, lines, seconds, follow, plain } = values;
  const named = SUBJECTS.flatMap((by) =>
    values[by] === undefined ? [] : [{ by, id: values[by] }],
  );
  if (positionals.length !== 1) usage('name one log');
  if (named.length > 1) usage('give one of --request, --run and --lease');
  const query = {
    log: positionals[0],
    ...(named.length === 1 ? { subject: named[0] } : {}),
    ...(worktree === undefined ? {} : { worktree }),
    ...timeOf('since', since),
    ...timeOf('until', until),
    seconds: Number(seconds ?? (follow ? 1800 : 30)),
    ...(positionals[0] === 'metrics' && !follow && lines === undefined
      ? {}
      : { lines: Number(lines ?? 500), follow }),
  };
  return { query, plain };
}

function parse() {
  try {
    return readArguments();
  } catch (error) {
    return usage(error instanceof Error ? error.message : String(error));
  }
}

const { query: asked, plain } = parse();
// An option that the log does not take is a mistake, never ignored.
const decoded = Schema.decodeUnknownResult(ReadQuery)(asked, {
  errors: 'all',
  onExcessProperty: 'error',
});
if (Result.isFailure(decoded)) usage(decoded.failure.message);
const query = decoded.success;

function capacityLines(capacity: Capacity | undefined) {
  if (!capacity) return [];
  const { leases, ...figures } = capacity;
  return [pairs(figures), ...leases.map((lease) => `lease ${pairs(lease)}`)];
}

function textOf(entry: Entry) {
  switch (entry.log) {
    case 'events':
      return describe(entry.event);
    case 'metrics':
      return [
        `at ${entry.at}`,
        ...capacityLines(entry.capacity),
        ...entry.metrics.map(
          ({ name, labels, values }) => `${name}{${pairs(labels)}} ${pairs(values)}`,
        ),
      ].join('\n');
    default:
      return entry.line;
  }
}

// `head` and a pager that quits close the output. That ends the command, and is no failure.
process.stdout.on('error', () => process.exit(0));
const print = (line: string) =>
  Effect.callback<void>((resume) => {
    process.stdout.write(`${line}\n`, () => resume(Effect.void));
  });

const result = await Effect.runPromise(
  readLogs(query, (entry) => print(plain ? textOf(entry) : JSON.stringify(entry))).pipe(
    Effect.map(Option.some),
    Effect.catch((failure) =>
      Effect.sync(() => {
        console.error(`android-logs: ${explain(failure)}`);
        return Option.none();
      }),
    ),
  ),
);
if (Option.isNone(result)) process.exit(UNUSABLE_DAEMON);
const end = result.value;
if (plain) {
  const left = end.omitted > 0 ? `; ${end.omitted} older lines left out, see --lines` : '';
  console.error(`android-logs: ${end.reason}${left}`);
} else {
  await Effect.runPromise(print(JSON.stringify({ end })));
}
process.exit(EXIT_CODES[end.reason]);
