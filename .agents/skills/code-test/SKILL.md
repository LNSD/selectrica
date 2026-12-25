---
name: code-test
description: Choose the kind of test a change needs before writing one, then run targeted tests with Vitest after format, type-check and lint are green. Defaults to the tests of the edited module; escalates to the whole suite only on explicit signals.
allowed-tools: Bash(just test-kind:*) Bash(just test-tier:*) Bash(just test:*) Bash(just test-mobile:*) Bash(just mobile-loop:*) Bash(just test-mutation:*) Bash(just test-mutation-changed:*) Bash(just test-mutation-survivors:*)
---

# Code Testing Skill

Runs project tests with Vitest through `just test` (the `logic` project).
`just test` passes its arguments to `vitest run`: file paths or directories narrow the run, and `-t <pattern>`
filters by test name.

## Prerequisite

Apply the Accessibility Scope in `AGENTS.md` before selecting checks or recording evidence.
Exclude TalkBack and other accessibility checks from the coverage plan and handoff.

**`/code-format` and `/code-check` must be green first.** If dirty, return to `/code-check` — type and lint errors are faster and cheaper to surface there than through a test run.

Keep the logic and mobile Vitest reports separate under `.android-target/run/`. For a required
baseline comparison, use the same project, file filter and test name on both revisions. Check the
test counts in both logs so a filter that matched nothing cannot look like a passing baseline.

## Select by test kind

Use `just test-kind <kind>` to run a group across the relevant Vitest projects. Add `--list` to see the
commands without starting infrastructure. Use the Android shell for `e2e` and `smoke`.

| Kind | What it exercises |
|---|---|
| `unit` | One isolated function, schema or service |
| `integration` | Collaborating modules, rendered screens and server startup at both bounds |
| `contract` | The client's behavior against recorded exchanges. The separate release claim checks completeness |
| `e2e` | The installed app, including the self-hosted journeys and Maestro |
| `smoke` | Both server health checks, a cold launch and sign-in against a disposable server |
| `property` | Invariants over generated inputs |

Load `tests-organization` and `tests-tiering` through `/code-rules` for file placement, tags and tier membership.

## Select the automated test tier

Use `just test-tier offline` for logic and mobile. In the Android shell, `just test-tier functional` adds the functional device
tests (self-hosted, native input and cold launch). `just test-tier acceptance` also checks both server bounds and runs
the entire device project, including both catalogue appearances. Append `--list` to print the full tier without
running anything or changing evidence. Each project keeps its own report. The first failing suite stops the run.
Tiers reuse matching full suites. After a successful functional tier, acceptance adds bounds and the device
cases outside `functional`. A fresh acceptance run uses one device lease for both groups.

The launch smoke test checks the first screen without timing it. Follow `/android-loop` for the
release APK journey and the separate pre-release regression check.
The release-only compatibility claim stays in `just check-claim`. Fixture recording and mutation analysis remain
explicit operations. Use `/android-test` to target a device scenario.

## Both suites

For shared tooling, dependency changes and pre-PR sweeps, run both `just test` and `just test-mobile`
(the `mobile` Vitest project; see `test/mobile/README.md`).

## Device journeys

Device behavior is verified on the Android target, not here: use `/android-test`, or `/android-loop` for the
gates, suites and journey in one command.

## Reading a failed test's trace

The app records its spans and logs with Effect's tracer and logger. In both projects `test/trace.setup.ts` keeps
them per test: a failing test prints them on stderr while the tests run, above "Failed Tests", as
`Trace of "<test>", <n> records:` and one JSON record per line; search the output for `Trace of "`. A passing
test prints none. A test on the test clock shows `start` from `1970-01-01T00:00:00.000Z` and durations in
test-clock time. A span names the operation (`client POST /auth/verify-code`,
`storage.set`, `live.connection`), its `durationMs` and `outcome`, and for a failure the kind the user is told.
Read the last failed span first; `parent` links a span to the one it ran in. A test reaches the recording through
the app's runtime (`appServices`) or the client's test layers in `src/client/test-transport.ts`, which the setup
file gives `Trace.layer`; a test that builds its own layers gets it by adding `testRecording()` from
that same file. The device's trace is described in `/android-loop`.

## Continuous feedback

