// The AVD in a worktree. It is a copy of a baseline or a new one, lives for one boot, and is deleted once no emulator
// uses it. The daemon does that for the worktree of a lease, and a client for the worktree it runs in.
import { lstatSync, realpathSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { Data, Effect } from 'effect';
import { avdUsers } from './host-processes.ts';
import { inWorktree } from './lease.ts';

/** How long an emulator that is on its way out may still hold the AVD. */
const LAST_USER_MS = 5_000;

export class AvdUnavailable extends Data.TaggedError('AvdUnavailable')<{
  readonly reason: string;
}> {}

export const avdHomeOf = (worktree: string) => inWorktree(worktree, 'avd');

const attempt = <A>(what: string, action: () => Promise<A>) =>
  Effect.tryPromise({
    try: action,
    catch: (cause) => new AvdUnavailable({ reason: `${what}: ${String(cause)}` }),
  });

export const makeAvdHome = (worktree: string) =>
  attempt('cannot create the AVD directory', () => mkdir(avdHomeOf(worktree), { recursive: true }));

/** Whether the worktree has an AVD. A state directory that a link moved elsewhere is not the worktree's to delete. */
const isThere = (worktree: string) =>
  Effect.try({
    try: () => {
      const state = inWorktree(worktree, '');
      if (!lstatSync(avdHomeOf(worktree), { throwIfNoEntry: false })) return false;
      if (realpathSync(state) !== state.replace(/\/$/, '')) throw new Error(`${state} is a link`);
      return true;
    },
    catch: (cause) => new AvdUnavailable({ reason: String(cause) }),
  });

/** Waits until no emulator uses the worktree's AVD. */
export const unused = (worktree: string) =>
  Effect.gen(function* () {
    const until = Date.now() + LAST_USER_MS;
    while (true) {
      const [user] = avdUsers(worktree);
      if (!user) return;
      if (Date.now() > until) {
        return yield* new AvdUnavailable({
          reason: `process ${user.pid} still uses ${avdHomeOf(worktree)}; the AVD is kept`,
        });
      }
      yield* Effect.sleep('200 millis');
    }
  });

/** Deletes the worktree's AVD. False when there was none. Fails, and deletes nothing, while an emulator uses it. */
export const discardAvd = (worktree: string) =>
  Effect.gen(function* () {
    if (!(yield* isThere(worktree))) return false;
    yield* unused(worktree);
    yield* attempt('cannot delete the AVD', () =>
      rm(avdHomeOf(worktree), { recursive: true, force: true, maxRetries: 3 }),
    );
    return true;
  });
