---
name: android-target
description: Enter the Android shell, diagnose the Android toolchain, and start, inspect or stop this worktree's Android target (headless emulator or physical device). Use before any Android build, install, journey or profile, when an Android command fails with a missing tool, SDK, KVM or ADB problem, or when asked which device or emulator a worktree uses. Building and installing are in android-build; journeys in android-test; launch timing in android-profile
allowed-tools: Bash(nix develop .#android -c just android-doctor) Bash(nix develop .#android -c just android-start*) Bash(nix develop .#android -c just android-status) Bash(nix develop .#android -c just android-stop)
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
- Two emulators can run across worktrees sharing the same runtime directory. A third start fails immediately
  when both slots are occupied. Leave other worktrees' targets running.
- Select a physical device only when it is a test device you are authorized to use; never a user's own phone.
- Stop the target when the task is done. Stopping never stops the shared ADB server, never wipes a physical device
  and never touches another worktree's emulator.

## The target contract

The target's state lives under `.android-target/` in the worktree: its AVD data, emulator and Metro ports, logs and
run directory. `.android-target/target.env` publishes them with the selected `ANDROID_SERIAL`; install, test and
profile commands read it, so they act on this worktree's target and nothing else. Read `ANDROID_SERIAL` and
`RCT_METRO_PORT` there for the serial and the Metro port; do not edit it.

## Next steps

Build and install with `/android-build`, run a journey with `/android-test`, time launches with
`/android-profile`.
