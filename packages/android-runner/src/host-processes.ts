import { readdirSync, readFileSync, readlinkSync, statSync } from 'node:fs';
import { userInfo } from 'node:os';
import { basename } from 'node:path';
import { Schema } from 'effect';

/** Where the launcher keeps a worktree's emulator data, and how an emulator is traced to its worktree. */
const AVD_SUFFIX = '/.android-target/avd';
/** The name every worktree's AVD has. The launcher in the justfile starts it by the same one. */
export const AVD_NAME = 'selectrica';
const TICKS_PER_SECOND = 100;

/** One process. The start time tells it from a later process that was given the same PID. */
export const ProcessId = Schema.Struct({ pid: Schema.Int, startTicks: Schema.Int });
export type ProcessId = typeof ProcessId.Type;

export interface EmulatorProcess extends ProcessId {
  readonly port?: string;
  readonly worktree: string;
}

export const readText = (path: string) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};

const processes = () => readdirSync('/proc').filter((entry) => /^\d+$/.test(entry));

// The fields of stat after the command name, which may itself hold spaces. The first is the state, field 3.
function statFields(pid: number) {
  const stat = readText(`/proc/${pid}/stat`);
  return stat ? stat.slice(stat.lastIndexOf(')') + 2).split(' ') : [];
}

const hasEnded = (fields: readonly string[]) =>
  fields.length === 0 || fields[0] === 'Z' || fields[0] === 'X';

/** The live process of this user with that PID. A zombie has ended. */
export function identify(pid: number): ProcessId | undefined {
  if (!Number.isSafeInteger(pid) || pid < 2) return undefined;
  const fields = statFields(pid);
  if (hasEnded(fields)) return undefined;
  const owner = statSync(`/proc/${pid}`, { throwIfNoEntry: false })?.uid;
  return owner === userInfo().uid ? { pid, startTicks: Number(fields[19]) } : undefined;
}

export const isRunning = ({ pid, startTicks }: ProcessId) =>
  identify(pid)?.startTicks === startTicks;

/** The process group a process is in. */
export const groupOf = (pid: number) => Number(statFields(pid)[2]);

/** Whether anything still runs in the group this process leads or led. The kernel gives no new process its PID until then. */
export function groupIsRunning(leader: ProcessId) {
  const now = identify(leader.pid);
  if (now && now.startTicks !== leader.startTicks) return false;
  return processes().some((entry) => {
    const fields = statFields(Number(entry));
    return !hasEnded(fields) && Number(fields[2]) === leader.pid;
  });
}

/** Signals every process of a group that still runs. */
export function signalRunningGroup(leader: ProcessId, signal: NodeJS.Signals) {
  if (!groupIsRunning(leader)) return;
  try {
    process.kill(-leader.pid, signal);
  } catch {
    // It ended in between.
  }
}

export function startedAt({ startTicks }: ProcessId) {
  const boot = Number(/^btime (\d+)/m.exec(readText('/proc/stat'))?.[1]);
  return new Date((boot + startTicks / TICKS_PER_SECOND) * 1000).toISOString();
}

/** The worktree whose emulator data the process uses. Only this one variable is kept from its environment. */
export function worktreeOf(pid: number): string | undefined {
  const avd = readText(`/proc/${pid}/environ`)
    .split('\0')
    .find((line) => line.startsWith('ANDROID_AVD_HOME='))
    ?.slice('ANDROID_AVD_HOME='.length);
  return avd?.endsWith(AVD_SUFFIX) ? avd.slice(0, -AVD_SUFFIX.length) : undefined;
}

/** Every live process that was given this worktree's AVD to run, an emulator that is just starting included. */
export const avdUsers = (worktree: string) =>
  processes().flatMap((entry): ProcessId[] => {
    // A shell that sourced target.env has the same variable, so the command line decides.
    if (!readText(`/proc/${entry}/cmdline`).includes(`-avd\0${AVD_NAME}\0`)) return [];
    const id = identify(Number(entry));
    return id && worktreeOf(id.pid) === worktree ? [id] : [];
  });

/** Whether the process works in exactly this directory. */
export function worksIn({ pid }: ProcessId, directory: string) {
  try {
    return readlinkSync(`/proc/${pid}/cwd`) === directory;
  } catch {
    return false;
  }
}

/** Every live Selectrica emulator of this user, whoever started it. */
export function emulatorProcesses(): EmulatorProcess[] {
  return processes().flatMap((entry): EmulatorProcess[] => {
    const args = readText(`/proc/${entry}/cmdline`).split('\0');
    if (!basename(args[0]).startsWith('qemu-system') || !args.includes(AVD_NAME)) return [];
    const id = identify(Number(entry));
    if (!id) return [];
    const port = args.includes('-port') ? args[args.indexOf('-port') + 1] : undefined;
    return [{ ...id, port, worktree: worktreeOf(id.pid) ?? 'unknown' }];
  });
}

/** What a process has cost the host so far. */
export function usageOf({ pid }: ProcessId) {
  const fields = statFields(pid);
  const peak = /^VmHWM:\s+(\d+) kB/m.exec(readText(`/proc/${pid}/status`))?.[1];
  if (fields.length === 0 || !peak) return undefined;
  const ticks = Number(fields[11]) + Number(fields[12]);
  return { cpuMs: (ticks * 1000) / TICKS_PER_SECOND, peakMemoryBytes: Number(peak) * 1024 };
}

export function pressure() {
  return Object.fromEntries(
    ['cpu', 'memory', 'io'].map((resource) => {
      const line = readText(`/proc/pressure/${resource}`).split('\n')[0];
      const field = (name: string) => Number(new RegExp(`${name}=([\\d.]+)`).exec(line)?.[1] ?? 0);
      return [resource, { avg10: field('avg10'), avg60: field('avg60'), totalUs: field('total') }];
    }),
  );
}

/** The recent pressure on the host, as fields of an event. */
export function pressureFields() {
  const { cpu, memory, io } = pressure();
  return { cpuPressure: cpu.avg10, memoryPressure: memory.avg10, ioPressure: io.avg10 };
}
