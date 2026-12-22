import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { cpus, freemem, hostname, loadavg, release, totalmem, userInfo } from 'node:os';
import { basename, join } from 'node:path';

/** The launcher shares its slots and port locks here (`_android-target` in the justfile). */
const LOCK_ROOT = `${process.env.XDG_RUNTIME_DIR || '/tmp'}/selectrica-android-ports`;
const AVD_SUFFIX = '/.android-target/avd';

interface Emulator {
  readonly pid: number;
  readonly startedAt: string;
  readonly port?: string;
  readonly worktree: string;
  /** What HEAD was in that worktree when the emulator started, from its reflog. */
  readonly revision: string;
  /** Whether that revision's launcher takes one of the two slots. */
  readonly slotGuard: boolean | 'unknown';
}

const text = (path: string) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};

const git = (worktree: string, ...args: string[]) => {
  try {
    const stdio: ['ignore', 'pipe', 'ignore'] = ['ignore', 'pipe', 'ignore'];
    return execFileSync('git', ['-C', worktree, ...args], { encoding: 'utf8', stdio }).trim();
  } catch {
    return '';
  }
};

// Field 22 of stat counts clock ticks since boot, 100 a second on Linux. The command name before it may hold spaces.
function startOf(pid: string) {
  const stat = text(`/proc/${pid}/stat`);
  const ticks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
  const boot = Number(/^btime (\d+)/m.exec(text('/proc/stat'))?.[1]);
  return Number.isFinite(ticks) ? new Date((boot + ticks / 100) * 1000).toISOString() : undefined;
}

const alive = (pid: number) => existsSync(`/proc/${pid}`);

/** Every live Selectrica emulator of this user, whoever started it. */
export function emulators(): Emulator[] {
  return readdirSync('/proc')
    .filter((entry) => /^\d+$/.test(entry))
    .flatMap((entry): Emulator[] => {
      const args = text(`/proc/${entry}/cmdline`).split('\0');
      if (!basename(args[0]).startsWith('qemu-system') || !args.includes('selectrica')) return [];
      // Only this one variable is kept from the process's environment.
      const avd = text(`/proc/${entry}/environ`)
        .split('\0')
        .find((line) => line.startsWith('ANDROID_AVD_HOME='))
        ?.slice('ANDROID_AVD_HOME='.length);
      const startedAt = startOf(entry);
      if (!startedAt) return [];
      const worktree = avd?.endsWith(AVD_SUFFIX) ? avd.slice(0, -AVD_SUFFIX.length) : 'unknown';
      const revision = git(worktree, 'rev-parse', `HEAD@{${startedAt}}`) || 'unknown';
      const launcher = revision === 'unknown' ? '' : git(worktree, 'show', `${revision}:justfile`);
      return [
        {
          pid: Number(entry),
          startedAt,
          port: args[args.indexOf('-port') + 1],
          worktree,
          revision,
          slotGuard: launcher ? launcher.includes('/slot-1') : 'unknown',
        },
      ];
    });
}

const lockFiles = (pattern: RegExp) =>
  existsSync(LOCK_ROOT) ? readdirSync(LOCK_ROOT).filter((entry) => pattern.test(entry)) : [];

export function pressure() {
  return Object.fromEntries(
    ['cpu', 'memory', 'io'].map((resource) => {
      const line = text(`/proc/pressure/${resource}`).split('\n')[0];
      const field = (name: string) => Number(new RegExp(`${name}=([\\d.]+)`).exec(line)?.[1] ?? 0);
      return [resource, { avg10: field('avg10'), avg60: field('avg60'), totalUs: field('total') }];
    }),
  );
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
  const properties = path ? text(join(path, 'source.properties')) : '';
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
    slots: lockFiles(/^slot-\d$/).map((slot) => {
      const pid = Number(text(join(LOCK_ROOT, slot)));
      const holder = live.find((emulator) => emulator.pid === pid);
      return { slot, pid, alive: alive(pid), worktree: holder?.worktree ?? null };
    }),
    portLocks: lockFiles(/^\d+$/).map((port) => ({
      port,
      worktree: text(join(LOCK_ROOT, port, 'owner')).trim(),
    })),
    emulators: live,
  };
}
export type Inventory = ReturnType<typeof inventory>;
