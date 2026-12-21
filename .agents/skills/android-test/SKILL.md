---
name: android-test
description: Run a Maestro journey on this worktree's Android target, read its evidence, and tell an app failure from a broken setup by its exit outcome (assertion, crash, timeout, stale build, missing target or tool). Use to verify device behavior, when code-test or mobile-loop leaves device behavior unverified, when android-test fails, or to repeat a run as a reviewer. Needs the Android shell, a target and a build (android-target, android-build)
allowed-tools: Bash(nix develop .#android -c just android-test*) Bash(nix develop .#android -c just android-self-hosted*) Bash(rm -rf .android-target/run/tests)
---

# Android Test

A journey is a [Maestro](https://maestro.dev) flow in `test/android/`. It drives the installed app as a user would
and asserts what is on the screen. `home` cold-launches the app and checks that it opens on setup; `catalogue` opens
the design system's catalogue through About and screenshots each section, and needs a build with the catalogue
(`/android-loop --flow catalogue` makes one). Journeys are added as screens gain controls. They keep the app's data:
no step clears it.

Keep the journey command's log under `.android-target/run/`. A stale build can leave only the refusal
in that log. For a missing UI dump, report `dump not found` and inspect the same run's
`last-screen.png` and `maestro.log` if present. On the selected target, limit a live logcat snapshot to the last 100
lines and give both logcat and UI Automator dumps a ten-second timeout.

## Run a journey

Start a target with `/android-target` and build with `/android-build` first.

```bash
nix develop .#android -c just android-test                        # the home journey, release build
nix develop .#android -c just android-test home release offline   # the same with no network (emulator only)
```

`android-test [flow] [mode] [network]` runs on the target `android-start` selected and on nothing else. Before the
journey it installs the build of the current source and reads the APK back from the device to check that it holds
that exact build. `offline` turns off Wi-Fi and mobile data on this worktree's emulator and back on afterwards; it
refuses a physical device. `ANDROID_TEST_TIMEOUT` (seconds, default 300) bounds the journey.

## Wait on the command, not on a timer

A journey usually takes a minute or two, and at most `ANDROID_TEST_TIMEOUT` plus the install. `android-self-hosted` starts a server and Metro and usually takes several minutes. A journey refuses a stale build with `stale-build` within seconds. `android-self-hosted` checks the build only after the server and Metro are up, and refuses with the `android-install` message `… not from this source; run: just android-build debug` (exit 1). Run it in the foreground when it fits the tool's time limit, or as a tracked background command that tells you when it exits, and read its exit status and output then. Never start it untracked, sleep a fixed time and then read a log: a refusal comes within seconds, and the sleep wastes the rest.

Finish editing source before `/android-build`: an edit that can change the app after the build (see `/android-build`)
makes every journey run here refuse with `stale-build`, and `android-self-hosted` refuse, until you rebuild.

## Read the outcome

The exit status names what went wrong, so a broken setup never reads as a failing app, nor as a pass. Report the
outcome by name; only `pass`, `assertion` and `crash` say anything about the app.

| Status | Outcome | Meaning | Next step |
|---|---|---|---|
| 0 | `pass` | The journey passed on the build of this source | Report verified, with the build revision |
| 1 | `assertion` | The app ran, but the screen was not what the journey expects | An app result: read `last-screen.png` and the Maestro log |
| 2 | `usage` | No such journey, or a bad argument | Fix the command |
| 3 | `no-target` | No target selected, or it is absent, unauthorized or offline, also when it goes away mid-journey | `/android-target`: status, then start |
| 4 | `stale-build` | No build, a build before an edit that can change the app (see `/android-build`), or a different APK on the device | Rebuild with `/android-build` |
| 5 | `crash` | The app crashed or exited during the journey | An app result: read `logcat.txt` |
| 6 | `timeout` | The journey did not finish in time | Read `last-screen.png`, then report it as unverified |
| 7 | `missing-tool` | Not in the Android shell, or a tool is missing | Run `android-doctor` (`/android-target`) |
| 8 | `infrastructure` | Install, ADB or Maestro failed | Read the log; report it as unverified, not failed |

Only Maestro failing to reach the device is retried, once. An assertion, a crash or a timeout is never retried.

## Evidence

Each run leaves its evidence in a new directory under `.android-target/run/tests/`, whatever the outcome:

- `summary.json`: journey, outcome, target, build revision, fingerprint and digest, start time and elapsed seconds;
- Maestro's JUnit report, log and screenshots;
- `last-screen.png`: the screen as the run left it, also when the journey stopped early;
- `logcat.txt`: at most 500 of the app's own log lines since the run began, with credential-like values masked.

The directory stays on this machine and out of Git; remove old runs with `rm -rf .android-target/run/tests`. Read a
file before attaching it to an issue or pull request, and attach only what is safe for that audience.

## Repeat a run as a reviewer

Check out the same revision in a separate worktree, start a target and build there, then run the same `android-test`
command. Compare the `build` and `outcome` in the two `summary.json` files.

## Check against a self-hosted server

`android-self-hosted` runs the app on this worktree's emulator against a disposable Multica server on the same
machine, with TalkBack off. It checks setup and sign-in with a pasted token, the sign-in prompt after a refused
credential, `GET /api/config` from the server's default build, the workspace list end to end, and the loading,
refreshing and failed-refresh states on screen. It is the functional device check that tiers 1 and 2 use.

```bash
nix develop .#android -c just android-start
nix develop .#android -c just android-build debug
nix develop .#android -c just android-self-hosted
```

It uses `DOCKER_HOST`, or serves Podman from the dev shell for the run, then starts the upper bound of `multica-releases.json` with a fresh test account, and Metro.
The journey names that server in setup and signs in by pasting the account's token, at the largest text size, then
withdraws the token on the server to check the sign-in prompt. It stills the device's animations for the run, since
the tree cannot be read while the busy ring turns, and restores them after. It stops the server, Metro and TalkBack
when it ends. It never runs in CI.

The spoken checks are opt-in: `nix develop .#android -c just android-self-hosted-spoken` runs the same journey with
TalkBack on and also checks that it speaks the loading, refreshing and failure states. It needs the emulator, not a
physical device: it edits TalkBack's settings from the emulator's root shell. Run it for a change to announcements, live regions or accessibility roles, or when the issue asks for
it. A failure of the spoken checks alone does not block a delivery that did not ask for them and is no reason to
rerun the full pass: report it with a link to the issue that tracks it.

Each run leaves its evidence in a new directory under `.android-target/run/self-hosted/`: a screenshot for each
step, the server's config reply, and in a spoken run the utterances TalkBack spoke for each step. Neither holds the token.

A failed step ends the run fast. The steps after it depend on its screen, so they are reported as skipped and not run
to their own timeouts. Cleanup still runs. The failure message ends with its kind and the evidence directory:

- `device failure`: UIAutomator could not read the screen, for example `ERROR: could not get idle state.` or no tree
  returned. A failed dump is retried 3 times, a second apart, and the message gives UIAutomator's own error, the
  attempts and the time they took. The cause is the device or a screen
  that never settles, such as a busy ring that keeps turning: read `failure-screen.png` before calling it either.
- `app failure`: the tree was read but the text never appeared, or an assertion failed. This is an app result, as
  before: a text gets its full wait, and retrying a dump never shortens it.

The first failed step also leaves `failure.json` (the step, the kind, the message and the timing of each step and
wait so far), `failure-dump.xml` (the last accessibility dump, or the dump command's error output),
`failure-screen.png` and `failure-logcat.txt` (the app's log, or the last 1000 device log lines if the app is not
running). The log is not masked: read it before attaching any of it.