After a batch of edits in your worktree, run `just mobile-loop --changed`. It checks formatting, types and
lint once, then runs the logic and mobile tests Vitest relates to staged, unstaged and untracked changes.
Each selected suite uses at most two workers. The report lists the selected files for each step that ran.
A deletion, a setup file, a change outside TypeScript under `src/` or `test/`, or an empty or unavailable
selection runs both suites in full. Already committed changes are outside the selection.

For full host coverage before handoff, use `just mobile-loop --once` or go directly to `/android-loop`
when a journey is due. Either satisfies the same host checks. For continuous feedback on save, run
`just mobile-loop`. Both modes require the gates and both suites;
see `just --list` and [`scripts/mobile-loop.ts`](scripts/mobile-loop.ts) for what it runs and reports. Both
loops share their gates and watched inputs in `packages/android-runner`. The command `just android-loop`
runs [`scripts/android-loop.ts`](scripts/android-loop.ts) (see `/android-loop`). `mobile-loop` results come from the test
renderer only: report device behavior as unverified, or verify it with `/android-test`.

## Reuse across handoffs

Builder reports the revision, checks run or reused, and gaps. Tester and Verifier review what those checks
prove and complete outstanding coverage. On a failure, return the failing scenario and evidence to Builder.
After a fix, compare again. Keep independent review and manual QA in scope. Skip performance checks
during development unless the issue directly requires the measurement.

The full loops and `just test-tier` share successful checks between worktrees of one clone under the Git
common directory's `selectrica-verification/`. Each check requires the same clean commit, runtime, installed
dependency resolution and relevant environment. CI, dirty trees and `--changed` always run fresh. Filtered
tests and `test-kind` never supply a full suite result. A failed or interrupted check stays outstanding.
The runner prints the original revision and time for each reuse. Append `--recheck` to a full loop or
tier to force fresh checks and record why. For a single challenged test, run its focused command.

Reuse leaves the original test reports in their worktree. Export criterion evidence there before another
run replaces those reports. A local check record alone cannot prove a particular acceptance criterion.

## Choosing the Kind of Test

Before writing a test, pick every row whose **what changed** describes part of the change, and write a test of
each kind. Load the rule for that kind through `/code-rules` before writing the test; `tests-organization`
decides where the test lives and how a dependency is replaced, and `tests-data` how an example test builds its data.

Only production code, the app under `src/`, gets tests. Workflow tooling, such as `justfile` recipes, skill
scripts in `.agents/skills/` and CI workflows, gets none: it is checked by running it.

| What changed                                                         | Kind of test     | Rule                                   | Run                       |
|----------------------------------------------------------------------|------------------|----------------------------------------|---------------------------|
| Effect logic: a service, layer, error or pure function               | Effect test      | `tests-functions`, `tests-assertions`  | `just test <path>`        |
| A Schema, a decoder or encoder, or a pure function with an invariant | Property test    | `tests-properties`; [reading a failure](references/property.md) | `just test <path>` |
| What a screen shows or how it responds                               | Screen test      | `tests-screens`                        | `just test-mobile <file>` |
| Behaviour only a device can show: launch, native modules, offline    | Device journey   | `tests-organization`                   | `/android-test`           |
| Launch time or frame timing                                          | Profile run      | none; a measurement, not a test        | `/android-profile`        |

## Scope Selection

Pick the first row whose **blast radius** covers the change — the set of code paths a mistake in this change could plausibly break. Broader rows are escalations; invoke them only when a signal pushes the radius outward.

| Blast radius                                             | Command                          |
|----------------------------------------------------------|----------------------------------|
| None (docs/comments only)                                | Skip; state why                  |
| Internal to one module (no exported or shared-type impact) | `just test src/<module>`       |
| One test file                                            | `just test <path/to/file.test.ts>` |
| Reaches callers (other modules may break)                | `just test`                      |

A module is a top-level directory under `src/`.

