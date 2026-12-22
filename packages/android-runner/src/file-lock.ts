import { spawn } from 'node:child_process';
import { Data, Effect } from 'effect';

export class LockBusy extends Data.TaggedError('LockBusy') {}

/**
 * Holds a lock file until the scope closes. Launchers from before the daemon take the same locks with flock. The
 * kernel frees the lock if this process dies: the holder ends when its input does.
 */
export const lockFile = (
  path: string,
  { waitMs, shared = false }: { readonly waitMs: number; readonly shared?: boolean },
) =>
  Effect.acquireRelease(
    Effect.callback<ReturnType<typeof spawn>, LockBusy>((resume) => {
      const mode = shared ? '--shared' : '--exclusive';
      const holder = spawn(
        'flock',
        [mode, '--wait', String(waitMs / 1000), path, 'sh', '-c', 'echo; read -r _'],
        { stdio: ['pipe', 'pipe', 'ignore'] },
      );
      holder.stdin.on('error', () => {});
      holder.stdout.once('data', () => resume(Effect.succeed(holder)));
      holder.once('error', () => resume(Effect.fail(new LockBusy())));
      holder.once('exit', () => resume(Effect.fail(new LockBusy())));
      return Effect.sync(() => {
        holder.stdin.end();
        holder.kill();
      });
    }),
    // Free only once the holder is gone, so that whoever asks next does not find it taken.
    (holder) =>
      Effect.callback<void>((resume) => {
        if (holder.exitCode !== null || holder.signalCode !== null) return resume(Effect.void);
        holder.once('exit', () => resume(Effect.void));
        holder.stdin?.end();
      }),
    { interruptible: true },
  );
