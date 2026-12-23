// Mutation testing, report-only: `just test-mutation`. The JSON report is the contract agents read;
// see the /code-test skill.

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  // pnpm does not hoist the runner, so Stryker's default @stryker-mutator/* glob does not find it.
  plugins: ['@stryker-mutator/vitest-runner'],
  mutate: ['src/**/*.{ts,tsx}', '!src/**/*.test.{ts,tsx}'],
  vitest: {
    configFile: 'vitest.mutation.config.ts',
    // Set while expo-router loaded routes by path, which `vitest related` could not follow. Screens now load
    // through Vite; whether `related` finds the screen tests for mutants in src/app is not checked yet.
    related: false,
  },
  // Copying the .claude/skills symlink into Stryker's sandbox fails with EISDIR. .agents stays: the
  // loop runners the tests start live in its skills' scripts.
  ignorePatterns: ['.claude', 'docs', 'android', '.expo'],
  // Static mutants (module-level code such as StyleSheet.create) would rerun every test per mutant.
  ignoreStatic: true,
  // Off: Stryker keeps a result after a change to a dependency, a setup file or the configuration.
  // `--incremental` turns it on for one run, such as to resume an interrupted one.
  incremental: false,
  incrementalFile: '.expo/mutation/incremental.json',
  tempDirName: '.expo/mutation/tmp',
  // Survivors are listed by `just test-mutation-survivors`; the log keeps only the score table.
  clearTextReporter: { reportMutants: false, reportTests: false },
  reporters: ['clear-text', 'json', 'html', 'progress'],
  jsonReporter: { fileName: '.expo/mutation/report.json' },
  htmlReporter: { fileName: '.expo/mutation/report.html' },
  thresholds: { break: null },
};
