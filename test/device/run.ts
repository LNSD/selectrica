// The daemon ends the entire process group when the lease expires. Start Vitest as its leader so
// that neither the calling shell nor another run can be stopped with it.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

import { results } from './debug-build.ts';

const vitest = 'node_modules/.bin/vitest';

function refuse(reason: string): never {
  console.error(`test-device: ${reason}`);
  process.exit(2);
}

// Resolve an ID before global setup so a typo cannot build an APK or lease an emulator.
function scenarioFilter(id: string | undefined) {
  if (!id) refuse('empty selector: --scenario needs an ID');
  const listing = execFileSync(
    vitest,
    ['list', '--project', 'device', '--static-parse', '--json'],
    {
      encoding: 'utf8',
    },
  );
  const ids = new Set<string>();
  for (const { name } of JSON.parse(listing)) {
    const match = /(?:^| > )([a-z0-9-]+): /.exec(name);
    if (match) ids.add(match[1]);
  }
  if (!ids.has(id)) refuse(`unknown scenario '${id}'; one of: ${[...ids].join(' ')}`);
  return ['-t', `(^| )${id}: `];
}

const args = process.argv.slice(2);
if (args.some((arg) => !arg || /^-.*=$/.test(arg))) refuse('empty selector');
if (args[0] === '--scenario') args.splice(0, 2, ...scenarioFilter(args[1]));

mkdirSync('.expo', { recursive: true });
for (const suffix of ['', '.source', '.exit']) rmSync(results + suffix, { force: true });
const child = spawn(
  vitest,
  [
    'run',
    '--project',
    'device',
    '--no-file-parallelism',
    '--reporter=default',
    '--reporter=json',
    `--outputFile.json=${results}`,
    ...args,
  ],
  {
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, ANDROID_RUN_GROUP: 'vitest' },
  },
);
let interrupted: number | undefined;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    interrupted = signal === 'SIGINT' ? 130 : 143;
    if (child.pid) process.kill(-child.pid, signal);
  });
}
child.once('exit', (code) => {
  const status = interrupted ?? code ?? 1;
  if (!interrupted) writeFileSync(`${results}.exit`, `${status}\n`);
  process.exitCode = status;
});
