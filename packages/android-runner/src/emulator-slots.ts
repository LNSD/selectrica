// The lock directory every launcher of this user shares. Worktrees from before the daemon allocate from it on their
// own, so the daemon claims its capacity here too: a slot file names the live process that holds it.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { Data, Effect } from 'effect';
import { identify, readText } from './host-processes.ts';

const runtimeDir = `/run/user/${userInfo().uid}`;

/** Found from the user, not from XDG_RUNTIME_DIR: the daemon has no environment and serves every shell. */
export const LOCK_ROOT = `${existsSync(runtimeDir) ? runtimeDir : '/tmp'}/selectrica-android-ports`;

export class SlotsBusy extends Data.TaggedError('SlotsBusy') {}

export class SlotNotWritten extends Data.TaggedError('SlotNotWritten')<{
  readonly file: string;
  readonly cause: unknown;
}> {}

const slotFile = (slot: number) => join(LOCK_ROOT, `slot-${slot}`);

/** Runs `use` while no other launcher can claim a slot. The kernel frees the lock if this process dies. */
export const withSlotsLocked = <A, E, R>(use: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.callback<ReturnType<typeof spawn>, SlotsBusy>((resume) => {
      mkdirSync(LOCK_ROOT, { recursive: true });
      const holder = spawn(
        'flock',
        ['-w', '5', join(LOCK_ROOT, '.slots'), 'sh', '-c', 'echo; read -r _'],
        { stdio: ['pipe', 'pipe', 'ignore'] },
      );
      holder.stdin.on('error', () => {});
      holder.stdout.once('data', () => resume(Effect.succeed(holder)));
      holder.once('error', () => resume(Effect.fail(new SlotsBusy())));
      holder.once('exit', () => resume(Effect.fail(new SlotsBusy())));
      return Effect.sync(() => holder.kill());
    }),
    () => use,
    (holder) => Effect.sync(() => holder.stdin?.end()),
  );

/** The live process that holds a slot. Any live process counts, as it does for an older launcher. */
export const slotHolder = (slot: number) => identify(Number(readText(slotFile(slot))));

export const writeSlot = (slot: number, pid: number) =>
  Effect.try({
    try: () => writeFileSync(slotFile(slot), `${pid}\n`),
    catch: (cause) => new SlotNotWritten({ file: slotFile(slot), cause }),
  });

/** Empties a slot that still names one of these processes. */
export function clearSlot(slot: number, pids: readonly number[]) {
  if (pids.includes(Number(readText(slotFile(slot))))) writeFileSync(slotFile(slot), '');
}

export const listLocks = (pattern: RegExp) =>
  existsSync(LOCK_ROOT) ? readdirSync(LOCK_ROOT).filter((entry) => pattern.test(entry)) : [];

/** Frees the ports one launcher reserved for a worktree. A later launcher of that worktree has its own PID. */
export function freePorts(worktree: string, launcherPid: number) {
  for (const port of listLocks(/^\d+$/)) {
    const lock = join(LOCK_ROOT, port);
    if (readText(join(lock, 'owner')).trim() !== worktree) continue;
    if (Number(readText(join(lock, 'pid'))) === launcherPid) rmSync(lock, { recursive: true });
  }
}
