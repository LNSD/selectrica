import { type FSWatcher, watch } from 'node:fs';

export const GATES = ['fmt-check', 'check', 'lint', 'test', 'test-mobile'] as const;

const WATCHED_DIRECTORIES = ['src', 'test', 'assets'];
const WATCHED_FILES = new Set([
  'app.config.ts',
  'app.json',
  'package.json',
  'tsconfig.json',
  'vitest.config.ts',
  'biome.json',
  'justfile',
]);

// Both loops observe the same inputs. Close partial registrations if a path is missing.
export function watchSources(schedule: () => void) {
  const watchers: FSWatcher[] = [];
  try {
    for (const directory of WATCHED_DIRECTORIES) {
      watchers.push(watch(directory, { recursive: true }, schedule));
    }
    watchers.push(
      watch('.', (_, name) => {
        if (name && WATCHED_FILES.has(name)) schedule();
      }),
    );
  } catch (error) {
    for (const watcher of watchers) watcher.close();
    throw error;
  }
  return () => {
    for (const watcher of watchers) watcher.close();
  };
}
