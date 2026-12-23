---
name: android-target
description: Enter the Android shell, diagnose the Android toolchain, and start, inspect or stop this worktree's Android target (headless emulator or physical device). Use before any Android build, install, journey or profile, when an Android command fails with a missing tool, SDK, KVM or ADB problem, or when asked which device or emulator a worktree uses. Building and installing are in android-build; journeys in android-test; launch timing in android-profile
allowed-tools: Bash(nix develop .#android -c just android-doctor) Bash(nix develop .#android -c just android-start*) Bash(nix develop .#android -c just android-status) Bash(nix develop .#android -c just android-stop) Bash(nix develop -c just android-diagnostics*) Bash(nix develop -c just android-logs*) Bash(nix develop .#android -c just android-trial*)
---

# Android Target

Every Android command runs in the opt-in Android shell, on Linux x86_64 only: prefix it with
`nix develop .#android -c`. The shell adds JDK 17, the Android SDK, emulator and system image, and the Maestro CLI;
the default `nix develop` shell has none of them. Entering it accepts the Android SDK license (see the README's
Android section): do so only when the task needs Android.

## Diagnose first

Before the first build in a worktree, and whenever an Android command fails, run:

```bash
nix develop .#android -c just android-doctor
```

It prints the resolved tools, versions, SDK paths and Java home, checks them against the checked-in React Native,
and diagnoses KVM access, hardware virtualization, disk space and ADB authorization, each with a remedy. It changes
nothing on the host. A missing emulator or device is reported, not failed: a build needs neither, and a physical
device needs no KVM. Follow the remedy it prints before retrying the failed command.

## Target lifecycle

Each worktree owns one target, so two worktrees can run side by side:

```bash
nix develop .#android -c just android-start           # boot this worktree's headless emulator
nix develop .#android -c just android-start <serial>  # or select an authorized physical test device
nix develop .#android -c just android-status          # ADB state and boot readiness
nix develop .#android -c just android-stop            # stop the emulator, or release the device
```

- The emulator needs KVM; a physical device does not. `ANDROID_BOOT_TIMEOUT` (seconds, default 300) bounds the
  wait per attempt. A failed boot is retried once. Both attempts count as one infrastructure retry.
- `ANDROID_GPU` picks the renderer; see [Choose the renderer](#choose-the-renderer).
- `android-start` boots a fresh copy of a clean baseline AVD, and the copy is deleted when the lease ends, by
  `android-stop` or in any other way: nothing installed or set on an emulator survives it. See
  [the baseline](#the-clean-baseline).
- `android-start` returns once the package manager answers, the network reaches this host and the launcher is in
  front with no dialog. On a timeout it names what was still missing.
- The host runs a limited number of emulators at once. When all are taken, `android-start` waits in line, says who
  holds them, and boots when its turn comes: do not start it again. Leave other worktrees' targets running.
- `ANDROID_WAIT_LIMIT` (seconds, default 1800) bounds that wait. Past it the command exits with **75** and names the
  holders. Nothing stays in line. Ctrl-C gives up the place, or the emulator that was booting.
- A command that repeated a step by itself ends with `automatic retries: N (boot 1, …)` on stderr. Count those as
  infrastructure retries. The steps are `daemon`, `port`, `boot`, `stop` and `maestro`.
- Select a physical device only when it is a test device you are authorized to use; never a user's own phone.
- Stop the target when the task is done. Stopping never stops the shared ADB server, never wipes a physical device
  and never touches another worktree's emulator.

## Choose the renderer

An emulator renders on the host's GPU where it can, and in software (SwiftShader) where it cannot. `ANDROID_GPU`
overrides that. A value not listed here is refused before the boot. A physical device ignores it.

| `ANDROID_GPU` | What the emulator gets |
|---|---|
| unset or `auto` | The host's GPU when a hardware GLX driver starts here, SwiftShader when none does |
| `host` | The host's GPU, tried without asking first |
| `software` | SwiftShader |

```bash
ANDROID_GPU=software nix develop .#android -c just android-start
```

- When the host's graphics fail, turn out to be software or leave the screen black, the second boot attempt uses
  SwiftShader. A black screen after a snapshot restore is the exception: the second attempt boots cold on the same
  renderer. Any other boot failure is retried with the same renderer and reported as before. An emulator that dies
  silently while it starts its renderer counts as a graphics failure.
- `android-start` prints the requested and the actual renderer, the adapter and the reason for a fallback.
  `android-status` repeats them from `.android-target/renderer.env`, and they are the `detail` of the `boot` and
  `execution` spans. The log of a failed first attempt stays in `.android-target/logs/emulator-first.log`.
- `android-doctor` says which one an emulator gets by default. The GPU needs an X display: with
  `DISPLAY` unset an emulator renders in software. Outside NixOS only Mesa's drivers are found. For another vendor's,
  set `__GLX_VENDOR_LIBRARY_NAME` and put its libraries on `LD_LIBRARY_PATH`; the check and the emulator then use them.
- A target keeps the renderer it started with. `android-loop` refuses one started with another `ANDROID_GPU`, an
  unset one counting as the default, and `android-status` does when `ANDROID_GPU` is set: stop it first.
- A launch time holds only for its renderer. `/android-profile` skips the launch budget, which belongs to software
  rendering, on any other one, and refuses to compare reports across renderers.

## The clean baseline

The baseline is one settled AVD with a saved boot snapshot, in `~/.cache/selectrica/avd-baseline/<renderer>/`, shared
by every worktree, with one for `host` and one for `software`. The daemon keeps it: it alone decides whether a start
builds, copies or does without, and it deletes each copy once its emulator is gone, also after a Ctrl-C, a killed
client or a crash of the daemon itself. A physical device has nothing to do with it.

The first `android-start` with a renderer builds its baseline under its own lease, which takes one extra boot. A start
rebuilds it when the SDK, the core count, the launch flags, the ADB key, or the GPU and its driver changed. A start in
another worktree waits for a build that is under way, one from before the daemon kept baselines included.

The last line of the start, also in `.android-target/logs/start.log`, says how the emulator booted:

- `is booted from the baseline snapshot`: the normal case.
- `is booted cold`, with the reason: slower, and just as clean. A missing snapshot is not rebuilt by itself. If the
  reason names the snapshot on every start, delete the baseline directory it prints and start again.

When a build fails, the start says so and boots a new AVD cold. Read `.android-target/logs/emulator-baseline.log`.

Every step is an event with its `leaseId`, so the log tells what a start did after it is over:

```bash
nix develop -c just android-logs events --lease <id>
```

| Event | Means |
|---|---|
| `baseline building` | No baseline fits; `reason` says that there is none, or names what changed |
| `waiting for the baseline` | Another worktree builds or copies it |
| `baseline published`, `baseline build failed` | How the build ended |
| `baseline copied` | This boot starts from a copy |
| `snapshot not used`, `avd without a baseline` | This boot is a cold one, with the reason |
| `emulator ready` | `boot` is `snapshot` or `cold`, `coldReason` says why, `drawnWith` is the GPU and driver |
| `baseline marked stale` | The emulator draws with another GPU or driver than the baseline; the next start rebuilds it |
| `avd discarded`, `avd not discarded` | The copy is gone, or an emulator still uses it |

## The target contract

The target's state lives under `.android-target/` in the worktree: its AVD data, emulator and Metro ports, logs and
run directory. `.android-target/target.env` publishes them with the selected `ANDROID_SERIAL`; install, test and
profile commands read it, so they act on this worktree's target and nothing else. Read `ANDROID_SERIAL` and
`RCT_METRO_PORT` there for the serial and the Metro port; do not edit it.

## See what a run spent its time on

Every command that starts, stops or uses a target reports to one `android-runner-daemon` per host user. The first command starts it, and it exits after 10 minutes with no request running and no emulator leased.
Never start or kill it by hand.

The daemon alone hands out emulators, as leases, in the order they were asked for. `android-start` for an emulator
therefore fails when it cannot reach the daemon or speaks another protocol version, and so does a run on an emulator.
Every other command, one on a physical device included, says so on stderr and runs without it. A lease ends:

- with `android-stop`, or when the emulator exits;
- when the start that asked for it, or the command that ran the start, fails or is killed before the emulator is ready;
- when the `android-loop` that started the emulator is gone, unless it ran with `--keep-target`;
- when the journey, suite or profile that leased the emulator for itself ends or is killed;
- when its worktree is deleted.

Before a lease ends, the daemon ends every run on that emulator: SIGTERM, then SIGKILL after 30 seconds. The place and
the ports go to nobody else until those processes are gone. `android-stop` therefore ends a journey that still runs in
this worktree.

An emulator from a plain `android-start` stays until one of these, however long nobody uses it: stop yours. If the
daemon itself crashes, the next one takes over the leases, and callers in line keep waiting.

The limit is 2. To change it, write `~/.config/selectrica/android-runner.json`; the daemon reads it when it starts.
`{"emulatorLimit": 3, "staggerBoots": true}` allows three and boots one at a time. Worktrees from before the daemon
take their emulators themselves. They count against the limit and diagnostics list them as unmanaged, but two of them
can run even when the limit is 1, and one from before the slot files (#149) can start beyond any limit.

```bash
nix develop -c just android-diagnostics      # limit, line, leases, runs, unmanaged emulators, last 20 events; starts nothing
nix develop -c just android-diagnostics 100  # more events
```

Events are JSON lines in `~/.local/state/selectrica/android-runner/events.jsonl`, outside every worktree. The file
rotates at 2 MiB and five older ones are kept. Each event names its `runId`, `requestId`, `host`, `worktree` and
`revision`, its `leaseId` in the daemon's events about a lease, and its `target` once there is one. A command that `android-loop` starts shares the loop's `runId`.
The spans `waiting`, `boot`, `execution` and `cleanup` say where a request spent its time.

## Read what a run logged

Ask the runner for a log instead of looking for its file. The answer is the same while the run is live, after it
ended and with no daemon running. Reading starts no daemon and does not keep one alive.

```bash
nix develop -c just android-logs events --worktree "$PWD" --since 10m  # find the IDs of a run
nix develop -c just android-logs events --request <id>                 # one request from start to end
nix develop -c just android-logs device --lease <id> --follow          # the app's lines until the emulator is gone
nix develop -c just android-logs emulator --run <id>
nix develop -c just android-logs metrics                               # queue depth, places in use, each lease
```

Each line is one JSON object, and the last one is `{"end":{"reason":…,"omitted":…}}`. `--plain` prints text and puts
the reason on stderr. Only the latest 500 lines are sent unless `--lines` asks for more, and `omitted` counts the
rest. A script calls `readLogs` from `@selectrica/android-runner/logs`.

A request and its run stay live until their lease ends, so following an `android-start` goes on through the journeys
after it, up to `android-stop`. With no daemon running, `metrics` gives the figures the last one stopped with, and `at`
says when.

| Exit | Reason |
|---|---|
| 0 | `complete`; `ended`, what was followed is over; `time-limit`, `--seconds` has passed |
| 2 | Wrong options |
| 3 | `not-found`, no event names the ID; `not-kept`, the log was never written or a later boot replaced it; `no-device`, there is none to read yet, so ask again; `app-not-installed` |
| 4 | `daemon-exited` before the answer was complete |
| 5 | `dropped`, the reader took nothing for 5 seconds; `too-many-readers`; `device-lost`; `adb-unavailable` |
| 6 | The daemon speaks another protocol version, refused the question or did not answer in time |

For each lease, diagnostics and the `lease released` event name the emulator's log, the worktree's evidence directory,
the boot time, CPU time and peak memory, and the event says how the emulator ended. `android-logs metrics` has the same
figures for the leases held now. Device output is never copied there: read it with `android-logs`.

A run and its lease name each other. Its `summary.json` or profile report holds `requestId` and `leaseId`. The lease, in
diagnostics and in `lease released`, lists the evidence of its latest 100 runs. The event holds that list as JSON text
in `runEvidence`. Each `run ended` event names its own:

```bash
jq -c 'select(.leaseId == "<id>")' ~/.local/state/selectrica/android-runner/events.jsonl
```

## Measure concurrent runs

`android-trial` starts one job per worktree at the same moment and writes one JSON report per trial, with the
host's inventory before and after it. Scenarios are `start-stop`, `journey`, `profile` and `loop`. Build the
release APK in each worktree first for `journey` and `profile`.

```bash
nix develop .#android -c just android-trial --label two --repeats 5 --job ../a=journey --job ../b=profile
```

A launcher from before the queue turns a job away when the host is full. The trial then tries again every 15 seconds
and counts it under `retries`. What a command repeated by itself is under `automaticRetries`.
A trial that ran beside an emulator it did not start has `clean: false`: never mix it with clean ones.

## Next steps

Build and install with `/android-build`, run a journey with `/android-test`, time launches with
`/android-profile`.
