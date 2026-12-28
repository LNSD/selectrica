---
name: android-profile
description: Time the Android app's cold launch over repeated runs against its budget, compare two revisions, check the bundle size budget and record a Perfetto trace of a slow launch. Use for pre-release validation or work that directly requires performance measurements. Needs the Android shell, a target and the current build installed (android-target, android-build)
allowed-tools: Bash(nix develop .#android -c just android-profile*) Bash(nix develop .#android -c just android-trace*) Bash(nix develop -c just android-profile-compare*) Bash(nix develop -c just check-bundle-size*)
---

# Android Profile

Run both budgets during pre-release regression validation through `/android-loop`. During development,
measure only what the issue directly requires. For example, a bundle reduction needs the size check
alone. Skip profiling, traces and performance comparisons for routine changes.

Profiling needs the Android shell and the build of the current source. It uses this worktree's target when it has one,
with that build installed through `/android-build`, and leaves it running. Otherwise it leases an emulator, installs the
build, and stops the emulator when it ends.

`android-profile` and `android-trace` have the host to themselves: no other boot, journey or timing that goes through
the daemon runs meanwhile. They take their turn in the order they were started, and say what they wait for. A turn lasts
at most 10 minutes; past it the daemon ends the command (exit 143), and no report is written. Builds, tests and
worktrees on older revisions are not held back, so the host is not guaranteed to be quiet.

```bash
nix develop .#android -c just android-profile               # release build, 10 timed launches after 1 warmup
nix develop .#android -c just android-profile release 20 2  # MODE RUNS WARMUP
nix develop .#android -c just android-trace                 # one Perfetto trace of a cold launch
nix develop -c just android-profile-compare BASE.json CANDIDATE.json  # two reports side by side
nix develop -c just check-bundle-size                       # the Android bundle against its budget
```

## Launch timing

`android-profile` cold-launches the app RUNS times and records the time to initial display that the activity
manager reports. It refuses when the installed APK is not the build of this source: rebuild and install. Its report,
in `.android-target/profile/`, names the device, renderer, OS, build mode, revision, workload, warmup, every raw sample
and the median. `requestId`, `leaseId` and `reservationId` name the run in the daemon's log, whose events hold the host's
pressure at the start and the end of the reservation (`/android-target`). A launch that reports no time is a `null`
sample, and makes the run fail as inconclusive.

- A report is a `measurement` only for a release build on a physical device; on an emulator or a debug build it is a
  `diagnostic`. Say which in any claim.

## When a launch exceeds the budget

Use only `android-profile` for cold-launch samples and `android-profile-compare` for comparisons.
Do not script extra launches, alternate APK installs in a loop or repeat a run until it passes.

Keep the failed report from `android-loop --profile` as the candidate. For a regression check, follow
the retry and time limits in `/android-loop`. Collect one matching report on the pinned base and
[compare the two reports](#compare-two-revisions). If either report lacks samples or the difference
is within the noise, report the comparison as inconclusive. A comparison cannot clear a failed budget
check. Reserve repeated reports for an explicit performance investigation or budget change.

## Budgets

Both budgets live in `perf-budgets.json` at the repository root. Changing it, or committing that change, gives the
source another version, so run `/android-build` and install again before `android-profile`, which otherwise refuses the
build.

| Budget | Key | Checked by | Fails when |
|---|---|---|---|
| Cold launch | `launch.medianMs`, for `launch.target`, `launch.renderer` and `launch.mode` | `android-profile` | the median of a conclusive run is over it |
| Android bundle | `androidBundleBytes` | `check-bundle-size`, in release regression validation and on release tags (`test` workflow, `bundle` job) | the Hermes bundle `expo export` writes for Android is larger |

- The launch budget holds for a **release build on an emulator** that renders in software (`launch.target` `emulator`,
  `launch.renderer` `software`, `launch.mode` `release`): no physical device runs in this loop. On any other target,
  renderer or mode `android-profile` prints that the budget was not checked and fails only for a missing sample. Start
  the target with `ANDROID_GPU=software` to have it checked on a host with a GPU. Release regression validation fails if the budget was skipped. The value sits above the spread of medians measured on
  the worktree emulator: on a shared host, five reports of one build had medians from 775.5 to 838 ms for a signed-in
  start, and five from 701 to 743.5 ms for a fresh install. A slower host can need a new measurement before it holds.
- The figure runs to the person's first screen, since the launch screen stays until that is drawn. It includes reading
  the session and the kept copy from the phone, so a signed-in start takes longer than a fresh install.
- A missing sample still fails the run as inconclusive, before the budget is read.
- The bundle budget leaves about 5% over the size when it was set. An oversized bundle blocks release
  until it shrinks or the budget is raised.

To change a budget, measure first: five `android-profile release 20 2` runs on the budget's target class for the
launch, or `check-bundle-size` for the bundle. Edit the value in `perf-budgets.json` in the pull request that needs
it, and say in that pull request why it is raised, with the measurements. The release PRD names the file and repeats
no value.

## Compare two revisions

Profile each revision with the same target, renderer, mode, runs and warmup, each from its own build, then pass both
reports to `android-profile-compare`. It refuses reports that differ in any of those or in the device, and fails as
inconclusive when either has a missing sample. It prints each median, its interquartile range and range, and the
difference beside the noise between runs, the larger interquartile range. It names no winner: the medians of one
build vary between reports by more than that range (see [Budgets](#budgets)), so a difference of that size needs
repeated reports on both sides.

## Trace a slow launch

`android-trace` records a bounded Perfetto trace of one cold launch and pulls it into `.android-target/profile/`;
open it in [ui.perfetto.dev](https://ui.perfetto.dev). Only the five newest traces are kept, and an interrupted
trace is stopped and deleted on the device.

## Frame timing

`just test-device` (`/android-test`) scrolls the workspace switcher after adding 40 workspaces, five flings down
and five up, and writes the slow and frozen frame counts from `dumpsys gfxinfo` to `frames.json` in its evidence
directory. It is report-only and a diagnostic: the journey runs a debug build bundled by Metro on the emulator.
