// The clean baselines this user's worktrees share: one settled AVD with a saved boot for each renderer.
//
//   ~/.cache/selectrica/avd-baseline/<renderer>/        selectrica.avd, selectrica.ini, fingerprint,
//                                                       and renderer, what the emulator said it drew with
//   ~/.cache/selectrica/avd-baseline/<renderer>.new/    a baseline being published
//   ~/.cache/selectrica/avd-baseline/<renderer>.lock    exclusive to build it, shared to copy it
//
// Worktrees from before the daemon managed them use the same files, locks and fingerprint text: change none of them
// without a new directory.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { Data, Effect } from 'effect';
import { avdHomeOf, makeAvdHome, unused } from './avd-copy.ts';
import { lockFile } from './file-lock.ts';
import { AVD_NAME, readText } from './host-processes.ts';
import { type BaselineFacts, RENDERERS, type Renderer } from './runner-protocol.ts';

/** Not default_boot: the emulator deletes that one when it exits with -no-snapshot-save. */
export const SNAPSHOT = 'selectrica_clean';

const root = join(userInfo().homedir, '.cache/selectrica/avd-baseline');
export const baselineOf = (renderer: Renderer) => join(root, renderer);
const stagingOf = (renderer: Renderer) => `${baselineOf(renderer)}.new`;

/** A step of copying or publishing failed. */
export class BaselineFailed extends Data.TaggedError('BaselineFailed')<{
  readonly reason: string;
}> {}

const attempt = <A>(what: string, action: () => A | Promise<A>) =>
  Effect.tryPromise({
    try: async () => action(),
    catch: (cause) => new BaselineFailed({ reason: `${what}: ${String(cause)}` }),
  });

/** Runs a file tool on the daemon's own paths. It ends with this process or with the fiber, whichever is first. */
const runTool = (what: string, argv: readonly string[]) =>
  Effect.callback<void, BaselineFailed>((resume) => {
    const child = spawn('setpriv', ['--pdeathsig', 'KILL', ...argv], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let complaint = '';
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      complaint = (complaint + chunk).slice(0, 300);
    });
    const fail = (why: string) =>
      resume(Effect.fail(new BaselineFailed({ reason: `${what}: ${why}` })));
    child.once('error', (error) => fail(String(error)));
    child.once('close', (code) => {
      if (code === 0) resume(Effect.void);
      else fail(complaint.trim().replaceAll(/\p{Cc}+/gu, ' ') || `exit ${code}`);
    });
    return Effect.callback<void>((stopped) => {
      if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
        return stopped(Effect.void);
      }
      child.once('exit', () => stopped(Effect.void));
      child.kill('SIGKILL');
    });
  });

export const lockBaseline = (
  renderer: Renderer,
  options: { readonly waitMs: number; readonly shared?: boolean },
) =>
  Effect.suspend(() => {
    mkdirSync(root, { recursive: true });
    return lockFile(`${baselineOf(renderer)}.lock`, options);
  });

const fingerprintOf = ({
  sdk,
  emulator,
  image,
  cores,
  flags,
  renderer,
  gpu,
  adbKey,
}: BaselineFacts) =>
  [
    'layout=2',
    `sdk=${sdk}`,
    `emulator=${emulator}`,
    `image=${image}`,
    `cores=${cores}`,
    `snapshot=${SNAPSHOT}`,
    `flags=${flags}`,
    `renderer=${renderer}`,
    ...(gpu ? [`adapter=${gpu.adapter}`, `driver=${gpu.driver}`] : []),
    `adb-key=${adbKey}`,
  ].join('\n');

/** Why the baseline does not fit these facts. Undefined when it does. Names what changed, not the values. */
export function staleness(facts: BaselineFacts) {
  const directory = baselineOf(facts.renderer);
  if (!existsSync(directory)) return 'there is no baseline';
  const saved = readText(join(directory, 'fingerprint')).trimEnd().split('\n');
  if (saved[0] === '') return 'the baseline was marked stale';
  const wanted = fingerprintOf(facts).trimEnd().split('\n');
  const keyOf = (line: string) => line.slice(0, line.indexOf('='));
  const changed = [
    ...wanted.filter((line) => !saved.includes(line)),
    ...saved.filter((line) => !wanted.includes(line)),
  ].map(keyOf);
  return changed.length === 0 ? undefined : `changed: ${[...new Set(changed)].join(', ')}`;
}

