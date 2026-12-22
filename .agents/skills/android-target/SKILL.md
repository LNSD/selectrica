---
name: android-target
description: Enter the Android shell, diagnose the Android toolchain, and start, inspect or stop this worktree's Android target (headless emulator or physical device). Use before any Android build, install, journey or profile, when an Android command fails with a missing tool, SDK, KVM or ADB problem, or when asked which device or emulator a worktree uses. Building and installing are in android-build; journeys in android-test; launch timing in android-profile
allowed-tools: Bash(nix develop .#android -c just android-doctor) Bash(nix develop .#android -c just android-start*) Bash(nix develop .#android -c just android-status) Bash(nix develop .#android -c just android-stop) Bash(nix develop -c just android-diagnostics*) Bash(nix develop .#android -c just android-trial*)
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
- `android-start` boots a fresh copy of a clean baseline AVD, and `android-stop` deletes the copy: nothing installed
  or set on an emulator survives a stop. See [the baseline](#the-clean-baseline).
- `android-start` returns once the package manager answers, the network reaches this host and the launcher is in
  front with no dialog. On a timeout it names what was still missing.
- Two emulators can run across worktrees sharing the same runtime directory. A third start fails immediately
  when both slots are occupied. Leave other worktrees' targets running.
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
by every worktree, with one for `host` and one for `software`. The first `android-start` with a renderer builds its
baseline, which takes one extra boot. A start rebuilds it when the SDK, the core count, the launch flags, the ADB key,
or the GPU and its driver changed. A start in another worktree waits for a build that is under way.

The last line of the start, also in `.android-target/logs/start.log`, says how the emulator booted:

- `is booted from the baseline snapshot`: the normal case.
- `is booted cold`, with the reason: slower, and just as clean. A missing snapshot is not rebuilt by itself. If the
  reason names the snapshot on every start, delete the baseline directory it prints and start again.

When a build fails, the start says so and boots a new AVD cold. Read `.android-target/logs/emulator-baseline.log`.

## The target contract

The target's state lives under `.android-target/` in the worktree: its AVD data, emulator and Metro ports, logs and
run directory. `.android-target/target.env` publishes them with the selected `ANDROID_SERIAL`; install, test and
profile commands read it, so they act on this worktree's target and nothing else. Read `ANDROID_SERIAL` and
`RCT_METRO_PORT` there for the serial and the Metro port; do not edit it.

## See what a run spent its time on

`android-start`, `android-status`, `android-stop` and `android-loop` report to one `android-runner-daemon` per host
user. The first command starts it, and it exits after 10 minutes with no request running. It allocates nothing:
the launcher still decides who gets an emulator. When it is missing, slow or speaks another protocol version, the
command says so on stderr and runs without it. Never start or kill it by hand.

```bash
nix develop -c just android-diagnostics      # the daemon's state and the last 20 events; starts nothing
nix develop -c just android-diagnostics 100  # more events
```

Events are JSON lines in `~/.local/state/selectrica/android-runner/events.jsonl`, outside every worktree. The file
rotates at 2 MiB and five older ones are kept. Each event names its `runId`, `requestId`, `host`, `worktree` and
`revision`, and its `target` once there is one. A command that `android-loop` starts shares the loop's `runId`.
The spans `waiting`, `boot`, `execution` and `cleanup` say where a request spent its time:

```bash
jq -c 'select(.runId == "<id>")' ~/.local/state/selectrica/android-runner/events.jsonl
```

## Measure concurrent runs

`android-trial` starts one job per worktree at the same moment and writes one JSON report per trial, with the
host's inventory before and after it. Scenarios are `start-stop`, `journey`, `profile` and `loop`. Build the
release APK in each worktree first for `journey` and `profile`.

```bash
nix develop .#android -c just android-trial --label two --repeats 5 --job ../a=journey --job ../b=profile
```

A job turned away because both slots are busy tries again every 15 seconds, and the report counts the retries.
A trial that ran beside an emulator it did not start has `clean: false`: never mix it with clean ones.

## Next steps

Build and install with `/android-build`, run a journey with `/android-test`, time launches with
`/android-profile`.
