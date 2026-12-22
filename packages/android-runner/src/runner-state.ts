import {
  appendFileSync,
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';

// One place per host user, read from the user database. An XDG variable that differs between two
// shells would give each its own daemon.
const stateDir = join(userInfo().homedir, '.local/state/selectrica/android-runner');

export const paths = {
  stateDir,
  socket: join(stateDir, 'daemon.sock'),
  /** Held with flock for the daemon's whole life, so the kernel frees it however the daemon ends. */
  lock: join(stateDir, 'daemon.lock'),
  /** What Node prints when the daemon cannot start or crashes. */
  crashes: join(stateDir, 'daemon-stderr.log'),
  events: join(stateDir, 'events.jsonl'),
  leases: join(stateDir, 'leases'),
  runs: join(stateDir, 'runs'),
} as const;

export const MAX_LOG_BYTES = 2 * 1024 * 1024;
export const ROTATED_LOGS = 5;
const STALE_ROTATION_MS = 10_000;

/** Creates a directory for this user alone, and refuses one that another user could reach. Throws. */
export function ensurePrivateDir(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const found = lstatSync(path);
  if (!found.isDirectory() || found.uid !== userInfo().uid) {
    throw new Error(`${path} is not a directory of this user`);
  }
  if ((found.mode & 0o077) !== 0) chmodSync(path, 0o700);
}

export const ensureStateDir = () => ensurePrivateDir(stateDir);

function sizeOf(path: string) {
  return statSync(path, { throwIfNoEntry: false })?.size ?? 0;
}

// Clients and the daemon append to the same file, so only the holder of the directory lock rotates.
function rotate() {
  const lock = `${paths.events}.rotating`;
  try {
    mkdirSync(lock);
  } catch {
    const held = statSync(lock, { throwIfNoEntry: false });
    if (held && Date.now() - held.mtimeMs > STALE_ROTATION_MS) rmSync(lock, { recursive: true });
    return;
  }
  try {
    if (sizeOf(paths.events) < MAX_LOG_BYTES) return;
    for (let index = ROTATED_LOGS - 1; index >= 1; index--) {
      const from = `${paths.events}.${index}`;
      if (sizeOf(from) > 0) renameSync(from, `${paths.events}.${index + 1}`);
    }
    renameSync(paths.events, `${paths.events}.1`);
  } finally {
    rmdirSync(lock);
  }
}

let warned = false;

/** Appends one event. A log that cannot be written is reported once and never fails the caller. */
export function appendEvent(event: Record<string, unknown>) {
  try {
    ensureStateDir();
    if (sizeOf(paths.events) >= MAX_LOG_BYTES) rotate();
    appendFileSync(paths.events, `${JSON.stringify(event)}\n`, { mode: 0o600 });
  } catch (error) {
    if (!warned) console.error(`android-runner: cannot write ${paths.events}: ${String(error)}`);
    warned = true;
  }
}

/** Every line still on disk, oldest first. */
export function readEventLines(): string[] {
  const files = Array.from({ length: ROTATED_LOGS }, (_, index) => ROTATED_LOGS - index);
  return [...files.map((index) => `${paths.events}.${index}`), paths.events].flatMap((path) => {
    try {
      return readFileSync(path, 'utf8').split('\n').filter(Boolean);
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        ['ENOENT', 'ENOTDIR'].includes(String(error.code))
      )
        return [];
      throw error;
    }
  });
}
