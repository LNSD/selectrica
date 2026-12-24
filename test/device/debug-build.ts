// The debug build the device suite runs, for the global setup. Its commands do not block: the setup's process also
// holds the device's lease, which it has to keep answering for.
import { spawn } from 'node:child_process';
import { once } from 'node:events';

/**
 * Where the run's JSON results go. What starts Vitest names the same file, and deletes an earlier
 * run's before it does, so a build that fails here leaves none to be read as this run's.
 */
export const results = '.expo/android-self-hosted-results.json';

/** Runs a recipe in this process group, which ends with the device's lease, and shows its output as it comes. */
const just = async (args: ReadonlyArray<string>, env: Record<string, string> = {}) => {
  const child = spawn('just', args, {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, ...env },
  });
  const [exitCode, signal] = await once(child, 'exit');
  if (exitCode !== 0)
    throw new Error(`just ${args.join(' ')} failed: ${signal ?? `exit ${exitCode}`}; see above`);
};

/**
 * Makes the debug build of this source for the emulator, and records which source and build the run's results are of.
 * `android-build` itself reuses an APK whose native inputs have not changed, and writes its build record afresh.
 */
export const prepareDebugBuild = async () => {
  // Both are in every debug build. The flags make the build record say so.
  await just(['android-build', 'debug', 'x86_64'], {
    EXPO_PUBLIC_CATALOGUE: '1',
    EXPO_PUBLIC_TRACE: '1',
  });
  await just(['_record-source', results, 'emulator']);
};

/**
 * Installs the build and opens it, so Metro has to be running. The recipe refuses an APK that its record does not
 * match or that is not from this source.
 */
export const installDebugBuild = (serial: string) => just(['_android-install', serial, 'debug']);
