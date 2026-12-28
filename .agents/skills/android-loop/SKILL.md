---
name: android-loop
description: Run the whole Android check in one command, the gates, both test suites, the target, the build and a Maestro journey, once or on every save, and read its summary. Use to check a change on a device, to validate a release candidate, to replay a result as a reviewer, or to set up the opt-in Android CI job. The single steps are in android-target, android-build, android-test and android-profile
allowed-tools: Bash(nix develop .#android -c just android-loop*) Bash(nix develop .#android -c just release-regression)
---

# Android Loop

Keep the `--once` console log under `.android-target/run/` alongside the loop evidence. If the pass
exits before producing a journey summary, identify the first failed gate in that pass's log.
An earlier journey's summary cannot explain a gate failure.

## Run the loop

The code-test skill's `scripts/android-loop.ts` runs the Effect framework in `packages/android-runner`.
A pass records the first failure and skips dependent steps. Interrupting a pass terminates its command group,
restores any catalogue appearance change and releases only the target this loop started, unless kept.

`android-loop` composes the steps of `/android-target`, `/android-build` and `/android-test` into one command,
for a person editing or an agent checking a fix:

```bash
nix develop .#android -c just android-loop --once                       # one bounded pass, then exit
nix develop .#android -c just android-loop                              # again on every save; Ctrl-C stops
nix develop .#android -c just android-loop --once --serial <serial>     # on a physical test device
nix develop .#android -c just android-loop --once --flow catalogue      # the catalogue in light and dark
```

The loop's build sets `EXPO_PUBLIC_CATALOGUE=1`, so its release APK opens the design system's catalogue from About, and `EXPO_PUBLIC_TRACE=1`, so it writes the trace that [Read the app's trace](#read-the-apps-trace) describes; a store build, made without them, has neither. `--flow catalogue` runs the journey twice, setting the
target with `android-appearance` before each pass: light, then dark, then the
default again. Each pass leaves its screenshots, named after it, in its own evidence directory, which the summary
names on that pass's `android-test` step; a failed restore of the defaults is listed under the checks not run.

A pass requires the same five host checks as `mobile-loop --once`. It reuses matching passes and
runs missing checks in order. When a journey is due, go straight to this command. A separate
`mobile-loop --once` first would cover the same prerequisites. See `/code-test` for reuse across
worktrees. The summary marks each reused step `reused` and gives its original revision and time
in `detail`. Use `--recheck` to repeat all host prerequisites when their evidence is challenged.
The requested journey and profile always run once the prerequisites pass.

For a new emulator it builds or reuses
the APK before requesting a slot. For a selected target or an explicit serial it checks the target first
to choose the right ABI. It then runs the journey with
`android-test`, which installs and launches it. A step runs only when every step before it passed; nothing is
retried beyond `android-test`'s single reconnect. A save during a pass stops it at its next step as
`superseded` and starts a new one, on the same target. A target that is already selected and ready is reused
and left as it was; an emulator the loop booted is stopped when it exits, unless `--keep-target`. A requested
`--serial` that is not attached fails the pass: the native run is never skipped as if it passed.
`--mode debug` builds the debug APK, which needs Metro (`/android-build`). The build compiles `x86_64` for the
emulator and `arm64-v8a` for a physical device, and a record of another ABI is rebuilt.

`just test-device` prepares its own debug build and Metro.
The loop's debug journey needs Metro: set `adb reverse tcp:8081 tcp:$RCT_METRO_PORT` and start Metro on `RCT_METRO_PORT` first, as `/android-build` says. Stop that Metro before `just test-device`, which starts its own on the same port. Skip `--profile` there: a debug APK loads its JavaScript from Metro, so its
launch times say nothing about the app. Build release only when the task reports launch times or verifies the
release APK.

## Wait on the command, not on a timer

A `--once` pass usually takes several minutes, and up to the bounds below: 10 minutes per gate (five gates), 5 per emulator boot attempt (`ANDROID_BOOT_TIMEOUT`, one retry, and one more boot when the baseline AVD is built), 30 for the build, 10 for the profile, plus the journey. Without `--once` the loop never exits; use it only when a person is watching. Run it in the foreground when it fits the tool's time limit, or as a tracked background command that tells you when it exits, and read its exit status and output then. A pass can also wait in line for an emulator, and its journey or profile for a turn on the host, each up to `ANDROID_WAIT_LIMIT` (default 30 minutes). It prints what it waits for, and the bounds above do not count it. Never start it untracked, sleep a fixed time and then read a log: the pass can fail at any step, and the sleep wastes the rest.

Finish editing and commit before a `--once` pass. A pass builds from the tree as it is. A commit, a new release tag, a first edit to any tracked file or an edit that can change the app (see `/android-build`) during the pass makes its build stale, so the journey then fails with `stale-build`.

## Pick the tier

`AGENTS.md` sets the three check tiers. This loop serves the functional and acceptance tiers:

- Functional, every return after the first device pass: review existing evidence first. For an outstanding
  journey use `--once` with `--flow` on one build. Check by hand on that build only the screens the diff touches.
- Acceptance, once per pull request and again only when shared code changed widely: one `--once` pass,
  then check each theme and landscape on the same build. Verify the app opens on the expected screen.
  Omit `--profile` even for a release APK. A skipped profile leaves no gap in PR coverage.

Use `just evidence review` and `just evidence compare` through `/code-test` before carrying a criterion
forward. Cite the tested revision. An app change can affect a device journey through another screen.

## Release regression validation

On a quiet host, check out the clean release candidate and run:

```bash
nix develop .#android -c just release-regression
```

This completes automated acceptance, checks the Android bundle size budget, then runs the home journey and `--profile` on a
software-rendered emulator with a release APK. Keep the acceptance results, bundle size, loop summary and launch
report together for that revision. Confirm manual acceptance coverage too. If the host was overloaded,
record the result as inconclusive and hold the release for a valid measurement. Follow
`/android-profile` for diagnosis. Outside release validation, use `--profile` only when the issue directly
requires cold-launch measurements.

## When a device check fails

Keep the first log and inspect the first mismatch. Do not write scripts to repeat launches or rerun a
whole journey to see whether a failure goes away.

- **Infrastructure failure.** Diagnose the cause before retrying. Allow one retry in total. Check the
  launcher and journey logs first. Automatic boot recovery or a Maestro reconnect uses that retry. A command that
  repeated a step says `automatic retries: N` when it ends. Waiting in line for an emulator is no retry.
- **Assertion failure.** Compare only the failing scenario once on the pinned base. Release the head
  target first. Use a disposable worktree, a matching build and the same starting state and inputs.
  A different failure or a missing prerequisite leaves the comparison inconclusive.
- **Incidental observation outside the diff and acceptance checks.** Record what happened and continue
  the required checks. If the change could explain it, use the focused comparison above. Report an
  unrelated defect separately.
- **Launch timing.** Follow `/android-profile` for budget failures and comparisons.

Limit recovery, diagnosis, retries and base comparisons after failure to **20 minutes total**. Carry
elapsed time and attempts across runs and handoffs. Bound each command by the time left. At either
limit, release your target and report the blocker, attempts, elapsed time, outstanding checks and
smallest next step. Include the full revisions, command, expected and actual results and sanitized
evidence for any comparison. A failed required check still blocks merge when it also fails on base.

## Read the summary

Each pass writes a summary to `.android-target/loop/` as `<time>-<revision>.json`, and copies it to
`latest.json`: the status (`passed`, `failed`, `superseded` or `interrupted`), the revision, whether the tree
was dirty, the source fingerprint, the journey, the build mode, the target and whether the loop owns it (absent when no target was acquired), every
step with its outcome (`passed`, `failed`, `reused` or `timeout`), duration and exit code, the first failure,
the checks it did not run and why, and the paths of the APK and its build record (only when this pass built or
reused them), the journey's evidence directory and, with `--profile`, the launch report. The loop exits with
the first failing step's status: the `/android-test` table for the journey, 3 when no target could be
acquired, 130 on Ctrl-C. An `interrupted` pass, or one left `running` by Ctrl-C, is no result: a step that
failed with it was stopped by the signal. The gates, the build and the profile are bounded at 10, 30 and 10
minutes. `runId` names the pass and every command in it in the daemon's log. A loop that was killed is marked
`interrupted` too, unless `just` was killed with it.

## Read the app's trace

The loop's build writes the app's spans and logs to the device's log, and `android-test` keeps those of the run
in the journey's evidence directory as `trace.jsonl`; its `summary.json` says whether the build had the trace in
(`build.trace`). The device holds the records only in its log, which Android bounds. Each line is one JSON
record:

- A span: `type` `span`, its `name` (`client GET /api/workspaces`, `live.connection`, `storage.get`,
  `secrets.set`, `setup.check`, `sign-in.check-code`, `session.renew`), `trace`, `span` and `parent` IDs,
  `start`, `durationMs`, and `outcome`: `ok`, `failed`, `interrupted` or `defect`. A failed span names its
  `failure`: the kind the user was told, such as `took-too-long`, or the error's tag. `attributes` holds plain
  values only, such as `storage.key` or `http.response.status_code`. A `live.connection` that ended on its own
  is `failed`, with why in `live.end`, such as `closed`, `took-too-long` or `signed-out`.
- What was wrong with a value from outside, in the `attributes` of the span that read it: `rejection` is the error
  behind the failure, such as `SchemaError`, `DecodeError` or `TransportError`. For a `SchemaError`,
  `rejection.places` names up to five places as `$.user.id:MissingKey` and `rejection.count` says how many there were;
  `*` stands for a key the schema does not declare. A list read in part is `ok`, with `client.entries` and
  `client.unreadable-entries`.
- A log: `type` `log`, `at`, `level`, `message`, the `span` it was written in, its `attributes`, such as
  `operation`, and for a logged failure the `outcome` and `failure` a span has.
- A `cause` beside `failure` is the name of the error the failure was made from.

Lines are in the order operations ended, so a span follows its children. Start from the last failed span and
follow `parent` up:

```bash
jq -c 'select(.outcome != "ok" and .outcome != null)' <evidence>/trace.jsonl
jq -r 'select(.type == "span") | "\(.durationMs)\t\(.name)"' <evidence>/trace.jsonl | sort -rn | head
```

No record holds a credential, an emailed code, a reply body, a server's address or an ID the server issued.

## Report and replay a result

Builder, Tester and Verifier use the same command. Report the summary's `status`, `revision`, `target` and failing
step; a pass that failed at `android-target` says nothing about the app. Read the journey's evidence
directory before quoting it: it stays local.

To replay a result, check out its revision in another worktree and run `android-loop --once` there; each
worktree has its own emulator, ports and summaries, so two can run at once. Without a device, SDK or KVM,
`mobile-loop` stays the fast loop.

## Android loop in CI

Every pull request is checked with no Android SDK or device: the `check` workflow runs the gates, the `test`
workflow runs both test suites and the bundle, and the `docs` workflow checks the documents. The `ci` workflow
only installs the dependencies, so its pass says nothing about the code. The `android` workflow runs `android-loop --once` and is
opt-in: a maintainer starts it from the Actions tab (`workflow_dispatch`), and it never runs on a pull request, so code from a fork never
reaches the host. It needs a self-hosted runner labelled `self-hosted, linux, x64, kvm`, on a host the
maintainer trusts with the repository's code, with Nix, `/dev/kvm` access for the runner's user and 20 GB
free. The job is limited to 60 minutes; the loop stops its emulator, and a last step runs `android-stop` also
when the job fails or is cancelled. It keeps only the loop and journey summaries, as an artifact for 14 days:
logcat, screenshots and Maestro output stay on the runner, under `.android-target/` in its work directory.
Without such a runner, `nix develop .#android -c just android-loop --once` on a machine with KVM is the same
check.
