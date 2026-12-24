// Keep per-project reporters, empty-run guards and evidence. The compatibility claim gates releases
// separately. Recording fixtures writes files and is always explicit.
import { spawnSync } from 'node:child_process';

const [selection, value, flag, ...rest] = process.argv.slice(2);

function usage(): never {
  console.error('usage: just test-tier offline|functional|acceptance [--list]');
  console.error('       just test-kind unit|integration|contract|e2e|smoke|property [--list]');
  process.exit(2);
}

function throughTier(tier: string) {
  const host = [['test'], ['test-mobile']];
  switch (tier) {
    case 'offline':
      return host;
    case 'functional':
      return [...host, ['test-device', '--tags-filter', 'functional']];
    case 'acceptance':
      return [...host, ['test-bounds'], ['test-device']];
    default:
      return usage();
  }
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

if ((flag !== undefined && flag !== '--list') || rest.length) usage();
const suites =
  selection === 'tier'
    ? throughTier(value)
    : projectsFor(value).map((recipe) => [recipe, '--tags-filter', value]);

for (const args of suites) {
  console.log(`just ${args.join(' ')}`);
  if (flag === '--list') continue;
  const result = spawnSync('just', args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
