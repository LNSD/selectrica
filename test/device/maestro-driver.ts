// One attempt on an installed app. Vitest and the standalone release journey use the same
// targeting, time limit and failure classification, but each owns its lease and retry evidence.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Attempt {
  readonly serial: string;
  readonly appId: string;
  readonly flow: string;
  readonly pass: string;
  readonly directory: string;
  readonly since: string;
  readonly timeout: string;
  readonly retryAllowed: boolean;
  readonly signal?: AbortSignal;
}

// Passing an emulator's ADB port avoids opening other worktrees' devices while they boot.
function target(serial: string) {
  const consolePort = /^emulator-(\d+)$/.exec(serial)?.[1];
  if (!consolePort) return ['--device', serial];
  return [
    '--platform',
    'android',
    '--host',
    'localhost',
    '--port',
    String(Number(consolePort) + 1),
  ];
}

async function invoke({ serial, appId, flow, pass, directory, timeout, signal }: Attempt) {
  mkdirSync(directory, { recursive: true });
  const log = openSync(join(directory, 'maestro.log'), 'w');
  try {
    // Keep Maestro in the process group that ends with the lease.
    const child = spawn(
      'timeout',
      [
        '--foreground',
        '-k',
        '5',
        timeout,
        'maestro',
        ...target(serial),
        'test',
        `test/android/${flow}.yaml`,
        '-e',
        `APP_ID=${appId}`,
        '-e',
        `PASS=${pass}`,
        '--format',
        'junit',
        '--output',
        join(directory, 'report.xml'),
        '--test-output-dir',
        join(directory, 'maestro'),
      ],
      {
        stdio: ['ignore', log, log],
        signal,
        env: {
          ...process.env,
          MAESTRO_CLI_NO_ANALYTICS: '1',
          MAESTRO_DISABLE_UPDATE_CHECK: 'true',
        },
      },
    );
    await once(child, 'close');
    return child.exitCode;
  } finally {
    closeSync(log);
  }
}

// Maestro 1 used an attribute. Maestro 2 writes the message as the element's text.
function failureMessage(xml: string) {
  const failure = /<failure\b([^>]*?)(?:\/>|>([\s\S]*?)<\/failure>)/.exec(xml);
  if (!failure) return 'see report.xml';
  const [, attributes, text = ''] = failure;
  const message = /\bmessage="([^"]*)"/.exec(attributes)?.[1] ?? text;
  const entities: Record<string, string> = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };
  return message.trim().replace(/&(quot|apos|lt|gt|amp);/g, (_, name) => entities[name]);
}

type Outcome =
  | 'pass'
  | 'retry'
  | 'no-target'
  | 'crash'
  | 'timeout'
  | 'missing-tool'
  | 'infrastructure'
  | 'assertion';

/** A lost target or a crash explains a failed assertion, even if the driver also timed out. */
export async function attempt(options: Attempt): Promise<{ outcome: Outcome; message: string }> {
  const { serial, appId, flow, directory, since, timeout } = options;
  const status = await invoke(options);
  if (status === 127) return { outcome: 'missing-tool', message: 'Maestro is not on PATH' };
  const adb = (...args: string[]) =>
    execFileSync('adb', ['-s', serial, ...args], {
      timeout: 30_000,
      killSignal: 'SIGKILL',
      encoding: 'utf8',
    });
  const log = readFileSync(join(directory, 'maestro.log'), 'utf8');
  const report = join(directory, 'report.xml');
  const xml = existsSync(report) ? readFileSync(report, 'utf8') : '';
  const disconnected =
    /(requested, but it|with id emulator-\d+) is not connected|device offline|DeviceServerDiedException|DeviceUnreachableException/;
  const lostDevice = disconnected.test(log) || disconnected.test(xml);
  const couldNotConnect =
    /not connected|device not found|failed to connect|connection refused|unavailable/i;
  if (status !== 0 && options.retryAllowed && (lostDevice || (!xml && couldNotConnect.test(log)))) {
    return { outcome: 'retry', message: `Maestro could not reach ${serial}` };
  }
  try {
    if (adb('get-state').trim() !== 'device')
      return { outcome: 'no-target', message: `${serial} is not ready` };
  } catch {
    return { outcome: 'no-target', message: `${serial} went away during ${flow}` };
  }
  if (adb('logcat', '-d', '-b', 'crash', '-T', since).includes(`Process: ${appId}`)) {
    return { outcome: 'crash', message: `${appId} crashed during ${flow}` };
  }
  if (status === 0) return { outcome: 'pass', message: '' };
  if (status === 124 || status === 137)
    return { outcome: 'timeout', message: `${flow} exceeded ${timeout}s` };
  if (lostDevice) return { outcome: 'infrastructure', message: `Maestro lost ${serial}` };
  if (!adb('shell', `pidof ${appId} || true`).trim())
    return { outcome: 'crash', message: `${appId} stopped during ${flow}` };
  if (!xml)
    return { outcome: 'infrastructure', message: `Maestro failed without a report (${status})` };
  return { outcome: 'assertion', message: `${flow} failed: ${failureMessage(xml)}` };
}
