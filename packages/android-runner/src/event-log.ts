// Reads the shared event log. The daemon and a client without a daemon both read it here.
import { Effect, Option, Schema } from 'effect';
import { type Each, openTail, type Tail } from './log-tail.ts';
import { EMULATOR_BOOTING } from './runner-log.ts';
import { RunnerEvent, type Subject } from './runner-protocol.ts';
import { paths, ROTATED_LOGS } from './runner-state.ts';

const decodeEvent = Schema.decodeUnknownOption(Schema.fromJsonString(RunnerEvent), {
  errors: 'all',
});

type EachEvent<E> = (event: RunnerEvent) => Effect.Effect<void, E>;

// A line cut short by a full disk or a crash must not hide the others.
const decoded =
  <E>(each: EachEvent<E>): Each<E> =>
  (line) =>
    Option.match(decodeEvent(line), { onNone: () => Effect.void, onSome: each });

/** The events still on disk, oldest first, and then the ones added since. */
export const openEvents = Effect.gen(function* () {
  const tail = yield* openTail(paths.events);
  // Newest first, so that a rotation in between shows a file twice, never skips one.
  const older: Tail[] = [];
  const seen = new Set([tail.inode]);
  for (let index = 1; index <= ROTATED_LOGS; index++) {
    const file = yield* openTail(`${paths.events}.${index}`);
    if (file.inode === undefined || seen.has(file.inode)) continue;
    seen.add(file.inode);
    older.unshift(file);
  }
  return {
    history: <E>(each: EachEvent<E>) =>
      Effect.gen(function* () {
        for (const file of older) yield* file.once(decoded(each));
        yield* tail.drain(decoded(each));
      }),
    added: <E>(each: EachEvent<E>) => tail.drain(decoded(each)),
  };
});

const SUBJECT_FIELDS = { request: 'requestId', run: 'runId', lease: 'leaseId' } as const;

interface Named {
  readonly requestId?: unknown;
  readonly runId?: unknown;
  readonly leaseId?: unknown;
}

/** Whether an event, a request or a lease belongs to the subject. */
export const concerns = (named: Named, { by, id }: Subject) => named[SUBJECT_FIELDS[by]] === id;

/** A span is written when it ends, so its start says when it belongs in time. */
const startOf = (event: RunnerEvent) => String(event.start ?? event.at);

export interface Located {
  readonly worktree: string;
  readonly from: string;
  readonly to: string;
  /** It booted an emulator or used one. A request turned away before that has no log of its own. */
  readonly hadEmulator: boolean;
  /** Another emulator booted in the same worktree later, and wrote its log over this one. */
  readonly overwritten: boolean;
}

/** Finds the worktree a subject ran in and when, from its events alone. */
export const locate = (subject: Subject) =>
  Effect.gen(function* () {
    let found: Omit<Located, 'overwritten'> | undefined;
    const boots = new Map<string, string>();
    const events = yield* openEvents;
    yield* events.history((event) =>
      Effect.sync(() => {
        const { worktree, at, target } = event;
        if (typeof worktree !== 'string' || typeof at !== 'string') return;
        const from = startOf(event);
        if (concerns(event, subject)) {
          found = {
            worktree,
            from: found && found.from < from ? found.from : from,
            to: found && found.to > at ? found.to : at,
            hadEmulator: found?.hadEmulator || String(target).startsWith('emulator-'),
          };
        } else if (event.message === EMULATOR_BOOTING && at > (boots.get(worktree) ?? '')) {
          boots.set(worktree, at);
        }
      }),
    );
    if (!found) return Option.none<Located>();
    const lastBoot = boots.get(found.worktree) ?? '';
    return Option.some<Located>({ ...found, overwritten: lastBoot > found.to });
  }).pipe(Effect.scoped);
