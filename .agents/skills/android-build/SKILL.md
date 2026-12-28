---
name: android-build
description: Build the Android APK of the current source and install it on a device, in release or debug mode, and run the Metro edit cycle on a device. Use when asked to build, install or run the app on Android, when android-install refuses an APK, or when an edit does not show on the device. Needs the Android shell and, for installation, a target from android-target; device journeys are in android-test
allowed-tools: Bash(nix develop .#android -c just android-build*) Bash(nix develop .#android -c just android-install*) Bash(nix develop .#android -c adb -s * reverse tcp:8081 tcp:*) Bash(pnpm exec expo start --port *)
---

# Android Build

Build in the Android shell. Acquire a target through `/android-target` when ready to install.

The app's Android ID is `es.lnsd.selectrica`, set in `app.json`. The native project in `android/` is
generated from `app.json` and `app.config.ts` by `expo prebuild` on a cache miss and is not in Git, nor is the debug
key that signs the APK. Never edit `android/`: change `app.json` or a config plugin and rebuild.

The version comes from Git, never from a file: `just app-version` prints it, and `README.md` says how a release is
numbered. `android-build` reads it once and passes it on as `SELECTRICA_VERSION`, which `app.config.ts` takes.

## Finish editing first

Finish editing and commit before `android-build`. The APK carries its version, so a commit of any kind, a new release
tag, or the first uncommitted change to a tracked file makes it stale, in both modes. In a tree that is already dirty,
an edit that can change the app also does, including one made while the build runs. That is every edit except one to
documents, skills, CI workflows, tests, Markdown, or lint, test and editor config. For release the exact list is
`android-source-fingerprint` in the `justfile`; for debug see [Reused debug APKs](#reused-debug-apks). Vitest prepares
the debug build automatically. `android-install` and `android-test` refuse a stale APK with a message like:

```text
android-install: dist/android/selectrica-release.apk was built from <revision> (dirty: true), not from this source; run: just android-build release
```

`android-test` names the same case as the `stale-build` outcome, exit 4. The remedy is to stop editing and run
`android-build` again; nothing on the device was changed.

## Wait on the command, not on a timer

`android-build` usually takes several minutes, and longer on a cold Gradle cache; `android-loop` bounds it at 30 minutes. `android-install` usually takes under a minute, and up to a minute more when the app is slow to open. Run it in the foreground when it fits the tool's time limit, or as a tracked background command that tells you when it exits, and read its exit status and output then. Never start it untracked, sleep a fixed time and then read a log: a refusal comes within seconds, and the sleep wastes the rest.

## Build and install

```bash
nix develop .#android -c just android-build                 # release mode, x86_64 for the emulator
nix develop .#android -c just android-build release arm64-v8a  # for a physical device
nix develop .#android -c just android-install <serial>      # ANDROID_SERIAL in .android-target/target.env
```

Each build compiles one ABI: `x86_64` for the emulator, the default, or `arm64-v8a` for a physical device. The
build reuses what any worktree of this user built before, through two caches under
`${XDG_CACHE_HOME:-~/.cache}/selectrica`, or `$SELECTRICA_BUILD_CACHE` when set: Gradle's build cache and ccache for
the C++ of every native module.

`android-build` leaves `dist/android/selectrica-release.apk`, which carries its JavaScript and cold-launches without
Metro, and `dist/android/selectrica-release.json`, its build record: the version, the source revision, whether the tree was
dirty, a fingerprint of the source including uncommitted changes, the build mode, the ABI, the app ID and the APK's SHA-256
digest. Use release mode for anything you report as verified.

`android-install` takes the target's serial and has no default. It installs over the existing app, keeping its
data, then cold-launches the app and prints how long it took to appear. A launch slower than Android's own
10 second wait passes, marked as slow, when the app appears within 60 seconds and keeps running.

## When the launch fails

The app stays installed, with its data. The last lines name the cause and the directory under
`.android-target/run/launch/` that holds `screen.png` and `logcat.txt`, the app's own lines with credential-like
values masked. There is no `logcat.txt` when the app never started, and neither file when ADB is gone.

| Cause | What it means |
|---|---|
| `launch refused` | Android did not start the app; its answer follows |
| `crashed` | The app's process ended; the exception or Android's reason follows |
| `showing an error screen` | React Native's error screen, with its first line. `Unable to load script` in a debug build means Metro is not reachable: see [Edit with Metro](#edit-with-metro) |
| `never displayed` | The app showed nothing in 60 seconds, and nothing says it crashed. A phone with its screen off ends here too |
| `adb stopped answering` | The device or ADB went away, so this says nothing about the app: check `/android-target` status |

## When install refuses

It leaves the device as it was and refuses when:

- the serial is not one ready device: check `/android-target` status;
- the APK does not match its build record, or the record's fingerprint is not the current source's: an APK built
  before an edit is never installed as if it held it. Rebuild, then install again.

It never uninstalls or clears data, so an app signed with another key is refused by the device: report it and ask
before removing that app by hand. A device that cannot run the APK's ABI refuses it too: build `arm64-v8a` for a
physical device.

## Reused debug APKs

A debug APK holds no JavaScript, so `android-build debug` first computes the native fingerprint
(`android-fingerprint` in the `justfile`: `@expo/fingerprint --preset strict` for Android, the version, every file
under `assets/`, the build recipe, `flake.lock` and the ABI). When `$cache/apk/<fingerprint>/` holds an APK, it copies
it and runs neither prebuild nor Gradle; otherwise it builds and stores the result there. The 5 most recently built or reused entries are kept.
The build record says `"origin": "built"` or `"reused"`, `builtFrom` (the revision that built it) and
`fingerprint`. A debug APK is stale only when its version or its native inputs change, so in a tree
that is already dirty an edit under `src/` keeps it valid; a commit, a change to `app.json`, a config plugin, a native
dependency, the Expo SDK, the recipe or the toolchain rebuilds.

## Reused release APKs

Release builds share the same five-entry cache. A hit requires a matching version, app sources, toolchain paths,
ABI, environment files, public build variables, catalogue and trace flags. A checksum mismatch causes a
rebuild. The record names the current checkout and the original build revision. Installation still checks
the APK digest and source fingerprint.

## Edit with Metro

For an interactive edit cycle, build and install the debug mode, which loads its JavaScript from Metro:

```bash
nix develop .#android -c just android-build debug
nix develop .#android -c just android-install <serial> debug
nix develop .#android -c adb -s <serial> reverse tcp:8081 tcp:<port>   # device localhost:8081 -> this worktree's Metro
pnpm exec expo start --port <port>
```

Take `<serial>` and `<port>` from `ANDROID_SERIAL` and `RCT_METRO_PORT` in `.android-target/target.env`. Run `adb`
through the Android shell: another `adb` on the host can restart the shared ADB server. The `adb reverse` line ties
the device to one worktree: each worktree runs Metro on its own port. An edit under `src/` reloads through Metro
with no rebuild. A change to `app.json`, a config plugin, or a dependency with native code changes the native
project and needs `android-build` and `android-install` again.

## Next steps

Verify device behavior with `/android-test`; time launches with `/android-profile`.