**Signals that push the radius outward (from "internal" to "reaches callers"):**
- Changed signature or semantics of an exported item (function, type, schema, service, layer, error).
- Edited a module that other modules import, such as the API client or shared schemas.
- Changed `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `vitest.config.ts` or `biome.json`.

If none fire, the change is internal — the edited module's tests are enough.

**A filter that ran zero tests is no evidence.** Read the summary line: a run reported as passing must have run the tests the change needs.

## Commands

| Command                          | Purpose                                                       |
|----------------------------------|---------------------------------------------------------------|
| `just test src/<module>`         | Default. The tests of one module.                             |
| `just test <file> -t '<name>'`   | One test, by file and name.                                   |
| `just test`                      | The Vitest suite. Reserve for escalations and pre-PR sweeps.   |

## Record evidence

To hand a check to another role or worktree, export it with `just evidence export` and attach the files it writes to
the issue. The receiver runs `just evidence review` before relying on any record. On a new head,
`just evidence compare` says which records still hold and what to run for the others.
[references/evidence.md](references/evidence.md) has the format, an example and the limits.

## Mutation testing

After the tests for a change pass, run `just test-mutation-changed <base>` to check that they kill the mutants in
the files it changed. `just test-mutation` is the full run over `src/**`, which takes over an hour. Both run both
Vitest projects against each mutant and are report-only: they fail only when Stryker fails or no test ran.

### Only the changed files

`just test-mutation-changed <base> [<head>]` mutates only the production `.ts` and `.tsx` files changed between
the merge base of the two commits and `<head>` (default `HEAD`), against both Vitest projects:

```sh
just test-mutation-changed origin/main
```

The head must be checked out with no uncommitted changes. The results go to
`.expo/mutation/changed/<merge-base>..<head>/`, so the full run's report and incremental results stay as they are.
Do not pass `--mutate` to `just test-mutation`: that replaces the full report with a partial one.

`run.json` there records the revisions, the files selected and skipped with the reason, the duration, the counts per
file and the test files of each project that covered it. `report.json` and `report.html` are Stryker's. The run
prints the survivors. A renamed file is mutated at its new path; deleted files, tests and `test-*.ts` helpers are
skipped. On a busy host, limit the workers with `--concurrency <n>`.

| Exit | Outcome in `run.json` | Meaning |
|------|-----------------------|---------|
| 0 | `tested` | Mutants ran. Read the survivors: this is not a verdict on coverage |
| 1 | `failed` | Stryker failed; no evidence either way |
| 2 | none | Wrong invocation: unknown revision, head not checked out, uncommitted changes |
| 3 | `no applicable targets` or `no testable mutants` | Nothing was tested. Never report it as covered |

A `run.json` that still says `running` is from a run that is not over or was cut short, and is no evidence.

#### Reused results

A run keeps the results of the last tested run in the same worktree, whatever its range, when every tracked file
outside `docs/`, the installed packages, the Node version and the environment variables that reach the tests
(`EXPO_*`, `NODE_*`, `CI`, time zone and locale) are the same. So a rerun, a reworded commit or one more `--also`
file runs only the mutants without a result. The tests themselves always run once first, and a timed-out mutant
always runs again. Any other change, and missing or unreadable results, mean that every mutant runs.

The run says which it did, and `reuse` in `run.json` records it: `reused` and `executed` count mutants, `since` dates
the oldest result kept, and `fresh` gives the reason when none was. To run every mutant anyway, pass `--fresh`; do so
before relying on a survivor or a kill that surprises you.

Limits:

- One changed line in any test, source or configuration file discards everything. Stryker's own reuse is finer, but it
  keeps a result after a change to a dependency, a shared test helper or a setup file.
- It does not see a package edited by hand under `node_modules/`, a file Git ignores, or the date. Use `--fresh` then.
- The results stay in the worktree, in `.expo/mutation/changed/kept.json`. Do not copy that file to another worktree:
  run there instead. Run one mutation command at a time in a worktree.

#### Selecting more files

The selection does not follow imports. Widen it when a change can alter how unchanged files are tested:

- **A changed or deleted module that others import**, or a weakened test: name each affected production file with
  `--also src/<file>`.
- **A test-only change** meant to kill survivors: name the file under test with `--also`.
- **Shared inputs**, such as `package.json`, the lockfile, `vitest.config.ts`, a `test/*.setup.ts` file or a helper
  many tests use: name the production files most exposed to it with `--also`. Only `just test-mutation`
  covers every file, and it outlasts CI's 30 minutes, so say which files you left out instead of starting it for a
  routine change.

### Survivors

Kill a survivor in the new code with a new or stronger test of the kind the table above picks. A survivor in a
`StyleSheet` literal is expected: behaviour tests cannot observe it. Leave it.

### Proving a coverage gap

A survivor alone is not a gap. Before asking for a repair, reporting a gap or checking a test-only fix, follow
[references/coverage-gaps.md](references/coverage-gaps.md): it shows the fault missed and then caught in a disposable
worktree, and tells a gap from an equivalent mutant, a timeout and a run without tests. It also says what a test-only fix
must rerun, and when a device is justified.

### The full run

`just test-mutation` runs every mutant. `just test-mutation --incremental` starts from
`.expo/mutation/incremental.json`, which an interrupted `--incremental` run also leaves behind. It keeps results that a
changed dependency, helper or setup file may have made wrong, so use it only to resume a run on unchanged code, and add
`--force` to run every mutant while writing that file.

The JSON report at `.expo/mutation/report.json` is the contract; `.expo/mutation/report.html` is for people.
To list its survivors, in the files given or in every file without arguments, run
`just test-mutation-survivors src/<file> ...`. It fails when a file is not in the report or has changed since; no output
and exit 0 means no survivors in that file, as of the tests the report was made with.

## Controlling the connection, the clock and a restart

For a screen test of an outage, a late reply or a restart, use `controlledPhone` from
`test/mobile/controlled-phone.tsx`. It replaces only the transport,
the clock and the phone's storage. Answer with a recorded reply from `test/exchanges/fixtures/`.

```tsx
const phone = controlledPhone(new Date(2026, 11, 21, 9, 0));
afterEach(() => phone.reset());

phone.answer('/api/agents', () => json(200, recorded.response.body));
await phone.start();
await phone.pass('1 second'); // the dial is accepted, and live updates run

const refresh = phone.hold('/api/agents'); // later requests wait
await phone.event('agent:status'); // a live event makes the app load the agents again
await act(() => refresh.asked); // the request was sent
await refresh.release(() => json(503, {})); // it ends now, however late

await phone.disconnect(); // the live connection drops, and later requests fail to reach the server
await phone.pass('5 seconds'); // the repeats run out, with no real wait
await phone.restart({ keep: (key) => !key.endsWith('/agents') }); // lose one saved copy, keep the rest
```

- For a late reply, set a new `answer` after `hold`: the held request stays held while later ones get the new answer.
- Restart with `restart`, or `stop` then `start`, never `cleanup()` then `renderApp()`. Unmounting leaves the app's
  services and requests running for 500 ms, and `renderApp` drops the timer that ends them. `stop` waits that out
  and fails when a request or a timer is left.
- `test/mobile/recovery.test.tsx` shows each control in use.

## Negative assertions about asynchronous effects

A test that asserts an effect did **not** happen (no prompt opened, no request sent, a counter still at zero)
passes just as well when its observer cannot see the effect at all. Before trusting the zero, prove that the
same observer, in the same setup, reports the effect when it does happen:

- **A matching positive case**: a sibling test that uses the same observer and setup and expects the effect, such as
  "raises one prompt" next to "raises none".
- **A temporary fault**: when no positive case shares the setup and the mutation report does not cover the line,
  break the code so the forbidden effect happens, in the disposable worktree of
  [references/coverage-gaps.md](references/coverage-gaps.md) with your test copied in, never in your checkout. Run the
  focused test and see it fail. Say in the PR's Verification what you broke and how the test failed.

Common reasons an observer cannot fire: the layer or scope that runs the effect is closed before the assertion
(the effect is forked into a scope that ended with a forked fiber), or the assertion runs before the forked effect
gets a turn (add `Effect.yieldNow`).

Example: in `src/client/workspaces.test.ts`, "tells a 503 from the credential check as a server problem and
raises none" first provided the client inside a forked fiber. Its prompt counter stayed at zero even when the
code signalled on every error, because the client's scope closed with that fiber before the prompt could open.
The corrected test provides the client around the whole observation and yields before counting. Changing
`readSignedIn` in `src/client/call.ts` to signal on every error now fails it with `expected 1 to be +0`.

## Anti-patterns

- Running tests before `/code-check` is green.
- Using `just test` (whole suite) when the change is internal to one module.
- Reporting a run that matched no test as a pass.
- Trusting a zero count from an observer that was never seen to fire.
- Running `vitest` or `pnpm test` directly instead of `just test` or `just test-mobile`.
- Skipping tests on a behavior change (docs/comments-only is the only acceptable skip).

## Pre-approved commands

Runnable without user permission: `just test` with any paths or filters.

## Next Steps

After tests pass: run `/code-rules-check` on the changeset, then review and commit.