const snapshotIn = (avd: string) => join(avd, 'snapshots', SNAPSHOT, 'ram.bin');
const isFilled = (file: string) => (statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 0;

/**
 * Copies the baseline into a worktree whose AVD is gone. The AVD keeps its name and its files keep their timestamps,
 * because the snapshot loads only when both match. The caller holds the lock. False when the copy has no snapshot.
 */
export const copyBaseline = (renderer: Renderer, worktree: string) =>
  Effect.gen(function* () {
    const from = baselineOf(renderer);
    const home = avdHomeOf(worktree);
    yield* makeAvdHome(worktree);
    const avd = join(from, `${AVD_NAME}.avd`);
    yield* runTool('cannot copy the baseline', ['cp', '-a', '--reflink=auto', '--', avd, home]);
    const settings = readText(join(from, `${AVD_NAME}.ini`))
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('path='));
    const lines = [...settings, `path=${join(home, `${AVD_NAME}.avd`)}`, ''];
    yield* attempt('cannot copy the baseline', () =>
      writeFile(join(home, `${AVD_NAME}.ini`), lines.join('\n')),
    );
    return isFilled(snapshotIn(join(home, `${AVD_NAME}.avd`)));
  });

const deleteTree = (path: string) =>
  attempt('cannot delete', () => rm(path, { recursive: true, force: true }));

/**
 * Moves the AVD prepared in a worktree to its place. The last step is a rename, so nobody sees half a baseline. The
 * caller holds the exclusive lock.
 */
export const publishBaseline = (facts: BaselineFacts, worktree: string, drawnWith: string) =>
  Effect.gen(function* () {
    const { renderer } = facts;
    if (!drawnWith.startsWith(`${renderer} `)) {
      return yield* new BaselineFailed({
        reason: `the emulator was started with the renderer ${renderer} and reports: ${drawnWith}`,
      });
    }
    // Until the emulator is gone it can still write to the disk images.
    yield* unused(worktree);
    const avd = join(avdHomeOf(worktree), `${AVD_NAME}.avd`);
    if (!isFilled(snapshotIn(avd))) {
      return yield* new BaselineFailed({
        reason: 'the saved snapshot was gone once the emulator had exited',
      });
    }
    const staging = stagingOf(renderer);
    const publish = Effect.gen(function* () {
      yield* deleteTree(staging);
      yield* attempt('cannot publish', () => mkdirSync(staging));
      // A lock file left by the emulator that prepared it must not lock the copies.
      yield* attempt('cannot publish', async () => {
        for (const name of await readdir(avd)) {
          if (name.endsWith('.lock')) await rm(join(avd, name), { recursive: true, force: true });
        }
      });
      const ini = join(avdHomeOf(worktree), `${AVD_NAME}.ini`);
      yield* runTool('cannot publish', ['mv', '--', avd, ini, staging]);
      yield* attempt('cannot publish', async () => {
        await writeFile(join(staging, 'renderer'), `${drawnWith}\n`);
        await writeFile(join(staging, 'fingerprint'), `${fingerprintOf(facts)}\n`);
      });
      // Reach the disk before the rename does, or a power loss could leave half a baseline in place.
      const flush = ['find', staging, '-type', 'f', '-exec', 'sync', '{}', '+'];
      yield* runTool('cannot publish', flush);
      yield* deleteTree(baselineOf(renderer));
      yield* runTool('cannot publish', ['mv', '-T', '--', staging, baselineOf(renderer)]);
    });
    yield* publish.pipe(Effect.onError(() => Effect.ignore(deleteTree(staging))));
  });

/** What the baseline of a renderer was drawn with when it was built. */
export const drawnWithOf = (renderer: Renderer) =>
  readText(join(baselineOf(renderer), 'renderer')).trimEnd();

/** Makes the next start rebuild the baseline. Copies made from it stay as they are. */
export const markStale = (renderer: Renderer) =>
  attempt('cannot mark the baseline stale', () =>
    rm(join(baselineOf(renderer), 'fingerprint'), { force: true }),
  );

/** Deletes what a publication that was cut short left behind, unless another worktree is publishing now. */
export const sweepStaging = Effect.gen(function* () {
  for (const renderer of RENDERERS) {
    if (!existsSync(stagingOf(renderer))) continue;
    yield* Effect.gen(function* () {
      yield* lockBaseline(renderer, { waitMs: 0 });
      yield* deleteTree(stagingOf(renderer));
      yield* Effect.logInfo('unfinished baseline deleted').pipe(Effect.annotateLogs({ renderer }));
    }).pipe(
      Effect.scoped,
      Effect.catchTag('LockBusy', () => Effect.void),
      Effect.catchTag('BaselineFailed', ({ reason }) =>
        Effect.logWarning('unfinished baseline kept').pipe(
          Effect.annotateLogs({ renderer, reason }),
        ),
      ),
    );
  }
});
