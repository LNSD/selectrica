// Keep per-project reporters, empty-run guards and evidence. The compatibility claim gates releases
// separately. Recording fixtures writes files and is always explicit.
import { spawnSync } from 'node:child_process';
import {
  beginCheck,
  candidateChanged,
  recordPass,
  verificationCandidate,
} from '@selectrica/android-runner/verification';

const [selection, value, flag, ...rest] = process.argv.slice(2);

function usage(): never {
  console.error('usage: just test-tier offline|functional|acceptance [--list|--recheck]');
  console.error('       just test-kind unit|integration|contract|e2e|smoke|property [--list]');
  process.exit(2);
}

function throughTier(tier: string) {
  if (!['offline', 'functional', 'acceptance'].includes(tier)) usage();
  const candidate =
    flag === '--list' ? undefined : verificationCandidate({ recheck: flag === '--recheck' });
  for (const recipe of ['test', 'test-mobile', 'test-bounds'] as const) {
    if (recipe === 'test-bounds' && tier !== 'acceptance') continue;
    const check = beginCheck(candidate, recipe);
    if (check.kind === 'reused') continue;
    run([recipe]);
    recordPass(check);
  }
  if (candidateChanged(candidate)) throw new Error('source changed during host tests');
  if (tier === 'offline') return;

  // Keep a single emulator lease when both groups are outstanding.
  const functional = beginCheck(candidate, 'functional');
  const remaining = tier === 'acceptance' ? beginCheck(candidate, 'remaining-device') : undefined;
  const needFunctional = functional.kind !== 'reused';
  const needRemaining = remaining && remaining.kind !== 'reused';
  if (needFunctional && needRemaining) run(['test-device']);
  else if (needFunctional) run(['test-device', '--tags-filter', 'functional']);
  else if (needRemaining) run(['test-device', '--tags-filter', '!functional']);
  if (candidateChanged(candidate)) throw new Error('source changed during device tests');
  recordPass(functional);
  if (remaining) recordPass(remaining);
}

function projectsFor(kind: string) {
  switch (kind) {
    case 'unit':
    case 'property':
    case 'contract':
      return ['test'];
    case 'integration':
      return ['test', 'test-mobile', 'test-bounds'];
    case 'e2e':
      return ['test-device'];
    case 'smoke':
      return ['test-bounds', 'test-device'];
    default:
      return usage();
  }
}

function run(args: string[]) {
  console.log(`just ${args.join(' ')}`);
  if (flag === '--list') return;
  const result = spawnSync('just', args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (
  rest.length ||
  (flag !== undefined && flag !== '--list' && !(selection === 'tier' && flag === '--recheck'))
)
  usage();
if (selection === 'tier') throughTier(value);
else if (selection === 'kind') {
  for (const recipe of projectsFor(value)) run([recipe, '--tags-filter', value]);
} else usage();
