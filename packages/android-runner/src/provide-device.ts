// The device of a Vitest project, for its global setup. It is held by the Vitest process itself, so the daemon takes it
// back when that process is gone, whether or not the teardown ran.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { recordRequest } from './android-request.ts';
import type { HeldDevice } from './hold-device.ts';
import { groupOf } from './host-processes.ts';

/** The process group that `just android-self-hosted` starts Vitest in. */
const RUN_GROUP = 'ANDROID_RUN_GROUP';

export interface ProvidedDevice {
  readonly serial: string;
  readonly metroPort: string;
  /** A new directory for what this run leaves behind. */
  readonly evidence: string;
}

/**
 * Takes the lock that `android_lock` in the justfile takes on a serial, for as long as this process lives. The path
 * repeats that recipe's, which follows XDG_RUNTIME_DIR. LOCK_ROOT does not, so it could name another file.
 */
const lockSerial = (serial: string) =>
  new Promise<() => void>((resolve, reject) => {
    const root = join(process.env.XDG_RUNTIME_DIR || '/tmp', 'selectrica-android-ports');
    mkdirSync(root, { recursive: true });
    const file = join(root, `device-${createHash('sha256').update(serial).digest('hex')}`);
    const holder = spawn('flock', ['-n', file, 'sh', '-c', 'echo; read -r _'], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    holder.stdin.on('error', () => {});
    holder.stdout.once('data', () => resolve(() => holder.stdin.end()));
    holder.once('error', reject);
    holder.once('exit', () =>
      reject(new Error(`Android target ${serial} is busy with another install or journey`)),
    );
  });

function prepareEvidence(requestId: string, runId: string, { serial, leaseId }: HeldDevice) {
  const startedAt = new Date().toISOString();
  const stamp = startedAt.replace(/[-:]|\.\d+/g, '');
  const evidence = join(process.cwd(), '.android-target/run/self-hosted', stamp);
  mkdirSync(evidence, { recursive: true });
  const summary = { startedAt, target: serial, runId, requestId, leaseId };
  const write = (record: object) =>
    writeFileSync(join(evidence, 'summary.json'), `${JSON.stringify(record, null, 2)}\n`);
  write(summary);
  return { evidence, markReturned: () => write({ ...summary, emulator: 'returned' }) };
}

/** Gets this Vitest run an emulator. `release` returns it and says whether the tests passed. */
export async function provideDevice() {
  const group = Number(process.env[RUN_GROUP]);
  // The daemon ends the whole group with the lease. Any other group could hold the shell that started Vitest.
  if (!group || groupOf(process.pid) !== group) {
    throw new Error(
      'the device tests run in a process group of their own; use: just android-self-hosted',
    );
  }
  const provided = Promise.withResolvers<ProvidedDevice>();
  const over = Promise.withResolvers<number>();
  let markReturned = () => {};
  const request = recordRequest('self-hosted', {
    needsLease: true,
    run: async (_env, { hold, evidence, requestId, runId }) => {
      try {
        const device = await hold(group);
        if (device.kind !== 'emulator' || !device.metroPort) {
          throw new Error('the self-hosted journey needs a disposable emulator');
        }
        const unlock = await lockSerial(device.serial);
        const prepared = prepareEvidence(requestId, runId, device);
        markReturned = prepared.markReturned;
        await evidence(prepared.evidence);
        const { serial, metroPort } = device;
        provided.resolve({ serial, metroPort, evidence: prepared.evidence });
        const exitCode = await over.promise;
        unlock();
        return exitCode;
      } catch (error) {
        provided.reject(error);
        return 1;
      }
    },
  });
  request.catch(provided.reject);
  try {
    const device = await provided.promise;
    return {
      device,
      release: async (passed: boolean) => {
        over.resolve(passed ? 0 : 1);
        await request;
        markReturned();
      },
    };
  } catch (error) {
    // Setup fails only once whatever it had taken is returned.
    await request.catch(() => {});
    throw error;
  }
}
