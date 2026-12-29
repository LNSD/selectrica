---
name: android-test
description: Run a Maestro journey on this worktree's Android target, read its evidence, and tell an app failure from a broken setup by its exit outcome (assertion, crash, timeout, stale build, missing target or tool). Use to verify device behavior, when code-test or mobile-loop leaves device behavior unverified, when android-test fails, or to repeat a run as a reviewer. Needs the Android shell, a target and a build (android-target, android-build)
allowed-tools: Bash(nix develop .#android -c just test-device*) Bash(nix develop .#android -c just android-test*) Bash(rm -rf .android-target/run/tests)
---

# Android Test

A journey is a [Maestro](https://maestro.dev) flow in `test/android/`. It drives the installed app as a user would
and asserts what is on the screen. `home` cold-launches the app and checks that it opens on setup; `catalogue` opens
the design system's catalogue through About and screenshots each section, in three flows that run one after another,
and needs a build with the catalogue (`/android-loop --flow catalogue` makes one); `catalogue-themes`
shows its Foundations in every theme and mode, on the same build. On this worktree's emulator, these journeys clear the app's data after verifying
the installed APK so they start at setup. On a physical test device they preserve data and require setup to
be visible already. A concurrent install or journey on the same serial fails with infrastructure status 8.

Keep the journey command's log under `.android-target/run/`. A stale build can leave only the refusal
in that log. For a missing UI dump, report `dump not found` and inspect the same run's
`last-screen.png` and `maestro.log` if present. On the selected target, limit a live logcat snapshot to the last 100
lines and give both logcat and UI Automator dumps a ten-second timeout.

## Run the Vitest device project

In the Android shell, `just test-device` runs the self-hosted scenarios and the Maestro flows on one emulator.
Vitest builds or reuses the debug APK, leases the emulator, starts Metro, installs the app and releases the
resources at the end. Use `just test-device --scenario home`, `--scenario catalogue-light`,
`--scenario catalogue-dark` or `--scenario catalogue-themes` for one Maestro case. Only the self-hosted files need a container runtime.
Use `--tags-filter functional` for all functional checks or `--tags-filter catalogue` for the three of the catalogue.
Use `/code-test` for the cumulative tiers across projects.
The Maestro reports and screenshots live under the run's `maestro/` directory in `.android-target/run/self-hosted/`.
Use the standalone journey below for release builds, physical devices or an offline run.

## Run a journey

Build with `/android-build` first. A journey uses this worktree's target when it has one, and leaves it running.
Otherwise it leases an emulator, boots it, and stops it when it ends, pass or fail. Start one yourself with
`/android-target` only to keep it between runs.

```bash
nix develop .#android -c just android-test                        # the home journey, release build
nix develop .#android -c just android-test home release offline   # the same with no network (emulator only)
```

`android-test [flow] [mode] [network]` runs on that one target and on nothing else. Before the
journey it installs the build of the current source and reads the APK back from the device to check that it holds
that exact build. `offline` turns off Wi-Fi and mobile data on this worktree's emulator and back on afterwards; it
refuses a physical device. `ANDROID_TEST_TIMEOUT` (seconds, default 300) bounds each flow of the journey.

## A journey may wait

A journey can wait twice: for an emulator when the host runs its limit, and for its turn while an `android-profile` or
`android-trace` anywhere on the host has it alone. It prints what it waits for. Do not start it again. Each wait ends
after `ANDROID_WAIT_LIMIT` seconds (default 1800) with `no-target`, and `ANDROID_TEST_TIMEOUT` does not count it.

The daemon ends a journey, and says why, before its emulator can go to anyone else: when `android-stop` runs in the
worktree, when the emulator exits, or when the command that holds the lease is killed. That run says
`"interrupted": true` or `infrastructure`: it is no result.

## Wait on the command, not on a timer

A journey usually takes a minute or two, and at most `ANDROID_TEST_TIMEOUT` plus the install. `test-device` starts a server and Metro and usually takes several minutes. A journey refuses a stale build with `stale-build` within seconds. Run it in the foreground when it fits the tool's time limit, or as a tracked background command that tells you when it exits, and read its exit status and output then. Never start it untracked, sleep a fixed time and then read a log: a refusal comes within seconds, and the sleep wastes the rest.

Finish editing and commit before `/android-build`: after the build, a commit, a new release tag, a first edit to any
tracked file or an edit that can change the app (see `/android-build`) makes the standalone journey refuse with
`stale-build` until you rebuild.

## Read the outcome

The exit status names what went wrong, so a broken setup never reads as a failing app, nor as a pass. Report the
outcome by name; only `pass`, `assertion` and `crash` say anything about the app.

| Status | Outcome | Meaning | Next step |
|---|---|---|---|
| 0 | `pass` | The journey passed on the build of this source | Report verified, with the build revision |
| 1 | `assertion` | The app ran, but the screen was not what the journey expects | An app result: read `last-screen.png` and the Maestro log |
| 2 | `usage` | No such journey, or a bad argument | Fix the command |
| 3 | `no-target` | No target could be obtained: the wait limit passed, the boot failed, the emulator has no lease or the daemon is out of reach. Also a target that is offline or goes away mid-journey | Read the line above it, then `just android-diagnostics` (`/android-target`) |
| 4 | `stale-build` | No build, a build of another version or from before an edit that can change the app (see `/android-build`), or a different APK on the device | Rebuild with `/android-build` |
| 5 | `crash` | The app crashed or exited during the journey | An app result: read `logcat.txt` |
| 6 | `timeout` | The journey did not finish in time | Read `last-screen.png`, then report it as unverified |
| 7 | `missing-tool` | Not in the Android shell, or a tool is missing | Run `android-doctor` (`/android-target`) |
| 8 | `infrastructure` | Install, ADB or Maestro failed | Read the log; report it as unverified, not failed |

Only Maestro failing to reach the device is retried, once. An assertion, a crash or a timeout is never retried.

Other devices on the host do not affect a journey on an emulator. On a physical device, Maestro cannot start while any
other device is offline, as an emulator is while it boots. The journey waits up to 60 seconds for that to pass, and says
so. If the device stays offline, the journey ends as `infrastructure`.

## Evidence

Each run leaves its evidence in a new directory under `.android-target/run/tests/`, whatever the outcome:

- `summary.json`: journey, outcome, target, build revision, fingerprint and digest, start time and elapsed seconds, whether it was
  interrupted, its automatic retries, and the `requestId` and `leaseId` that name it in the daemon's log (`/android-target`);
- Maestro's JUnit report, log and screenshots;
- `last-screen.png`: the screen as the run left it, also when the journey stopped early;
- `logcat.txt`: at most 500 of the app's own log lines since the run began, with credential-like values masked.

The directory stays on this machine and out of Git; remove old runs with `rm -rf .android-target/run/tests`. Read a
file before attaching it to an issue or pull request, and attach only what is safe for that audience.

## Repeat a run as a reviewer

Check out the same revision in a separate worktree, build there, then run the same `android-test`
command. Compare the `build` and `outcome` in the two `summary.json` files.

## Check against a self-hosted server

`test-device` runs the app on this worktree's emulator against a disposable Multica server on the same
machine. It checks setup and sign-in with a pasted token, the sign-in prompt after a refused
credential, `GET /api/config` from the server's default build, the workspace list end to end, and the loading,
refreshing and failed-refresh states on screen. It is the functional device check that the functional and acceptance tiers use.

```bash
nix develop .#android -c just test-device
```

The suite gets its emulator in Vitest's global setup (`test/device/device.setup.ts`), by the same rule as a journey, and
returns it in the teardown. A file filter that matches no file boots nothing. Ctrl-C or a killed Vitest skips the teardown;
the daemon then stops the emulator within seconds. Use the test launcher in `test/device/run.ts` through `just test-device`. It gives Vitest the process group
that the daemon ends with the lease.

Each self-hosted file starts the upper bound of `multica-releases.json` with a fresh test account.
An explicit `DOCKER_HOST` takes precedence. Outside CI, the framework reuses a responsive local Docker socket.
Otherwise it serves Podman from the dev shell.
The journey names that server in setup and signs in by pasting the account's token, then
withdraws the token on the server to check the sign-in prompt. The tree cannot be read while something moves, so
it stills the device's animations for the run and restores them after, and its Metro serves the app with
`EXPO_PUBLIC_STILL_BUSY_RING=1`, which holds the busy ring still. It stops the server and Metro
when it ends. It never runs in CI.

Each run leaves its evidence in a new directory under `.android-target/run/self-hosted/`: a screenshot for each
step, the server's config reply, `scenarios.json` (see [Run one scenario](#run-one-scenario)) and a `summary.json` with
the run's `requestId` and `leaseId`, and `"emulator": "returned"` once the emulator was given back. None holds the token.

A failed step ends the run fast. The steps after it depend on its screen, so they are reported as skipped and not run
to their own timeouts. Cleanup still runs. The failure message ends with its kind and the evidence directory:

- `device failure`: UIAutomator could not read the screen, for example `ERROR: could not get idle state.` or no tree
  returned. A failed dump is retried 3 times, a second apart, and the message gives UIAutomator's own error, the
  attempts and the time they took. The cause is the device or a screen
  that never settles, such as a busy ring that keeps turning: read `failure-screen.png` before calling it either.
- `prerequisite failure`: the app did not get to where the scenario starts, so the scenario itself was not judged.
- `timeout failure`: the scenario ran out of its whole budget; the message has no evidence line, `failure.json` does.
- `app failure`: the tree was read but the text never appeared, or an assertion failed. This is an app result, as
  before: a text gets its full wait, and retrying a dump never shortens it.

The first failed step also leaves `failure.json` (the step, the kind, the message and the timing of each step and
wait so far), `failure-dump.xml` (the last UIAutomator dump, or the dump command's error output),
`failure-screen.png` and `failure-logcat.txt` (the app's log, or the last 1000 device log lines if the app is not
running). The log is not masked: read it before attaching any of it.

## Run one scenario

The standard journey is a list of scenarios, each with an ID. After a late failure, or for a recheck of one behaviour,
run that scenario alone. `--scenario ID` comes first; other Vitest flags may follow.

```bash
nix develop .#android -c just test-device --scenario switch-workspace
```

| ID | Starts from |
|---|---|
| `token-format` | a fresh install |
| `sign-in` | the token form |
| `refused-credential`, `reopen-dated`, `no-workspace`, `workspace-list` | signed in, with no workspace |
| `server-config` | the server alone |
| `agents-refresh`, `old-replies`, `back`, `logo`, `switch-workspace`, `scroll-frames`, `failed-refresh` | signed in, with one workspace |
| `logo-offline`, `logo-signed-out` | signed in, with one workspace that has a logo |

A selected run gets a fresh server, account and app like any other. It then does only what brings the app to the
scenario's start, without the earlier scenarios' assertions, and cleans up the same way. An unknown or empty ID exits 2
before anything boots and lists the IDs. A `-t` pattern that matches nothing fails only after the emulator has booted.

**One scenario is never the full journey.** A partial run says so on its last lines and in `scenarios.json`. It does
not satisfy either device tier. To cover both, run the command without a selection for those. `scenarios.json` holds:

- `run`: `full` when every scenario of the file was selected, else `partial`. It says what was selected, not that it
  passed: read each `outcome`.
- `selected`: how many scenarios were selected.
- `setup`: whether the server, Metro and the app came up. When `failed`, no scenario ran.
- `scenarios`: each `id`, `title` and `outcome`, with `seconds`, prerequisites included, and `screenshots` for one that
  ran. The outcomes are `passed`, `assertion-failed`, `prerequisite-failed`, `device-failed`, `timed-out` and
  `skipped`, which has a `reason`: not selected, the setup failed, or an earlier scenario failed.
- `teardown`: `done` or the error for the animations, the ports, Metro and the server. An error fails the run.

## Check native input

`test/device/native-input.test.ts` checks what the host tests of sign-in and of trying again cannot: a paste from
Android's clipboard, both error lines of the code field above the real number pad on a phone 360 units wide, upright
and on its side, and two taps on one spot of **Try again**. Its steps depend on each other, so select the whole file.
`bounds.json` in its evidence holds what it measured. The unfiltered command runs it after the standard journey.

## Reuse a device scenario

Check the maintained journeys and the issue's attachments before writing a probe. Independently
review and run the scenario on the requested revision. Record which checks need Android and which
a deterministic screen or service test can settle. Distinguish one-time device validation from
checks due on every affected revision. Keep explicit gates and real-time requirements. Reuse earlier
observations only when the verification plan permits it.

For a new scenario, put a uniquely named Vitest file directly in `test/device/`. Use the shared
helpers instead of rebuilding a driver or starting another emulator. For example, save this as
`test/device/token-entry.test.ts` to check the token form before entering any credentials.

```ts
import { it } from 'vitest';
import { keep, tap, waitForText } from './screen';
import { openSignIn, selfHosted, stepTimeout } from './self-hosted';

const step = selfHosted();

it(
  'the sign-in screen shows the token field after choosing token sign-in',
  step(async ({ serverAddress }) => {
    //* Given
    await openSignIn(serverAddress);

    //* When
    await tap('Access token');

    //* Then
    await waitForText('Personal access token');
    keep('token-entry');
  }),
  stepTimeout,
);
```

Select the whole file. A later step can depend on an earlier screen, unless it says where
it starts: `step({ needs: 'workspace' }, async (session) => { ... })` first brings the app there. The places are
`token-form`, `signed-in`, `workspace` and `logo`, in `test/device/self-hosted.ts`; a step that moves the app on to one says
`leaves`. Begin a test's name with `<id>: `, a literal, to make it selectable with `--scenario`.
Never end an ID in a word such as `token` or `password`: `just evidence` takes `token: ...` for a secret and refuses it.

```bash
nix develop .#android -c just test-device test/device/token-entry.test.ts
```

Register `selfHosted()` once per file. Each file gets a fresh server, account, Metro and app state.
Files run sequentially on one emulator. The unfiltered command includes all device test files.
Run the standard journey alone with `test/device/self-hosted.test.ts` as the filter when a
temporary probe is present. A custom run does not replace a required standard journey.

- The step receives the server, its device address, the account credential `signIn`, a disposable
  `token` and `whilePaused`. Use `whilePaused(async () => { ... })` to hold requests while checking
  a loading state. It resumes the server even when the check fails. Use `server.stopDatabase()`
  only for a terminal failure scenario.
- Import screen actions from `./screen`. Use `waitForText` for visible text, `readTree` for other
  assertions, `tap` for a label or accessibility name, `typeText` for simple input, `launch` for
  a cold start and `waitForDate` for the date of a list that is not current. `tap` closes the keyboard first.
- `keep` takes a screenshot. Use distinct safe names. Each extra file writes under its own name
  in the run directory. Read `timings.json` for step and nested wait durations. Adding waits to
  their enclosing step counts the same time twice.

Before a disposable checkout goes away, preserve a reusable probe as a versioned attachment on
the existing issue with the tested revisions, prerequisites, command and expected observations.
Inspect code before replay. Strip secrets, private data and machine paths before sharing. Never
attach raw dumps, logs or credentials. When the same behavior needs another round, Tester flags it
for Coverage Reviewer to record existing coverage or select the lowest sufficient regression test.
Builder adds accepted coverage in the current change. Keep maintained scenarios in the repository.
