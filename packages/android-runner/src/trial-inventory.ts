import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { cpus, freemem, hostname, loadavg, release, totalmem, userInfo } from 'node:os';
import { join } from 'node:path';
import { LOCK_ROOT, listLocks } from './emulator-slots.ts';
import { emulatorProcesses, identify, pressure, readText, startedAt } from './host-processes.ts';

interface Emulator {
  readonly pid: number;
  readonly startedAt: string;
  readonly port?: string;
  readonly worktree: string;
  /** What HEAD was in that worktree when the emulator started, from its reflog. */
  readonly revision: string;
  /** Whether that revision's launcher takes a slot, and so keeps to a limit. */
  readonly slotGuard: boolean | 'unknown';
}

const git = (worktree: string, ...args: string[]) => {
  try {
    const stdio: ['ignore', 'pipe', 'ignore'] = ['ignore', 'pipe', 'ignore'];
    return execFileSync('git', ['-C', worktree, ...args], { encoding: 'utf8', stdio }).trim();
  } catch {
    return '';
  }
};

/** Every live Selectrica emulator of this user, with what its worktree says about the launcher behind it. */
export function emulators(): Emulator[] {
  return emulatorProcesses().map(({ pid, startTicks, port, worktree }) => {
    const since = startedAt({ pid, startTicks });
    const revision = git(worktree, 'rev-parse', `HEAD@{${since}}`) || 'unknown';
    const launcher = revision === 'unknown' ? '' : git(worktree, 'show', `${revision}:justfile`);
    const slotGuard = launcher
      ? launcher.includes('/slot-1') || launcher.includes('/slot-$slot')
      : 'unknown';
    return { pid, startedAt: since, port, worktree, revision, slotGuard };
  });
}

/**
 * The image the launcher boots: the first `system-images/<platform>/<type>/x86_64` of the SDK. The Nix SDK links
 * these directories, and Node's globSync does not follow links, so this lists each level itself.
 */
export function systemImage() {
  const root = `${process.env.ANDROID_HOME}/system-images`;
  const list = (directory: string) => (existsSync(directory) ? readdirSync(directory).sort() : []);
  const path = list(root)
    .flatMap((platform) =>
      list(join(root, platform)).map((type) => join(root, platform, type, 'x86_64')),
    )
    .find((candidate) => existsSync(candidate));
  const properties = path ? readText(join(path, 'source.properties')) : '';
  const revision = /^Pkg\.Revision\s*=\s*(.+)$/m.exec(properties)?.[1].trim();
  return path && revision ? { path, revision } : undefined;
}

/** The host as it is now. Taken before and after each trial and kept with it. */
export function inventory() {
  const live = emulators();
  const image = systemImage();
  return {
    at: new Date().toISOString(),
    host: hostname(),
    kernel: release(),
    logicalCpus: cpus().length,
    user: userInfo().username,
    xdgRuntimeDir: process.env.XDG_RUNTIME_DIR ?? null,
    memory: { totalBytes: totalmem(), freeBytes: freemem() },
    loadavg: loadavg(),
    pressure: pressure(),
    systemImage: image?.path,
    systemImageRevision: image?.revision,
    slots: listLocks(/^slot-\d+$/).map((slot) => {
      const pid = Number(readText(join(LOCK_ROOT, slot)));
      const holder = live.find((emulator) => emulator.pid === pid);
      return { slot, pid, alive: identify(pid) !== undefined, worktree: holder?.worktree ?? null };
    }),
    portLocks: listLocks(/^\d+$/).map((port) => ({
      port,
      worktree: readText(join(LOCK_ROOT, port, 'owner')).trim(),
    })),
    emulators: live,
  };
}
export type Inventory = ReturnType<typeof inventory>;
