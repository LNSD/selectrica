# Display available commands and their descriptions (default target)
default:
    @just --list


## Workspace management

# Install the dependencies from the lockfile (pnpm install --frozen-lockfile)
[group: 'workspace']
install *EXTRA_FLAGS:
    pnpm install --frozen-lockfile {{EXTRA_FLAGS}}

# Remove the dependencies and the build output (node_modules, .expo, dist, android)
[group: 'workspace']
clean:
    rm -rf node_modules .expo dist android


## Code formatting and linting

alias format := fmt

# Format the code and organize imports (biome check --write)
[group: 'format']
fmt:
    pnpm exec biome check --write --linter-enabled=false .

alias format-check := fmt-check

# Check the code format (biome check, formatter and import order only)
[group: 'format']
fmt-check:
    pnpm exec biome check --linter-enabled=false .

# Format specific files (biome check --write <files>)
[group: 'format']
fmt-file +FILES:
    pnpm exec biome check --write --linter-enabled=false {{FILES}}


## Check

# package.json installs two compilers. `@typescript/native` is TypeScript 7 and owns `tsc`; it has no compiler API, so
# `typescript` stays the TypeScript 6 one, for the release scripts and Expo. The native one is pinned to 7.0.2, not the
# latest, because typegraph-mcp 0.9.56 pins that version and refuses an @effect/tsgo built from another.
# `check-deps` skips `typescript`: Expo reads the 6.0.2 of Microsoft's wrapper package, not the 6.0.3 compiler it loads.
# Type-check the code (tsc --noEmit)
[group: 'check']
check *EXTRA_FLAGS:
    pnpm exec tsc --noEmit {{EXTRA_FLAGS}}

# Advisory: findings never fail it, and type errors are left to `check`. It fails when the tool does or skips a file:
# effect-tsgo exits 0 with nothing checked when tsconfig.json lacks the `@effect/language-service` plugin or the path
# does not exist. effect-tsgo brings its own build of the compiler, so nothing in node_modules is patched. It is pinned
# to 0.36.5, not the latest, because typegraph-mcp 0.9.56 takes only the 0.36 line.
# Report Effect mistakes in the project, or in the given files only (effect-tsgo diagnostics)
[group: 'check']
[positional-arguments]
[script('node')]
check-effect *FILES:
    const { spawnSync } = require('node:child_process');
    const { relative } = require('node:path');
    const files = process.argv.slice(2);
    const targets = files.length > 0 ? files.map((file) => ['--file', file]) : [['--project', 'tsconfig.json']];
    const found = [];
    let checked = 0;
    for (const target of targets) {
      const args = ['exec', 'effect-tsgo', 'diagnostics', '--format', 'json', ...target];
      const run = spawnSync('pnpm', args, { encoding: 'utf8', maxBuffer: Infinity });
      let report;
      try {
        report = JSON.parse(run.stdout);
      } catch {}
      // It exits 1 both for a finding and for a failure of its own, which prints no report.
      if (run.error || ![0, 1].includes(run.status) || !report?.summary) {
        console.error(run.error ?? `${run.stdout}${run.stderr}`);
        console.error(`check-effect: effect-tsgo failed on ${target[1]} (exit ${run.status})`);
        process.exit(1);
      }
      const { filesChecked, totalFiles } = report.summary;
      if (filesChecked === 0 || filesChecked !== totalFiles) {
        console.error(`check-effect: only ${filesChecked} of ${totalFiles} files checked for ${target[1]}`);
        console.error('Check that the path exists and tsconfig.json has the @effect/language-service plugin.');
        process.exit(1);
      }
      checked += filesChecked;
      found.push(...report.diagnostics);
    }
    const show = (title, findings) => {
      console.log(`${title}: ${findings.length}`);
      for (const { file, line, column, severity, name, message } of findings)
        console.log(`  ${relative('', file)}:${line}:${column} ${severity} ${name}: ${message}`);
    };
    show('Correctness (error, warning)', found.filter(({ severity }) => severity !== 'message'));
    show('Suggestions', found.filter(({ severity }) => severity === 'message'));
    console.log(`Checked ${checked} files.`);

# The project is named here because the server cannot infer it: pnpm links the package, so it would take node_modules/.pnpm
# for the root. An agent's MCP entry runs this recipe, and stdout carries only the protocol.
# Serve TypeScript and Effect inspection of this checkout to an agent over stdio (typegraph-mcp)
[group: 'check']
typegraph-mcp:
    @TYPEGRAPH_PROJECT_ROOT='{{justfile_directory()}}' TYPEGRAPH_TSCONFIG=tsconfig.json pnpm exec typegraph-mcp-server

# The library starts the server for agents, from a copy of this output. Print it again and update that copy after changing
# the launcher or the pinned typegraph-mcp: agents see the tools listed in the copy, not those of their checkout.
# Print the workspace MCP library entry that starts `typegraph-mcp` in an agent's own checkout
[group: 'check']
typegraph-mcp-entry:
    @node .agents/skills/code-check/scripts/typegraph-entry.ts

# Lint the code (biome lint)
[group: 'check']
lint *EXTRA_FLAGS:
    pnpm exec biome lint {{EXTRA_FLAGS}} .

# Check the dependencies against the Expo SDK's expected versions (expo install --check)
[group: 'check']
check-deps:
    pnpm exec expo install --check

# Bundle the app for every platform, as a smoke check that it builds (expo export)
[group: 'check']
export *EXTRA_FLAGS:
    pnpm exec expo export --platform all {{EXTRA_FLAGS}}

# Fail when the Android JavaScript bundle is larger than its budget in perf-budgets.json (expo export)
[group: 'check']
[script('bash')]
check-bundle-size:
    set -euo pipefail
    # The budget is the Hermes bytecode file `expo export` writes for Android: what the APK carries
    # and an update downloads. The export goes to a directory of its own, so no stale dist/ is read.
    out=$(mktemp -d)
    trap 'rm -rf "$out"' EXIT
    pnpm exec expo export --platform android --output-dir "$out" >/dev/null
    bundle=$(find "$out/_expo/static/js/android" -name '*.hbc' -o -name '*.js' | head -n 1)
    [[ -n "$bundle" ]] || { echo "check-bundle-size: expo export wrote no Android bundle" >&2; exit 1; }
    bytes=$(stat -c %s "$bundle")
    budget=$(node -p "require('./perf-budgets.json').androidBundleBytes")
    echo "Android bundle: $bytes bytes; budget: $budget bytes ($((bytes * 100 / budget))%)"
    if ((bytes > budget)); then
      echo "check-bundle-size: the Android bundle is $((bytes - budget)) bytes over its budget in perf-budgets.json" >&2
      exit 1
    fi

# Fail when a part of the server's contract in src/client/ has no recorded Multica release (adr-004 decision 29)
[group: 'check']
check-releases:
    node .agents/skills/code-check/scripts/server-releases.ts

# Fail when multica-releases.json, the supported Multica release range, is wrong (adr-006 decisions 14 to 16, 20)
[group: 'check']
check-release-range:
    node .agents/skills/code-check/scripts/release-range.ts

# Run every generator whose output is committed. None yet: add each new generator here.
[group: 'check']
gen:
    @echo "gen: no generator to run"

# Fail when the generated code is not committed or not current (install, gen, git status)
[group: 'check']
[script('bash')]
check-gen:
    set -euo pipefail
    just install
    just gen
    if [ -n "$(git status --porcelain)" ]; then
      echo "check-gen: the generators changed the tree; run 'just gen' and commit the result" >&2
      git status --porcelain >&2
      git --no-pager diff >&2
      exit 1
    fi


## Docs

LORECRAFT_VERSION := "0.4.0"

# Check the documents and skills against their specs (lorecraft check)
[group: 'docs']
check-docs *EXTRA_FLAGS:
    @echo "📚 Checking documents and skills..."
    uvx lorecraft@{{LORECRAFT_VERSION}} check {{EXTRA_FLAGS}}


## Delivery

# Collect merged pull requests, their Multica runs and emulator leases into a snapshot: --since <time> [--until <time>] [--as-of <time>] [--out <file>]
[group: 'delivery']
[positional-arguments]
delivery-collect *FLAGS:
    @node .agents/skills/delivery-report/scripts/collect.ts "$@"

# Report time, tokens, repeated checks and defects per merge from a snapshot: <file> [--json <file>] [--follow-up-hours <hours>]
[group: 'delivery']
[positional-arguments]
delivery-report *FLAGS:
    @node .agents/skills/delivery-report/scripts/report.ts "$@"


## Test

# Complete a cumulative tier (offline, functional or acceptance). --list shows full scope, --recheck runs it fresh
[group: 'test']
[positional-arguments]
test-tier TIER *FLAGS:
    @node test/select.ts tier "$@"

# Select unit, integration, contract, e2e, smoke or property tests across projects
[group: 'test']
[positional-arguments]
test-kind KIND *FLAGS:
    @node test/select.ts kind "$@"

# Run the TypeScript and Effect tests (vitest, logic project)
[group: 'test']
[script('bash')]
[positional-arguments]
test *EXTRA_FLAGS:
    set -euo pipefail
    just _record-source .expo/test-results.json
    status=0
    pnpm exec vitest run --project logic --reporter=default --reporter=json \
      --outputFile.json=.expo/test-results.json "$@" || status=$?
    echo "$status" >.expo/test-results.json.exit
    ((status == 0)) || exit "$status"
    # A filter can skip every test and still exit 0; a run that executed no test is not a pass.
    node -e 'const r = require("./.expo/test-results.json"); if (r.numPassedTests + r.numFailedTests === 0) { console.error("test: no test ran"); process.exit(1); }'

# Outside CI it uses 25% of the CPUs, so that two worktrees can run it at once; --maxWorkers or VITEST_MAX_WORKERS overrides.
# Render the app's real React Navigation stack in the React Native test renderer (vitest, mobile project)
[group: 'test']
[script('bash')]
[positional-arguments]
test-mobile *EXTRA_FLAGS:
    set -euo pipefail
    just _record-source .expo/test-mobile-results.json
    # Vitest refuses a repeated --maxWorkers and prefers VITEST_MAX_WORKERS to the flag, so add ours only when neither is set.
    workers=(--maxWorkers=25%)
    [[ -z "${CI:-}${VITEST_MAX_WORKERS:-}" ]] || workers=()
    for arg in "$@"; do
      case "$arg" in --maxWorkers | --maxWorkers=* | --max-workers | --max-workers=*) workers=() ;; esac
    done
    status=0
    pnpm exec vitest run --project mobile "${workers[@]}" --reporter=default --reporter=json \
      --outputFile.json=.expo/test-mobile-results.json "$@" || status=$?
    echo "$status" >.expo/test-mobile-results.json.exit
    ((status == 0)) || exit "$status"
    # A filter can skip every test and still exit 0; a run that executed no test is not a pass.
    node -e 'const r = require("./.expo/test-mobile-results.json"); if (r.numPassedTests + r.numFailedTests === 0) { console.error("test-mobile: no test ran"); process.exit(1); }'

# Start a Multica server at each bound of multica-releases.json and check it is healthy (vitest, bounds project).
# Needs a container runtime: Docker, or Podman with DOCKER_HOST pointing at its socket.
[group: 'test']
[script('bash')]
[positional-arguments]
test-bounds *EXTRA_FLAGS:
    set -euo pipefail
    mkdir -p .expo
    pnpm exec vitest run --project bounds --reporter=default --reporter=json \
      --outputFile.json=.expo/test-bounds-results.json "$@"
    # A filter can skip every test and still exit 0; a run that executed no test is not a pass.
    node -e 'const r = require("./.expo/test-bounds-results.json"); if (r.numPassedTests + r.numFailedTests === 0) { console.error("test-bounds: no test ran"); process.exit(1); }'

# Check the compatibility claim: every owed outcome of adr-004 decision 30 has an exchange at both bounds (vitest,
# claim project). It fails while one is missing; that blocks a release, not a merge (adr-006 decision 13).
[group: 'test']
[script('bash')]
[positional-arguments]
check-claim *EXTRA_FLAGS:
    set -euo pipefail
    mkdir -p .expo
    status=0
    pnpm exec vitest run --project claim --reporter=default --reporter=json \
      --outputFile.json=.expo/check-claim-results.json "$@" || status=$?
    # A filter can skip every test and still exit 0; a run that executed no test is not a pass.
    node -e 'const r = require("./.expo/check-claim-results.json"); if (r.numPassedTests + r.numFailedTests === 0) { console.error("check-claim: no test ran"); process.exit(1); }'
    exit "$status"

# Record the exchanges of adr-004 decision 30 at both bounds into test/exchanges/fixtures (vitest, record project).
# Needs a container runtime, as test-bounds does. Review each stored reply against its row before committing it.
[group: 'test']
record-exchanges *EXTRA_FLAGS:
    pnpm exec vitest run --project record {{EXTRA_FLAGS}}

# Run the Vitest device project, including Maestro, on an emulator (Android shell)
[group: 'test']
[positional-arguments]
test-device *EXTRA_FLAGS:
    @node test/device/run.ts "$@"

# Drop the last RESULTS and record beside it the revision a new run starts from; `emulator` adds the debug build
[script('bash')]
_record-source RESULTS TARGET="host":
    set -euo pipefail
    mkdir -p "$(dirname "{{RESULTS}}")"
    # A run that dies early must not leave older results under the new revision.
    rm -f "{{RESULTS}}" "{{RESULTS}}.source" "{{RESULTS}}.exit"
    revision=$(git rev-parse HEAD)
    if [[ -z "$(git status --porcelain)" ]]; then dirty=false; else dirty=true; fi
    environment='{}'
    record="{{ANDROID_ARTIFACT_STEM}}debug.json"
    if [[ "{{TARGET}}" == emulator && -f "$record" ]]; then
      # The device tests refuse a build that is not from this source.
      environment=$(node -p 'const { mode, abi, fingerprint, sha256 } = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); JSON.stringify({ buildMode: mode, abi, fingerprint, apkSha256: sha256 })' "$record")
    fi
    printf '{"revision":"%s","dirty":%s,"target":"%s","environment":%s}\n' "$revision" "$dirty" "{{TARGET}}" "$environment" >"{{RESULTS}}.source"

# Export, review, compare with another revision or carry forward verification evidence (no arguments: usage)
[group: 'test']
[positional-arguments]
evidence *ARGS:
    @node .agents/skills/code-test/scripts/evidence.ts "$@"

# Full Stryker run (unused by weekly QA). Use test-mutation-changed for the weekly assessment.
[group: 'test']
test-mutation *EXTRA_FLAGS:
    pnpm exec stryker run {{EXTRA_FLAGS}}

# Weekly QA on main only: Coverage Reviewer assesses changes from BASE to pinned HEAD (see /code-test)
[group: 'test']
[positional-arguments]
test-mutation-changed BASE *HEAD_AND_FLAGS:
    @node .agents/skills/code-test/scripts/mutation-changed.ts "$@"

# List the mutants no test killed in the last full report, only in FILES when given; fails on a file it does not cover
[group: 'test']
[positional-arguments]
[script('node')]
test-mutation-survivors *FILES:
    const { readFileSync } = require("node:fs");
    const { files } = JSON.parse(readFileSync(".expo/mutation/report.json", "utf8"));
    const only = process.argv.slice(2);
    const read = (file) => { try { return readFileSync(file, "utf8"); } catch { return undefined; } };
    for (const file of only.length > 0 ? only : Object.keys(files)) {
      // Silence about a file means no survivors, so a file the report does not describe as it is now must not be silent.
      if (files[file] === undefined || files[file].source !== read(file)) {
        console.error(`test-mutation-survivors: ${file} is not in the report, or changed since`);
        process.exitCode = 1;
        continue;
      }
      for (const m of files[file].mutants)
        if (m.status === "Survived") console.log(`${file}:${m.location.start.line} ${m.mutatorName} ${m.replacement ?? ""}`);
    }

# List affected offline tests without loading the test cases.
_list-changed-tests:
    @pnpm exec vitest list --project logic --project mobile --changed --filesOnly --json

# Check on save or once (--once), reusing full passes unless --recheck. --changed runs affected tests fresh
[group: 'test']
mobile-loop *FLAGS:
    node .agents/skills/code-test/scripts/mobile-loop.ts {{FLAGS}}


## Android

# Report whether this host can build, emulate and reach a device, with remedies (Android shell)
[group: 'android']
android-doctor:
    #!/usr/bin/env bash
    # Reports whether this host can build the Android app, run an emulator, and reach a
    # physical device, and what to do about each gap. It reads the host and never changes it.
    #
    # Exit status: 1 when the toolchain cannot build the app, 0 otherwise. A missing
    # emulator or device is reported, not failed: a build needs neither, and a physical
    # device needs no KVM.
    set -uo pipefail

    MIN_FREE_GIB=15
    toolchain_ok=1
    emulator_ok=1
    device_ready=0

    section() { printf '\n== %s\n' "$1"; }
    ok() { printf '  ok    %s\n' "$1"; }
    info() { printf '  info  %s\n' "$1"; }
    warn() { printf '  warn  %s\n' "$1"; }
    fail() {
      printf '  FAIL  %s\n' "$1"
      toolchain_ok=0
    }
    fix() { printf '        -> %s\n' "$1"; }

    # --- Toolchain --------------------------------------------------------------------------

    section "Toolchain"
    if [[ -z "${ANDROID_HOME:-}" || -z "${JAVA_HOME:-}" ]]; then
      fail "ANDROID_HOME or JAVA_HOME is unset: not in the Android shell"
      fix "run: nix develop .#android -c just android-doctor"
      exit 1
    fi

    for tool in java adb emulator avdmanager sdkmanager maestro node pnpm; do
      path=$(command -v "$tool") || {
        fail "$tool not on PATH"
        continue
      }
      case "$path" in
      /nix/store/*) ok "$tool: $path" ;;
      *) warn "$tool resolves outside the Nix store: $path" ;;
      esac
    done

    java_version=$("$JAVA_HOME/bin/java" -version 2>&1 | head -n 1)
    java_major=$(sed -nE 's/.*version "([0-9]+).*/\1/p' <<<"$java_version")
    info "JAVA_HOME=$JAVA_HOME ($java_version)"
    info "ANDROID_HOME=$ANDROID_HOME"
    info "ANDROID_NDK_ROOT=${ANDROID_NDK_ROOT:-unset}"
    info "adb: $({{adb}} version 2>/dev/null | head -n 1)"
    info "emulator: $(emulator -version 2>/dev/null | head -n 1)"
    info "maestro: $(MAESTRO_CLI_NO_ANALYTICS=1 maestro --version 2>/dev/null | tail -n 1)"
    info "node: $(node --version), pnpm: $(pnpm --version)"

    if [[ -w "$ANDROID_HOME" ]]; then
      warn "the SDK at $ANDROID_HOME is writable; expected it read-only in the Nix store"
    fi
    android_user_home=${ANDROID_USER_HOME:-$HOME/.android}
    gradle_home=${GRADLE_USER_HOME:-$HOME/.gradle}
    for dir in "$android_user_home" "$gradle_home"; do
      probe=$dir
      while [[ ! -e "$probe" ]]; do probe=$(dirname "$probe"); done
      if [[ -w "$probe" ]]; then
        ok "writable user cache: $dir"
      else
        fail "user cache $dir is not writable (nearest existing: $probe)"
      fi
    done

    # --- Compatibility with the checked-in React Native --------------------------------------

    section "Compatibility with the checked-in React Native and Expo"
    rn=node_modules/react-native
    if [[ ! -f "$rn/package.json" ]]; then
      fail "node_modules is missing, so the required SDK versions are unknown"
      fix "run: nix develop .#android -c just install"
    else
      rn_version=$(node -p "require('./$rn/package.json').version")
      expo_version=$(node -p "require('./node_modules/expo/package.json').version")
      info "react-native $rn_version, expo $expo_version"

      toml_value() { sed -nE "s/^$1 = \"([^\"]+)\"/\1/p" "$rn/gradle/libs.versions.toml"; }
      compile_sdk=$(toml_value compileSdk)
      target_sdk=$(toml_value targetSdk)
      build_tools=$(toml_value buildTools)
      ndk=$(toml_value ndkVersion)
      cmake=$(sed -nE 's/.*getenv\("CMAKE_VERSION"\) \?: "([^"]+)".*/\1/p' "$rn/ReactAndroid/build.gradle.kts")
      java_toolchain=$(sed -nE 's/^ *jvmToolchain\(([0-9]+)\).*/\1/p' "$rn/ReactAndroid/build.gradle.kts")
      info "React Native asks for compileSdk $compile_sdk, targetSdk $target_sdk, build-tools $build_tools, NDK $ndk, CMake $cmake, JDK $java_toolchain"

      # Takes a label and candidate paths; passes when any of them is a directory.
      require_dir() {
        local label=$1 path
        shift
        for path in "$@"; do
          if [[ -d "$path" ]]; then
            ok "$label: $path"
            return
          fi
        done
        fail "$label missing from $ANDROID_HOME"
        fix "align the versions in flake.nix with $rn/gradle/libs.versions.toml"
      }
      # Platforms from API 37 on are named android-37.0; accept either form.
      require_dir "platform $compile_sdk" "$ANDROID_HOME/platforms/android-$compile_sdk" "$ANDROID_HOME/platforms/android-$compile_sdk.0"
      require_dir "build-tools $build_tools" "$ANDROID_HOME/build-tools/$build_tools"
      require_dir "NDK $ndk" "$ANDROID_HOME/ndk/$ndk"
      require_dir "CMake $cmake" "$ANDROID_HOME/cmake/$cmake"
      require_dir "x86_64 system image" "$ANDROID_HOME"/system-images/android-*/*/x86_64

      if [[ "$java_major" == "$java_toolchain" ]]; then
        ok "JDK $java_major matches the React Native toolchain"
      else
        fail "JDK $java_major, but React Native builds with JDK $java_toolchain"
      fi

      # Gradle 9 runs on JDK 17 and newer. The app's wrapper comes from Expo's template at
      # prebuild time; the React Native Gradle plugin's wrapper is the version it is built with.
      plugin=$(node -p "require('path').dirname(require.resolve('@react-native/gradle-plugin/package.json', { paths: [require.resolve('react-native/package.json')] }))" 2>/dev/null)
      wrapper="$plugin/gradle/wrapper/gradle-wrapper.properties"
      if [[ -f android/gradle/wrapper/gradle-wrapper.properties ]]; then
        wrapper=android/gradle/wrapper/gradle-wrapper.properties
      fi
      gradle=$(sed -nE 's/.*gradle-([0-9.]+)-(bin|all)\.zip/\1/p' "$wrapper" 2>/dev/null)
      if [[ -z "$gradle" ]]; then
        warn "no Gradle wrapper found to check against JDK $java_major"
      elif [[ "${gradle%%.*}" -ge 9 && "$java_major" -lt 17 ]]; then
        fail "Gradle $gradle needs JDK 17 or newer, the shell has $java_major"
      else
        ok "Gradle $gradle runs on JDK $java_major (from $wrapper)"
      fi
    fi

    # --- Disk space -------------------------------------------------------------------------

    section "Disk space"
    for dir in "$PWD" "$HOME"; do
      free_kib=$(df -Pk "$dir" | awk 'NR == 2 { print $4 }')
      free_gib=$((free_kib / 1024 / 1024))
      if [[ "$free_gib" -ge "$MIN_FREE_GIB" ]]; then
        ok "$free_gib GiB free for $dir"
      else
        warn "$free_gib GiB free for $dir; a Gradle build and an emulator need about $MIN_FREE_GIB GiB"
        fix "free space on that filesystem, or point GRADLE_USER_HOME and ANDROID_USER_HOME elsewhere"
        emulator_ok=0
      fi
    done

    # --- Emulator acceleration --------------------------------------------------------------

    section "Emulator acceleration (needed for an emulator, not for a build or a physical device)"
    if ! grep -qE '\b(vmx|svm)\b' /proc/cpuinfo; then
      warn "the CPU reports no hardware virtualization (vmx or svm)"
      fix "enable VT-x or AMD-V in the firmware settings, or use a physical device"
      emulator_ok=0
    elif [[ ! -e /dev/kvm ]]; then
      warn "/dev/kvm does not exist: the KVM module is not loaded"
      fix "load it as root (modprobe kvm_intel or kvm_amd), or use a physical device"
      emulator_ok=0
    elif [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then
      # shellcheck disable=SC2012
      warn "/dev/kvm exists but $(id -un) cannot open it ($(ls -l /dev/kvm | awk '{ print $1, $3, $4 }'))"
      fix "ask an administrator to add you to its group, e.g. sudo usermod -aG $(stat -c %G /dev/kvm) $(id -un), then log in again"
      emulator_ok=0
    else
      ok "/dev/kvm is usable"
    fi

    # --- Emulator graphics ------------------------------------------------------------------

    section "Emulator graphics (ANDROID_GPU=software or host overrides this choice)"
    graphics=$(just _android-gpu detect)
    if [[ "$graphics" == hardware\ * ]]; then
      ok "an emulator uses the host's GPU: ${graphics#hardware }"
    else
      info "an emulator renders in software: ${graphics#none }"
    fi

    # --- Devices ----------------------------------------------------------------------------

    section "Devices (needed to install or test, not to build)"
    devices=$({{adb_probe}} devices 2>/dev/null | tail -n +2 | sed '/^$/d')
    if [[ -z "$devices" ]]; then
      info "no device or emulator attached"
    else
      while read -r serial state; do
        case "$state" in
        device)
          ok "$serial is ready"
          device_ready=1
          ;;
        unauthorized)
          warn "$serial is unauthorized"
          fix "unlock the device and accept the USB debugging prompt for this computer"
          ;;
        offline)
          warn "$serial is offline"
          fix "reconnect the cable or restart the emulator"
          ;;
        *) warn "$serial is $state" ;;
        esac
      done <<<"$devices"
    fi

    # --- Summary ----------------------------------------------------------------------------

    section "Summary"
    if [[ "$toolchain_ok" == 1 ]]; then ok "build: ready"; else fail "build: not ready, see above"; fi
    if [[ "$emulator_ok" == 1 ]]; then ok "emulator: ready"; else warn "emulator: unavailable, see above"; fi
    if [[ "$device_ready" == 1 ]]; then
      ok "device: at least one ready"
    else
      info "device: none ready"
    fi
    [[ "$toolchain_ok" == 1 ]]

# Build caches shared by every worktree of this user; an empty variable counts as unset, as in bash
SELECTRICA_CACHE := if env("SELECTRICA_BUILD_CACHE", "") != "" { env("SELECTRICA_BUILD_CACHE") } else if env("XDG_CACHE_HOME", "") != "" { env("XDG_CACHE_HOME") / "selectrica" } else { env("HOME") / ".cache/selectrica" }
# Where android-build leaves the APK and its build record, per build mode
ANDROID_ARTIFACTS := "dist/android"
# The APK and its build record share this name, before .apk and .json
ANDROID_ARTIFACT_STEM := ANDROID_ARTIFACTS + "/selectrica-"

# Print the version of the app at this checkout: what git describe says against the release tags
[group: 'android']
[script('bash')]
app-version:
    set -euo pipefail
    # v0.0.1 on the tagged commit, v0.0.1-3-gfd2a68d after it, v0.0.0-gfd2a68d with no release tag in reach, each
    # with -dirty when a tracked file has uncommitted changes. v0.0.0 with no Git history to read.
    if ! git rev-parse --quiet --verify HEAD >/dev/null 2>&1; then
      echo v0.0.0
      exit
    fi
    # A release tag is v and a semantic version. git describe matches globs, which cannot say that, so it is given
    # each release tag by name. No character of a semantic version is special in a glob.
    number='(0|[1-9][0-9]*)'
    prerelease='(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)'
    semver="^v$number\.$number\.$number(-$prerelease(\.$prerelease)*)?(\+[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?\$"
    tags=$(git tag --merged HEAD --list 'v*')
    release_tags=()
    while IFS= read -r tag; do
      if [[ "$tag" =~ $semver ]]; then release_tags+=(--match "$tag"); fi
    done <<<"$tags"
    # Seven digits, or more where seven are ambiguous: by default the length grows with the clone's object count,
    # so one commit would have two versions. With no release tag, --exclude '*' hides every other tag and --always
    # then prints the commit alone.
    if ((${#release_tags[@]})); then
      git describe --tags --abbrev=7 --dirty "${release_tags[@]}"
    else
      echo "v0.0.0-g$(git describe --always --abbrev=7 --dirty --exclude '*')"
    fi

# Print a digest of the app source as it is now, uncommitted changes included
[private]
[script('bash')]
android-source-fingerprint:
    set -euo pipefail
    # The digest of the files that can reach the APK, one input to a release build's android-fingerprint, which
    # android-install and android-test compare. It hashes the path and content of every file, tracked or
    # untracked and not ignored, except documents, agent skills and settings, CI workflows, tests, Markdown, and
    # lint, test and editor config. Excluding a file here does not keep a build valid when that file is committed:
    # android-fingerprint adds the version, which names the commit.
    app_source=(
      .
      ':(exclude)packages/android-runner' ':(exclude)docs' ':(exclude).agents' ':(exclude).claude' ':(exclude).github' ':(exclude)test'
      ':(glob,exclude)**/*.md' ':(glob,exclude)**/*.test.ts' ':(glob,exclude)**/*.test.tsx'
      ':(exclude)LICENSE-*' ':(exclude)biome.json' ':(exclude)stryker.config.mjs'
      ':(exclude)vitest.config.ts' ':(exclude)vitest.mutation.config.ts'
      ':(exclude)multica-releases.json' ':(exclude)perf-budgets.json' ':(exclude).editorconfig' ':(exclude).envrc'
    )
    # sort -zu: a path can be listed more than once, e.g. when it has merge conflicts.
    # The deleted branch: --cached still lists a tracked file deleted from the worktree.
    git ls-files -z --cached --others --exclude-standard -- "${app_source[@]}" | sort -zu |
      while IFS= read -r -d '' file; do
        if [[ -e "$file" ]]; then sha256sum -- "$file"; else echo "deleted $file"; fi
      done | sha256sum | cut -d ' ' -f 1

# Print the digest that ties a MODE build for ABI to what it was built from, VERSION being app-version's by default
[private]
[script('bash')]
android-fingerprint MODE ABI VERSION="":
    set -euo pipefail
    # The APK carries its version, so another commit, a new tag or a first uncommitted change makes either mode stale.
    # The debug hash evaluates app.config.ts, which reads the version from the environment.
    SELECTRICA_VERSION={{quote(VERSION)}}
    if [[ -z "$SELECTRICA_VERSION" ]]; then SELECTRICA_VERSION=$(just app-version); fi
    export SELECTRICA_VERSION
    # release bundles the JavaScript, so any edit to the app source makes it stale.
    # debug loads its JavaScript from Metro, so only its native inputs count: @expo/fingerprint's strict hash
    # of the app's configuration, config plugins, every file of each native dependency and the Expo SDK,
    # plus the version, the build recipe, the toolchain pin (flake.lock) and the ABI.
    case "{{MODE}}" in
    release)
      # Catalogue and trace are separate build record fields. The loop checks both.
      {
        just android-source-fingerprint
        echo "release {{ABI}} $SELECTRICA_VERSION"
        printf '%s\0' "${ANDROID_HOME:-}" "${JAVA_HOME:-}" "${AAPT2:-}" "$(command -v node)"
        env -0 | LC_ALL=C sort -z | sed -znE '
          /^EXPO_PUBLIC_(TRACE|CATALOGUE)=/d
          /^(EXPO_PUBLIC_|NODE_ENV=|EXPO_NO_DOTENV=|EXPO_NO_CLIENT_ENV_VARS=|ORG_GRADLE_PROJECT_)/p
        '
        for file in .env .env.*; do
          if [[ -f "$file" ]]; then sha256sum "$file"; fi
        done
      } | sha256sum | cut -d ' ' -f 1
      ;;
    debug)
      {
        pnpm exec fingerprint fingerprint:generate --preset strict --platform android | node -p 'JSON.parse(require("fs").readFileSync(0)).hash'
        # @expo/fingerprint hashes only some of the files app.json names (not the monochrome icon), so
        # every asset counts: prebuild copies them into the native project.
        # A deleted asset is hashed as deleted, as in android-source-fingerprint, so it misses instead of failing.
        git ls-files -z --cached --others --exclude-standard -- assets | sort -zu |
          while IFS= read -r -d '' file; do
            if [[ -e "$file" ]]; then sha256sum -- "$file"; else echo "deleted $file"; fi
          done
        echo "debug {{ABI}} $SELECTRICA_VERSION"
        just --show android-build
        cat flake.lock
      } | sha256sum | cut -d ' ' -f 1
      ;;
    *) echo "android-fingerprint: MODE must be release or debug, not '{{MODE}}'" >&2; exit 2 ;;
    esac

# Build the app for one ABI into dist/android/selectrica-MODE.apk with a build record (Android shell)
[group: 'android']
[script('bash')]
android-build MODE="release" ABI="x86_64":
    set -euo pipefail
    # release: the JavaScript is bundled in, so the APK cold-launches without Metro.
    # debug: the APK loads its JavaScript from Metro; see README.md.
    # Both are signed with the debug key that prebuild generates; no signing material is in Git.
    # EXPO_PUBLIC_CATALOGUE=1, which android-loop sets, bundles the design system's catalogue in a release
    # build for the catalogue journey; the record says whether it is in. A store build never sets it.
    catalogue=false
    [[ "${EXPO_PUBLIC_CATALOGUE:-}" == 1 ]] && catalogue=true
    # EXPO_PUBLIC_TRACE=1, the default here, makes the app write its spans and logs to the device's log, where
    # android-test collects them into the run's evidence; EXPO_PUBLIC_TRACE=0 builds without it. A store build never
    # sets it, so it records nothing. The record says whether the trace is in.
    export EXPO_PUBLIC_TRACE="${EXPO_PUBLIC_TRACE:-1}"
    trace=false
    [[ "$EXPO_PUBLIC_TRACE" == 1 ]] && trace=true
    case "{{MODE}}" in
    release) variant=Release ;;
    debug) variant=Debug ;;
    *) echo "android-build: MODE must be release or debug, not '{{MODE}}'" >&2; exit 2 ;;
    esac
    # One ABI per build halves the native compile: x86_64 for the emulator, arm64-v8a for a physical device.
    case "{{ABI}}" in
    x86_64 | arm64-v8a) ;;
    *) echo "android-build: ABI must be x86_64 (emulator) or arm64-v8a (device), not '{{ABI}}'" >&2; exit 2 ;;
    esac
    if [[ -z "${ANDROID_HOME:-}" ]]; then
      echo "android-build: not in the Android shell; run: nix develop .#android -c just android-build" >&2
      exit 1
    fi

    # Read the source identity before building, so an edit made during the build makes
    # the record stale instead of silently describing a different tree.
    revision=$(git rev-parse HEAD)
    # The one reading of the version. Prebuild and Gradle each evaluate app.config.ts, which takes it from here.
    SELECTRICA_VERSION=$(just app-version)
    export SELECTRICA_VERSION
    source_fingerprint=$(just android-source-fingerprint)
    fingerprint=$(just android-fingerprint {{MODE}} {{ABI}} "$SELECTRICA_VERSION")
    if [[ -z "$(git status --porcelain)" ]]; then dirty=false; else dirty=true; fi
    app_id=$(node -p "require('./app.json').expo.android.package")
    out={{ANDROID_ARTIFACTS}}
    apk="{{ANDROID_ARTIFACT_STEM}}{{MODE}}.apk"
    record="{{ANDROID_ARTIFACT_STEM}}{{MODE}}.json"
    mkdir -p "$out"
    # Caches shared by every worktree of this user, so a fresh worktree reuses what another one built.
    # Set SELECTRICA_BUILD_CACHE to keep them on another disk.
    cache="{{SELECTRICA_CACHE}}"
    write_record() { # ORIGIN BUILT_FROM
      cat >"$record" <<JSON
    {
      "version": "$SELECTRICA_VERSION",
      "revision": "$revision",
      "dirty": $dirty,
      "sourceFingerprint": "$source_fingerprint",
      "fingerprint": "$fingerprint",
      "origin": "$1",
      "builtFrom": "$2",
      "mode": "{{MODE}}",
      "abi": "{{ABI}}",
      "catalogue": $catalogue,
      "trace": $trace,
      "appId": "$app_id",
      "apk": "$apk",
      "sha256": "$(sha256sum "$apk" | cut -d ' ' -f 1)"
    }
    JSON
      cat "$record"
    }

    cache_key="$fingerprint"
    if [[ "{{MODE}}" == release ]]; then
      cache_key="release-$fingerprint-$catalogue-$trace"
    fi
    if built_from=$(just _android-apk-cache-get "$cache_key" "$apk"); then
      echo "android-build: reused {{MODE}} APK from $built_from" >&2
      write_record reused "$built_from"
      exit 0
    fi

    # android/ is generated from app.json, app.config.ts and the config plugins, and is not in Git.
    CI=1 pnpm exec expo prebuild --platform android --no-install
    # Gradle's build cache for the Java, Kotlin and resource tasks, and ccache for the C++ of every native module.
    mkdir -p "$cache/gradle" "$cache/ccache"
    init="$cache/build-cache.init.gradle"
    printf 'beforeSettings { it.buildCache.local.directory = new File("%s") }\n' "$cache/gradle" >"$init"
    # CMake prefixes every compile with ccache; the worktree's path is rewritten to a relative one, so the
    # same source in another worktree hits. Files compiled with a precompiled header (reanimated, worklets,
    # expo-modules-core) stay uncacheable: the header embeds the worktree's absolute path.
    export CCACHE_DIR="$cache/ccache" CCACHE_BASEDIR="$PWD" CCACHE_NOHASHDIR=true
    export CMAKE_C_COMPILER_LAUNCHER=ccache CMAKE_CXX_COMPILER_LAUNCHER=ccache
    (cd android && ./gradlew "assemble$variant" -PreactNativeArchitectures={{ABI}} \
      --build-cache --init-script "$init")

    cp "android/app/build/outputs/apk/{{MODE}}/app-{{MODE}}.apk" "$apk"
    built_id=$("$AAPT2" dump packagename "$apk")
    if [[ "$built_id" != "$app_id" ]]; then
      echo "android-build: the APK is $built_id, but app.json asks for $app_id" >&2
      exit 1
    fi
    # Prebuild writes the version Android shows, and Gradle embeds the one the app itself reads.
    native_version=$("$AAPT2" dump badging "$apk" | sed -n "s/^package:.* versionName='\([^']*\)'.*/\1/p")
    embedded_version=$(unzip -p "$apk" assets/app.config | node -p 'JSON.parse(require("fs").readFileSync(0)).version')
    if [[ "$native_version" != "$SELECTRICA_VERSION" || "$embedded_version" != "$SELECTRICA_VERSION" ]]; then
      echo "android-build: the APK says $native_version to Android and $embedded_version to the app, not $SELECTRICA_VERSION" >&2
      exit 1
    fi
    write_record built "$revision"
    # Never publish a build if its inputs changed while Gradle was running.
    if [[ "$fingerprint" == "$(just android-fingerprint {{MODE}} {{ABI}})" ]]; then
      just _android-apk-cache-put "$cache_key" "$apk" "$revision"
    fi

# APKs shared by worktrees of this user
ANDROID_APK_CACHE := SELECTRICA_CACHE + "/apk"

# Copy the cached APK for FINGERPRINT to DEST and print the revision that built it; fail on a miss
[private]
[script('bash')]
_android-apk-cache-get FINGERPRINT DEST:
    set -euo pipefail
    # An entry is <cache>/<fingerprint>/ holding app.apk, its sha256 and the revision that built it.
    cache="{{ANDROID_APK_CACHE}}"
    [[ -d "$cache" ]] || exit 1
    exec 9>"$cache/.lock"
    flock -s 9
    entry="$cache/{{FINGERPRINT}}"
    [[ -f "$entry/app.apk" && -f "$entry/revision" && -f "$entry/sha256" ]] || exit 1
    revision=$(cat "$entry/revision")
    [[ "$revision" =~ ^[0-9a-f]{40}$ ]] || exit 1
    # Keep the last good local APK intact on a corrupt hit or an interrupted copy.
    dest={{quote(DEST)}}
    copy=$(mktemp "$dest.XXXXXX")
    trap 'rm -f "$copy"' EXIT
    cp "$entry/app.apk" "$copy"
    [[ "$(sha256sum "$copy" | cut -d ' ' -f 1)" == "$(cat "$entry/sha256")" ]] || exit 1
    mv -T "$copy" "$dest"
    # A hit counts as a use for eviction.
    touch "$entry"
    echo "$revision"

# Store APK, built from REVISION, as the cached APK for FINGERPRINT, keeping the most recent entries
[private]
[script('bash')]
_android-apk-cache-put FINGERPRINT APK REVISION:
    set -euo pipefail
    keep=5
    cache="{{ANDROID_APK_CACHE}}"
    entry="$cache/{{FINGERPRINT}}"
    # Staged under a temporary name and renamed, so a worktree reading the cache never sees half an entry.
    mkdir -p "$cache"
    staging=$(mktemp -d "$cache/.staging-XXXX")
    cp {{quote(APK)}} "$staging/app.apk"
    sha256sum {{quote(APK)}} | cut -d ' ' -f 1 >"$staging/sha256"
    echo {{quote(REVISION)}} >"$staging/revision"
    # Serialize publication and eviction against readers and other publishers.
    exec 9>"$cache/.lock"
    flock -x 9
    rm -rf "$entry"
    mv -T "$staging" "$entry" || rm -rf "$staging"
    ls -1dt "$cache"/*/ | tail -n +$((keep + 1)) | xargs --no-run-if-empty rm -rf

adb := "timeout --foreground -k 2 30 adb"
adb_probe := "timeout --foreground -k 2 10 adb"
adb_transfer := "timeout --foreground -k 2 120 adb"

# Every adb call runs through `timeout`. The one that finds no ADB server starts it, and that server outlives the
# recipe with all it inherits: a serial lock it kept would refuse that serial to every worktree.
adb_inherits_nothing := '''
timeout() { command timeout "$@" 3>&- 7>&-; }
'''

# Hold the serial lock through the entire journey, including evidence collection.
# Journey recipes call _android-install while they already hold this lock.
# `lockSerial` in packages/android-runner/src/provide-device.ts takes the same lock for the self-hosted suite: change both.
android_lock := adb_inherits_nothing + '''
lock_root="${XDG_RUNTIME_DIR:-/tmp}/selectrica-android-ports"
mkdir -p "$lock_root" || exit 8
key=$(printf '%s' "$serial" | sha256sum | cut -d ' ' -f 1)
exec 7>"$lock_root/device-$key" || exit 8
flock -n 7 || { echo "Android target $serial is busy with another install or journey" >&2; exit 8; }
'''

# For a recipe that android-command.ts runs: `ask` sends its client one line and reads the one-line answer. It fails
# when there is no client, or the client is gone.
# The lines and their answers are listed in packages/android-runner/src/launcher-channel.ts.
android_ask := '''
ask() {
  answer=""
  [[ -n "${ANDROID_LEASE_CHANNEL:-}" ]] || return 1
  { printf '%s\n' "$*" >&3; } 2>/dev/null && IFS= read -r answer <&3
}
'''

# Install the APK that android-build made from this source on SERIAL and cold-launch it (Android shell)
[group: 'android']
[script('bash')]
android-install SERIAL MODE="release":
    set -euo pipefail
    serial={{quote(SERIAL)}}
    {{android_lock}}
    just _android-install "$serial" {{quote(MODE)}}

[script('bash')]
_android-install SERIAL MODE:
    set -euo pipefail
    # Refuses, and changes nothing on the device, when the target is not one ready device,
    # when the APK is missing, altered or built from other source, or when installing would
    # need the app's data erased. It never uninstalls or clears data.
    {{adb_inherits_nothing}}
    serial="{{SERIAL}}"
    out={{ANDROID_ARTIFACTS}}
    apk="{{ANDROID_ARTIFACT_STEM}}{{MODE}}.apk"
    record="{{ANDROID_ARTIFACT_STEM}}{{MODE}}.json"
    refuse() {
      echo "android-install: $1" >&2
      exit 1
    }

    [[ -f "$apk" && -f "$record" ]] || refuse "no {{MODE}} build in $out; run: just android-build {{MODE}}"
    field() { node -p "require('./$record').$1"; }
    [[ "$(sha256sum "$apk" | cut -d ' ' -f 1)" == "$(field sha256)" ]] ||
      refuse "$apk does not match its build record; run: just android-build {{MODE}}"
    [[ "$(field fingerprint)" == "$(just android-fingerprint {{MODE}} "$(field abi)")" ]] ||
      refuse "$apk was built from $(field revision) (dirty: $(field dirty)), not from this source; run: just android-build {{MODE}}"
    # The digest ties the APK to its record, and android-build checked the record's app ID.
    app_id=$(field appId)

    state=$({{adb_probe}} devices | awk -v serial="$serial" 'NR > 1 && $1 == serial { print $2 }')
    case "$state" in
    device) ;;
    "") refuse "no target $serial; attached: $({{adb_probe}} devices | awk 'NR > 1 && NF { printf "%s(%s) ", $1, $2 }')" ;;
    *) refuse "target $serial is $state, not ready; run just android-doctor for the remedy" ;;
    esac

    # -r keeps the app's data. A signature mismatch fails here instead of being
    # resolved by uninstalling, which would erase that data.
    if ! result=$({{adb_transfer}} -s "$serial" install -r "$apk" 2>&1); then
      echo "$result" >&2
      refuse "install failed on $serial; if the installed $app_id has another signature, uninstall it yourself"
    fi
    {{adb}} -s "$serial" shell pm path "$app_id" | grep -q . || refuse "$app_id is not installed on $serial after install"

    echo "installed $apk ($(field revision), dirty: $(field dirty)) as $app_id on $serial"
    # Waits for a slow first launch, and names the cause and keeps evidence when the app does not open.
    node packages/android-runner/src/android-launch.ts "$serial" "$app_id"

# Run the Maestro journey test/android/FLOW.yaml on this worktree's target, with evidence (Android shell)
[group: 'android']
android-test FLOW="home" MODE="release" NETWORK="online":
    @node {{ANDROID_COMMAND}} test {{quote(FLOW)}} {{quote(MODE)}} {{quote(NETWORK)}}

[private]
[script('bash')]
_android-test FLOW MODE NETWORK:
    set -uo pipefail
    # Installs the APK android-build made from this source on this worktree's target, or on an
    # emulator leased for this run when it has none, runs one journey, and leaves its evidence in a new directory under
    # .android-target/run/tests/: summary.json, the Maestro report and output, the last
    # screen, the app's own logcat lines and its trace (trace.jsonl). NETWORK=offline runs it
    # with Wi-Fi and mobile data off, on an emulator only, and turns them back on afterwards. ANDROID_TEST_PASS, which
    # android-loop sets per catalogue pass, is the journey's PASS and names its screenshots.
    #
    # The exit status names what failed, so a broken setup never reads as a failing app:
    #   0 pass, 1 assertion (the app ran but the screen was wrong), 2 usage, 3 no-target,
    #   4 stale-build, 5 crash, 6 timeout, 7 missing-tool, 8 infrastructure.
    flow_name={{quote(FLOW)}}
    mode={{quote(MODE)}}
    network={{quote(NETWORK)}}
    flow="test/android/$flow_name.yaml"
    record="{{ANDROID_ARTIFACT_STEM}}$mode.json"
    flow_timeout=${ANDROID_TEST_TIMEOUT:-300}
    export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DISABLE_UPDATE_CHECK=true
    started_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
    started=$SECONDS

    run_dir=""
    outcome=""
    serial=""
    kind=""
    restore_network=0
    interrupted=false
    reconnects=0
    {{android_ask}}

    # Records the outcome and exits with its status; the EXIT trap collects the evidence.
    finish() {
      local status
      outcome=$1
      case "$outcome" in
      pass) status=0 ;; assertion) status=1 ;; usage) status=2 ;; no-target) status=3 ;;
      stale-build) status=4 ;; crash) status=5 ;; timeout) status=6 ;; missing-tool) status=7 ;;
      *) status=8 ;;
      esac
      shift
      for line in "$@"; do printf 'android-test: %s\n' "$line" >&2; done
      exit "$status"
    }

    # --- Preconditions, checked before the device is touched ---------------------------------

    [[ -f "$flow" ]] || finish usage "no journey $flow; the journeys are: $(cd test/android && ls -- *.yaml)"
    [[ "$network" == online || "$network" == offline ]] || finish usage "NETWORK must be online or offline, not '$network'"
    [[ -n "${ANDROID_HOME:-}" ]] || finish missing-tool "not in the Android shell; run: nix develop .#android -c just android-test"
    for tool in adb maestro node timeout; do
      command -v "$tool" >/dev/null || finish missing-tool "$tool is not on PATH; run: just android-doctor"
    done

    # These mirror android-install's refusals. android-install exits 1 for every refusal, so
    # they are repeated here to name the outcome, and before an emulator is booted for nothing.
    # A change to a rule there must be made here too.
    apk="{{ANDROID_ARTIFACT_STEM}}$mode.apk"
    [[ -f "$apk" && -f "$record" ]] || finish stale-build "no $mode build" "run: just android-build $mode"
    field() { node -p "require('./$record').$1"; }
    [[ "$(sha256sum "$apk" | cut -d ' ' -f 1)" == "$(field sha256)" ]] ||
      finish stale-build "$apk does not match its build record" "run: just android-build $mode"
    [[ "$(field fingerprint)" == "$(just android-fingerprint "$mode" "$(field abi)")" ]] ||
      finish stale-build "the $mode APK was built from $(field revision) (dirty: $(field dirty)), not from this source" \
        "run: just android-build $mode"
    app_id=$(field appId)

    # --- The target and this run's turn on the host ------------------------------------------

    ask device || finish no-target "a journey needs the client that gets it a target" "run: just android-diagnostics"
    [[ "$answer" == granted\ * ]] || finish no-target "no target could be obtained; see above"
    read -r _ _ lease_id <<<"$answer"
    # shellcheck disable=SC1091
    source .android-target/target.env
    serial=$ANDROID_SERIAL
    kind=$ANDROID_TARGET_KIND
    {{android_lock}}
    state=$({{adb_probe}} devices | awk -v s="$serial" '$1 == s { print $2 }')
    [[ "$state" == device ]] || finish no-target "$serial is ${state:-absent}, not ready" "run: just android-status"
    if [[ "$network" == offline && "$kind" != emulator ]]; then
      finish usage "NETWORK=offline needs this worktree's emulator; it does not change a physical device's network"
    fi

    # --- Evidence directory, filled on every exit from here on ------------------------------

    mkdir -p "$ANDROID_RUN_DIR/tests"
    run_dir=$(mktemp -d "$ANDROID_RUN_DIR/tests/$(date -u +%Y%m%dT%H%M%SZ)-$flow_name-XXXX")
    ask evidence "$run_dir" || true
    # The device clock in the form logcat -T accepts; the backslash keeps the space through adb shell.
    device_start=$({{adb}} -s "$serial" shell date +'%m-%d\ %H:%M:%S.000' | tr -d '\r')

    restore_network_if_changed() {
      if [[ "$restore_network" == 1 ]]; then
        {{adb}} -s "$serial" shell svc wifi enable >/dev/null 2>&1
        {{adb}} -s "$serial" shell svc data enable >/dev/null 2>&1
      fi
    }

    # The only exit handler from here on: undo the network change, then collect the evidence.
    on_exit() {
      local exit_status=$? uid
      # `just` passes a SIGTERM on that its process group already got. The second one must not cut the evidence short.
      trap - EXIT
      trap '' INT TERM
      [[ -n "$outcome" ]] || outcome=infrastructure
      restore_network_if_changed
      # The screen as the run left it, also when Maestro stopped before its own screenshot.
      {{adb}} -s "$serial" exec-out screencap -p >"$run_dir/last-screen.png" 2>/dev/null || rm -f "$run_dir/last-screen.png"
      # Only the app's own lines since the run began, bounded, with credential-looking values
      # masked. Other apps' lines and the device's are not collected.
      # packages/android-runner/src/redact.ts masks the logs of a failed launch and of android-logs by the same rule.
      # Change both together.
      uid=$({{adb}} -s "$serial" shell pm list packages -U "$app_id" 2>/dev/null | sed -nE "s/^package:$app_id uid:([0-9]+).*/\1/p" | tr -d '\r')
      if [[ -n "$uid" ]]; then
        # The app's spans and logs for this run, one JSON record per line, from a build with the trace in
        # (android-build's EXPO_PUBLIC_TRACE). The device keeps them only in its log, which Android bounds.
        {{adb}} -s "$serial" logcat -d -v raw -T "$device_start" --uid "$uid" 2>/dev/null |
          sed -n 's/^.*selectrica-trace //p' >"$run_dir/trace.jsonl"
        {{adb}} -s "$serial" logcat -d -v threadtime -T "$device_start" --uid "$uid" 2>/dev/null |
          grep -v 'selectrica-trace ' |
          tail -n 500 |
          sed -E -e 's/(bearer )[^ ,;"]+/\1<redacted>/Ig' \
            -e 's/((authorization|token|password|secret|api[_-]?key|cookie)"?[=: ]+)[^ ,;"]+/\1<redacted>/Ig' \
            >"$run_dir/logcat.txt"
      fi
      SUMMARY="$run_dir/summary.json" FLOW="$flow_name" OUTCOME="$outcome" EXIT_STATUS="$exit_status" \
        SERIAL="$serial" KIND="$kind" NETWORK="$network" MODE="$mode" RECORD="$record" \
        STARTED_AT="$started_at" ELAPSED="$((SECONDS - started))" LEASE_ID="$lease_id" \
        INTERRUPTED="$interrupted" RECONNECTS="$reconnects" node -e '
        const env = process.env;
        const build = JSON.parse(require("fs").readFileSync(env.RECORD, "utf8"));
        require("fs").writeFileSync(env.SUMMARY, JSON.stringify({
          flow: env.FLOW,
          outcome: env.OUTCOME,
          exitStatus: Number(env.EXIT_STATUS),
          interrupted: env.INTERRUPTED === "true",
          automaticRetries: { maestro: Number(env.RECONNECTS) },
          runId: env.ANDROID_RUN_ID,
          requestId: env.ANDROID_REQUEST_ID,
          leaseId: env.LEASE_ID === "none" ? null : env.LEASE_ID,
          target: { serial: env.SERIAL, kind: env.KIND },
          network: env.NETWORK,
          build: { mode: env.MODE, revision: build.revision, dirty: build.dirty,
            sourceFingerprint: build.sourceFingerprint, fingerprint: build.fingerprint, origin: build.origin, appId: build.appId, sha256: build.sha256, trace: build.trace ?? false },
          startedAt: env.STARTED_AT,
          elapsedSeconds: Number(env.ELAPSED),
        }, null, 2) + "\n");
      '
      # On stdout, for callers: android-loop reads the evidence directory from this line.
      echo "evidence: $run_dir"
      echo "android-test: $outcome in $((SECONDS - started))s; evidence: $run_dir" >&2
      exit "$exit_status"
    }
    trap on_exit EXIT
    trap 'interrupted=true; finish infrastructure "interrupted"' INT TERM

    # --- Install the build and prove the device holds that exact APK ------------------------

    just _android-install "$serial" "$mode" >"$run_dir/install.log" 2>&1 ||
      finish infrastructure "install failed; read $run_dir/install.log"
    installed=$({{adb}} -s "$serial" shell pm path "$app_id" | sed -n 's/^package://p' | head -n 1 | tr -d '\r')
    {{adb_transfer}} -s "$serial" pull "$installed" "$run_dir/installed.apk" >/dev/null 2>&1 ||
      finish infrastructure "could not read back the installed APK from $serial"
    if [[ "$(sha256sum "$run_dir/installed.apk" | cut -d ' ' -f 1)" != "$(field sha256)" ]]; then
      finish stale-build "the APK on $serial is not the $mode build of this source"
    fi
    rm -f "$run_dir/installed.apk"

    # These journeys start at setup. Never erase a physical device or a stale target's data.
    if [[ "$kind" == emulator && ( "$flow_name" == home || "$flow_name" == catalogue || "$flow_name" == catalogue-themes ) ]]; then
      just android-status >/dev/null || finish no-target "cannot verify this worktree's emulator"
      {{adb}} -s "$serial" shell pm clear "$app_id" | grep -q '^Success' ||
        finish infrastructure "could not reset $app_id on $serial"
    fi

    if [[ "$network" == offline ]]; then
      restore_network=1
      if ! {{adb}} -s "$serial" shell svc wifi disable || ! {{adb}} -s "$serial" shell svc data disable; then
        finish infrastructure "could not take $serial offline"
      fi
    fi

    # --- Run the journey ----------------------------------------------------------------------

    # Maestro opens every attached device when targeting a physical phone. Beside a device that stays offline, its journey ends as infrastructure.
    wait_for_neighbours() {
      local end=$((SECONDS + 60)) told=""
      while {{adb_probe}} devices | grep '[[:space:]]offline$' >/dev/null && ((SECONDS < end)); do
        [[ -n "$told" ]] || echo "android-test: waiting up to 60s for an offline device, which Maestro cannot start beside" >&2
        told=1
        sleep 0.5
      done
    }

    # The standalone journey shares its driver with Vitest. The daemon records a retry before it starts.
    for attempt in 1 2; do
      [[ "$kind" == emulator ]] || wait_for_neighbours
      verdict=$(node test/device/standalone.ts "$serial" "$app_id" "$flow_name" "$run_dir" \
        "$device_start" "$flow_timeout" "$attempt") || finish infrastructure "Maestro driver failed; see $run_dir"
      if [[ "$verdict" == pass ]]; then finish pass; fi
      if [[ "$verdict" != retry ]]; then
        finish "$verdict" "see last-screen.png, and maestro.log of the flow that failed, in $run_dir"
      fi
      reconnects=1
      ask retry maestro 2 "could not reach $serial" || true
      # A journey of several flows keeps these in a directory for each.
      find "$run_dir" -name maestro.log -execdir mv {} maestro-attempt-1.log \;
      find "$run_dir" -name report.xml -execdir mv {} report-attempt-1.xml \;
    done
    finish infrastructure "Maestro could not reach $serial"

# Set this worktree's target to one appearance the catalogue journey records: light, dark, or default to undo it
# (Android shell)
[group: 'android']
[script('bash')]
android-appearance PASS:
    set -euo pipefail
    # Each pass starts from the phone's default and sets the night mode, read on API 37 (Settings > Display > Dark
    # theme). The app follows it without a restart.
    [[ -f .android-target/target.env ]] || { echo "android-appearance: no target; run: just android-start" >&2; exit 3; }
    # shellcheck disable=SC1091
    source .android-target/target.env
    on() { {{adb}} -s "$ANDROID_SERIAL" shell "$@"; }
    on cmd uimode night no >/dev/null
    case {{quote(PASS)}} in
    light | default) ;;
    dark) on cmd uimode night yes >/dev/null ;;
    *) echo "android-appearance: PASS must be light, dark or default" >&2; exit 2 ;;
    esac

# Where android-profile and android-trace keep their reports and traces; local, never in Git
ANDROID_PROFILE_DIR := ".android-target/profile"

# Time cold launches of the installed app on this worktree's target, to initial display (Android shell)
[group: 'android']
android-profile MODE="release" RUNS="10" WARMUP="1":
    @node {{ANDROID_COMMAND}} profile {{quote(MODE)}} {{quote(RUNS)}} {{quote(WARMUP)}}

[private]
[script('bash')]
_android-profile MODE RUNS WARMUP:
    set -euo pipefail
    # Workload: a cold launch of MainActivity, timed to its initial display (TTID) by the
    # activity manager (`am start -W`, TotalTime). -S kills the process first, so every launch
    # starts a new process; the file cache stays warm, since dropping it needs root.
    # The first WARMUP launches are run and discarded. A launch that fails or reports no time
    # is recorded as missing, never as a number, and any missing sample fails the recipe.
    # No other run and no boot shares the host while this recipe has its turn.
    runs={{RUNS}}
    warmup={{WARMUP}}
    [[ "$runs" =~ ^[1-9][0-9]*$ && "$warmup" =~ ^[0-9]+$ ]] ||
      { echo "android-profile: RUNS must be a positive number and WARMUP a number" >&2; exit 2; }
    target=$(just _android-profile-target {{MODE}} android-profile)
    source "$target"
    field() { node -p "require('./$record').$1"; }
    {{android_ask}}

    launch_ms() {
      local out
      out=$({{adb}} shell am start -W -S -n "$app_id/.MainActivity" 2>&1 | tr -d '\r') || true
      if grep -q '^Status: ok' <<<"$out"; then
        sed -nE 's/^TotalTime: ([0-9]+)$/\1/p' <<<"$out"
      fi
    }

    for ((i = 1; i <= warmup; i++)); do launch_ms >/dev/null; done
    samples=()
    for ((i = 1; i <= runs; i++)); do
      ms=$(launch_ms)
      samples+=("${ms:-null}")
      echo "launch $i/$runs: ${ms:-missing}${ms:+ ms}"
    done
    {{adb}} shell am force-stop "$app_id"

    timed=$(printf '%s\n' "${samples[@]}" | grep -E '^[0-9]+$' | sort -n || true)
    count=$(grep -c . <<<"$timed" || true)
    missing=$((runs - count))
    if ((count == 0)); then
      median=null
    else
      # The middle sample, or the mean of the two middle samples for an even count.
      median=$(awk -v n="$count" '{ v[NR] = $1 } END { print (n % 2) ? v[(n + 1) / 2] : (v[n / 2] + v[n / 2 + 1]) / 2 }' <<<"$timed")
    fi

    # A physical device has a renderer of its own. An emulator without renderer.env renders in software.
    renderer=device
    if [[ "$ANDROID_TARGET_KIND" == emulator ]]; then
      ANDROID_GPU_ACTUAL=software
      if [[ -f .android-target/renderer.env ]]; then source .android-target/renderer.env; fi
      renderer=$ANDROID_GPU_ACTUAL
    fi

    report="$profile_dir/launch-$(date -u +%Y%m%dT%H%M%SZ)-$$.json"
    raw=$(IFS=,; echo "${samples[*]}")
    cat >"$report" <<JSON
    {
      "workload": "cold launch of $app_id/.MainActivity to initial display (am start -W -S, TotalTime)",
      "kind": "$kind",
      "target": "$ANDROID_TARGET_KIND",
      "renderer": "$renderer",
      "device": "$model",
      "os": "$os",
      "mode": "{{MODE}}",
      "revision": "$(field revision)",
      "dirty": $(field dirty),
      "apkSha256": "$(field sha256)",
      "warmup": $warmup,
      "runs": $runs,
      "missing": $missing,
      "samplesMs": [$raw],
      "medianMs": $median,
      "runId": "$ANDROID_RUN_ID",
      "requestId": "$ANDROID_REQUEST_ID",
      "reservationId": "$ANDROID_REQUEST_ID",
      "leaseId": $lease_json
    }
    JSON
    ask evidence "$report" || true
    cat "$report"
    echo "report: $report ($kind)"
    if ((missing > 0)); then
      echo "android-profile: $missing of $runs launches gave no time; the result is inconclusive" >&2
      exit 1
    fi
    # The launch budget in perf-budgets.json holds only on its own target class, renderer and build mode;
    # diagnostic runs elsewhere can still report a median.
    budget() { node -p "require('./perf-budgets.json').launch.$1"; }
    if [[ "$ANDROID_TARGET_KIND" != "$(budget target)" || "$renderer" != "$(budget renderer)" || "{{MODE}}" != "$(budget mode)" ]]; then
      echo "budget: not checked; it holds for mode $(budget mode) on target $(budget target) with renderer $(budget renderer), this run is {{MODE}} on $ANDROID_TARGET_KIND with renderer $renderer"
      if [[ "${ANDROID_REQUIRE_LAUNCH_BUDGET:-}" == 1 ]]; then
        echo "release-regression: the release candidate needs a checked launch budget" >&2
        exit 1
      fi
      exit 0
    fi
    limit=$(budget medianMs)
    if awk -v m="$median" -v l="$limit" 'BEGIN { exit !(m > l) }'; then
      echo "android-profile: the median, $median ms, is over the launch budget of $limit ms in perf-budgets.json" >&2
      exit 1
    fi
    echo "budget: median $median ms, within the launch budget of $limit ms"

# Compare two android-profile reports, BASE and CANDIDATE, of two revisions on the same target, mode, runs and warmup
[group: 'android']
android-profile-compare BASE CANDIDATE:
    node .agents/skills/android-profile/scripts/profile-compare.ts {{quote(BASE)}} {{quote(CANDIDATE)}}

# Record one Perfetto trace of a cold launch, to inspect a slow run in ui.perfetto.dev (Android shell)
[group: 'android']
android-trace MODE="release" DURATION="10":
    @node {{ANDROID_COMMAND}} trace {{quote(MODE)}} {{quote(DURATION)}}

[private]
[script('bash')]
_android-trace MODE DURATION:
    set -euo pipefail
    # The trace stays on this machine: it is pulled into the profile directory, deleted from
    # the device, and only the newest five are kept. An interrupted run stops the on-device
    # recording and deletes its file.
    # No other run and no boot shares the host while this recipe has its turn.
    [[ "{{DURATION}}" =~ ^[1-9][0-9]?$ ]] || { echo "android-trace: DURATION must be 1-99 seconds" >&2; exit 2; }
    target=$(just _android-profile-target {{MODE}} android-trace)
    source "$target"
    field() { node -p "require('./$record').$1"; }
    {{android_ask}}
    name="launch-$(date -u +%Y%m%dT%H%M%SZ).perfetto-trace"
    remote="/data/misc/perfetto-traces/$name"
    tracer=""

    clean_up() {
      local exit_status=$?
      trap - EXIT
      trap '' INT TERM
      [[ -n "$tracer" ]] && {{adb}} shell kill "$tracer" >/dev/null 2>&1 || true
      {{adb}} shell rm -f "$remote" >/dev/null 2>&1 || true
      exit "$exit_status"
    }
    trap clean_up EXIT
    trap 'exit 130' INT TERM

    {{adb}} shell am force-stop "$app_id"
    # --background returns before tracing is live, which would miss the start of the launch.
    # --background-wait (Android 14, API 34) returns once it is; older devices get a fixed wait.
    sdk=$({{adb}} shell getprop ro.build.version.sdk | tr -d '\r')
    if ((sdk >= 34)); then background=--background-wait; else background=--background; fi
    tracer=$({{adb}} shell perfetto "$background" --txt -o "$remote" -t "{{DURATION}}s" -b 32mb \
      -a "$app_id" sched freq idle am wm gfx view binder_driver dalvik | tr -d '\r')
    [[ "$tracer" =~ ^[0-9]+$ ]] || { echo "android-trace: perfetto did not start: $tracer" >&2; exit 1; }
    [[ "$background" == --background-wait ]] || sleep 2
    {{adb}} shell am start -W -n "$app_id/.MainActivity" | tr -d '\r' | grep -E '^(Status|TotalTime)'
    # Perfetto writes the file when its duration ends.
    while {{adb}} shell kill -0 "$tracer" 2>/dev/null; do sleep 1; done
    # perfetto has exited; clean_up must not kill a PID the device may have reused.
    tracer=""
    {{adb_transfer}} pull "$remote" "$profile_dir/$name" >/dev/null
    ask evidence "$profile_dir/$name" || true
    ls -1t "$profile_dir"/*.perfetto-trace | tail -n +6 | xargs --no-run-if-empty rm -f
    echo "trace: $profile_dir/$name ($kind); open it in https://ui.perfetto.dev"

# Check that this worktree's target runs the build of this source; print a file to source
[private]
[script('bash')]
_android-profile-target MODE CALLER:
    set -euo pipefail
    # Prints the path of a shell file of values (ANDROID_SERIAL, record, app_id, kind, model,
    # os, profile_dir, lease_json), once the caller has its target and its turn, and after refusing a stale build or an app that does not match it.
    refuse() { echo "{{CALLER}}: $1" >&2; exit 1; }
    [[ -n "${ANDROID_HOME:-}" ]] || refuse "not in the Android shell; run: nix develop .#android -c just {{CALLER}}"
    record="{{ANDROID_ARTIFACT_STEM}}{{MODE}}.json"
    [[ -f "$record" ]] || refuse "no {{MODE}} build; run: just android-build {{MODE}}"
    field() { node -p "require('./$record').$1"; }
    [[ "$(field fingerprint)" == "$(just android-fingerprint {{MODE}} "$(field abi)")" ]] ||
      refuse "the {{MODE}} build is not of this source; run: just android-build {{MODE}} and android-install"
    {{android_ask}}
    ask device || refuse "it needs the client that gets it a target; run: just android-diagnostics"
    [[ "$answer" == granted\ * ]] || refuse "no target could be obtained; see above"
    read -r _ target_age lease_id <<<"$answer"
    source .android-target/target.env
    # An emulator booted for this run has no build of this source on it yet.
    if [[ "$target_age" == fresh ]]; then
      serial=$ANDROID_SERIAL
      {{android_lock}}
      just _android-install "$serial" {{MODE}} >&2 || refuse "could not install the {{MODE}} build on $serial"
    fi
    [[ "$({{adb}} get-state 2>/dev/null)" == device ]] || refuse "$ANDROID_SERIAL is not ready; run: just android-status"
    app_id=$(field appId)
    installed=$({{adb}} shell pm path "$app_id" | tr -d '\r' | sed -n 's/^package://p' | head -n 1)
    [[ -n "$installed" ]] || refuse "$app_id is not installed; run: just android-install $ANDROID_SERIAL {{MODE}}"
    [[ "$({{adb}} shell sha256sum "$installed" | cut -d ' ' -f 1)" == "$(field sha256)" ]] ||
      refuse "the installed $app_id is not this {{MODE}} build; run: just android-install $ANDROID_SERIAL {{MODE}}"

    # Only a release build on a physical device measures the app; anything else is diagnostic.
    if [[ "$ANDROID_TARGET_KIND" == device && "{{MODE}}" == release ]]; then kind=measurement; else kind=diagnostic; fi
    profile_dir="$PWD/{{ANDROID_PROFILE_DIR}}"
    mkdir -p "$profile_dir"
    env_file="$profile_dir/target.sh"
    # The quotes of lease_json are escaped, so they are still there for the report once a caller sources the file.
    {
      cat .android-target/target.env
      printf 'record=%q\n' "$record"
      if [[ "$lease_id" == none ]]; then echo 'lease_json=null'; else printf 'lease_json=\\"%s\\"\n' "$lease_id"; fi
      printf 'app_id=%q\nkind=%q\nprofile_dir=%q\n' "$app_id" "$kind" "$profile_dir"
      printf 'model=%q\n' "$({{adb}} shell getprop ro.product.manufacturer | tr -d '\r') $({{adb}} shell getprop ro.product.model | tr -d '\r')"
      printf 'os=%q\n' "Android $({{adb}} shell getprop ro.build.version.release | tr -d '\r') (API $({{adb}} shell getprop ro.build.version.sdk | tr -d '\r'))"
    } >"$env_file"
    echo "$env_file"


# Runs an Android command through the client of the shared android-runner-daemon, which records it
ANDROID_COMMAND := "packages/android-runner/src/android-command.ts"

# Complete host checks (--recheck forces fresh checks), then run the journey on save or --once (Android shell)
[group: 'android']
android-loop *FLAGS:
    node {{ANDROID_COMMAND}} loop {{FLAGS}}

# Validate a release candidate on a quiet host, including the cold-launch budget (Android shell)
[group: 'android']
release-regression:
    just test-tier acceptance
    just check-bundle-size
    ANDROID_GPU=software ANDROID_REQUIRE_LAUNCH_BUDGET=1 just android-loop --once --mode release --flow home --profile

# Boot this worktree's headless emulator, or select the physical device SERIAL (Android shell)
[group: 'android']
android-start SERIAL="":
    @node {{ANDROID_COMMAND}} start {{SERIAL}}

# Report this worktree's target, its ADB state and boot readiness (Android shell)
[group: 'android']
android-status:
    @node {{ANDROID_COMMAND}} status

# Stop this worktree's emulator, or release its physical device, and free its ports (Android shell)
[group: 'android']
android-stop:
    @node {{ANDROID_COMMAND}} stop

# Report the android-runner-daemon's state and its last EVENTS events, without starting one
[group: 'android']
android-diagnostics EVENTS="20":
    @node packages/android-runner/src/android-diagnostics.ts {{EVENTS}}

# Print the runner's events or metrics, or a run's emulator or device log; --follow keeps printing, no option prints help
[group: 'android']
[positional-arguments]
android-logs *FLAGS:
    @node packages/android-runner/src/android-logs.ts "$@"

# Launch one Android job per worktree at once and record time, pressure and leftovers: --job <worktree>=<scenario> (Android shell)
[group: 'android']
[positional-arguments]
android-trial *FLAGS:
    @node packages/android-runner/src/android-trial.ts "$@"

# Which renderer this host offers an emulator, and which one an emulator log says it got.
[private]
_android-gpu ACTION LOG="":
    #!/usr/bin/env bash
    # The answers are one line each, the first word being the verdict:
    #
    #   env         NAME=value lines that let `-gpu host` find a GL driver
    #   detect      hardware <adapter>, or none <reason>
    #   read LOG    host <adapter>, software <adapter>, failed <reason> when the emulator says that
    #               its graphics failed, unfinished <reason> when it began to start its renderer and
    #               never named an adapter, or unknown. A running emulator can still finish; once it
    #               is gone or out of time, unfinished is a graphics failure too.
    set -euo pipefail

    ACTION={{quote(ACTION)}}
    LOG={{quote(LOG)}}

    # A software renderer names itself. Anything else is hardware, whoever made it.
    SOFTWARE='swiftshader|llvmpipe|lavapipe|softpipe|swrast|software rasterizer'

    # The emulator comes from Nix, whose loader does not look in /usr/lib, so it cannot load the
    # host's own GL drivers. NixOS puts loadable ones in /run/opengl-driver; elsewhere the Android
    # shell brings Mesa's. A driver the caller has already chosen wins.
    driver_env() {
      # The emulator reaches the driver through GLX. EGL would do without an X display, but emulator
      # 37.3.10 then gives ANGLE desktop shaders it cannot compile, and every frame is black.
      echo ANDROID_EGL_ON_EGL=0
      if [[ -d /run/opengl-driver || -n "${__GLX_VENDOR_LIBRARY_NAME:-}" ]]; then return; fi
      echo "LD_LIBRARY_PATH=$ANDROID_GPU_DRIVERS/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
      echo "VK_ADD_DRIVER_FILES=${VK_ADD_DRIVER_FILES:-$ANDROID_GPU_DRIVERS/share/vulkan/icd.d}"
    }

    detect() {
      local settings adapter
      mapfile -t settings < <(driver_env)
      adapter=$(env "${settings[@]}" timeout -k 2 10 glxinfo -B 2>/dev/null |
        sed -n 's/^OpenGL renderer string: //p' | head -n 1) || true
      if [[ -z "${DISPLAY:-}" ]]; then
        echo "none DISPLAY is unset, and the emulator reaches the GPU only through an X display"
      elif [[ -z "$adapter" ]]; then
        echo "none no GLX driver starts on display $DISPLAY"
      elif grep -qiE "$SOFTWARE" <<<"$adapter"; then
        echo "none the only GLX driver is software: $adapter"
      else
        echo "hardware $adapter"
      fi
    }

    read_log() {
      local log adapter version vulkan problem graphics_error starting
      log=$(sed -E 's/^[A-Z_]+ +\| //' "$LOG")
      line_after() { sed -n "s/^$1//p" <<<"$log" | head -n 1; }
      adapter=$(sed -n '/^Graphics Adapter Vendor /d; s/^Graphics Adapter //p' <<<"$log" | head -n 1)
      version=$(line_after 'Graphics API Version ')
      vulkan=$(line_after 'Selecting Vulkan device: ')
      problem=$(grep -m 1 -E 'Could not initialize Opengl|android_startOpenglesRenderer failed|Could not start renderer|[Gg]fxstream backend.*(failed|could not|[Mm]ismatch)|Could not load gfxstream|androidEmuglConfigInit failed|Failed to initialize GL' <<<"$log" || true)

      # The emulator warns that way about some GPUs and then uses them all the same.
      graphics_error=$(sed -nE 's/^(ERROR|FATAL) +\| //p' "$LOG" | grep -v '^Your GPU cannot be used' |
        grep -m 1 -iE 'renderer|graphics|gpu|vulkan|gfxstream|opengl|\b(gl|egl|glx|gles)' || true)
      # What the emulator said from the start of its renderer on.
      starting=$(sed -n '/| Initializing gfxstream backend/,$p' "$LOG")

      # An explicit failure counts even after the adapter was named.
      if [[ -n "$problem" ]]; then
        echo "failed $problem"
      elif [[ -n "$adapter" && -n "$version" ]]; then
        # The emulator wraps the real name: "Android Emulator OpenGL ES Translator (<adapter>)".
        adapter=${adapter#Android Emulator OpenGL ES Translator (}
        if grep -qiE "$SOFTWARE" <<<"$adapter"; then printf 'software '; else printf 'host '; fi
        echo "${adapter%)}; $version; Vulkan ${vulkan:-none}"
      elif [[ -n "$graphics_error" ]]; then
        echo "unfinished $graphics_error"
      elif [[ -n "$starting" ]] && ! grep -v 'Your GPU cannot be used' <<<"$starting" | grep -qE '^(ERROR|FATAL) '; then
        # A driver that crashes leaves no message, only a log that stops here.
        echo "unfinished the emulator never named its graphics adapter"
      else
        echo unknown
      fi
    }

    case "$ACTION" in
    env) driver_env ;;
    detect) detect ;;
    read) read_log ;;
    *) echo "_android-gpu: unknown action '$ACTION'" >&2; exit 2 ;;
    esac

# The target lifecycle behind android-start, android-status and android-stop.
[private]
_android-target ACTION SERIAL="":
    #!/usr/bin/env bash
    # Each worktree owns one Android target. Its state lives in .android-target/ at the
    # worktree root, and target.env there is the contract for install and test commands.
    # It exports each value, so `source .android-target/target.env` is all a consumer needs:
    #
    #   ANDROID_SERIAL         the ADB serial; adb itself honours it, so `adb install` needs no -s
    #   ANDROID_TARGET_KIND    emulator (owned by this worktree) or device (only selected)
    #   ANDROID_EMULATOR_PORT  the emulator console port; ADB is on the next port (emulator only)
    #   ANDROID_EMULATOR_PID   the emulator process this worktree started (emulator only)
    #   RCT_METRO_PORT         the Metro port reserved for this worktree
    #   ANDROID_AVD_HOME       this worktree's writable AVD data (emulator only)
    #   ANDROID_TARGET_DIR, ANDROID_LOG_DIR, ANDROID_RUN_DIR  state, logs, per-run scratch
    #
    # ANDROID_GPU asks for a renderer: software, host, or auto (the default), which takes host when
    # `_android-gpu detect` finds hardware. renderer.env, next to target.env, says what a booted
    # emulator got. A snapshot fits only the renderer that made it, so each renderer has its baseline:
    #
    #   ANDROID_GPU_REQUESTED  software, host or auto
    #   ANDROID_GPU_ACTUAL     software or host, as the emulator's log says, or unknown
    #   ANDROID_GPU_ADAPTER    the GL adapter with its driver version, and the Vulkan device
    #   ANDROID_GPU_FALLBACK   why a host or auto request got software; empty otherwise
    #
    # An emulator needs a lease from the android-runner-daemon, which this launcher asks for
    # through its client. Ports are reserved under the lease, across worktrees, by atomic mkdir
    # under a lock directory shared by every worktree of this user. The shared ADB server is
    # never stopped, a physical device is never wiped, and stop only kills the emulator whose
    # PID this worktree recorded.
    #
    # An emulator boots from a fresh copy of the user's clean baseline. The daemon places the copy
    # and deletes it when the lease ends.
    set -euo pipefail
    # The daemon knows a worktree by its real path.
    cd -P .

    ACTION={{quote(ACTION)}}
    SERIAL={{quote(SERIAL)}}
    TARGET_DIR="$PWD/.android-target"
    TARGET_ENV="$TARGET_DIR/target.env"
    RENDERER_ENV="$TARGET_DIR/renderer.env"
    LOG_DIR="$TARGET_DIR/logs"
    RUN_DIR="$TARGET_DIR/run"
    AVD_HOME="$TARGET_DIR/avd"
    AVD_NAME=selectrica
    LOCK_ROOT="${ANDROID_LOCK_ROOT:-${XDG_RUNTIME_DIR:-/tmp}/selectrica-android-ports}"
    BOOT_TIMEOUT=${ANDROID_BOOT_TIMEOUT:-300}
    GPU_REQUESTED=${ANDROID_GPU:-auto}
    # What every emulator is started with; launch_emulator adds the renderer. Copies of one baseline
    # share a Wi-Fi identity, and the network emulators share by default drops all but one of them:
    # -WiFiPacketStream turns that network off.
    EMULATOR_FLAGS=(-no-window -no-audio -no-boot-anim -no-snapshot-save -feature -WiFiPacketStream)
    source .agents/skills/android-target/scripts/avd-baseline.sh

    die() {
      printf 'android-%s: %s\n' "$ACTION" "$1" >&2
      shift
      for remedy in "$@"; do printf '  -> %s\n' "$remedy" >&2; done
      exit 1
    }

    if [[ -z "${ANDROID_HOME:-}" ]]; then
      die "ANDROID_HOME is unset: not in the Android shell" "run: nix develop .#android -c just android-$ACTION"
    fi

    # Every adb call below runs through this. The first one may start the shared ADB server, which outlives
    # this command and would keep the client's channel and the locks it inherits: close them all.
    timeout() { command timeout "$@" 3>&- 6>&- 8>&- 9>&-; }

    # The ADB state of one serial: device, unauthorized, offline, or absent.
    adb_state() {
      {{adb_probe}} devices | awk -v s="$1" '$1 == s { print $2; found = 1 } END { if (!found) print "absent" }'
    }

    # Tells the client that runs this launcher which phase the command enters. Never fails the command.
    phase() {
      [[ -n "${ANDROID_PHASE_FILE:-}" ]] || return 0
      { printf '%s %s %s\n' "${EPOCHREALTIME/[.,]/}" "$1" "${2:-}" >>"$ANDROID_PHASE_FILE"; } 2>/dev/null || true
    }

    # Tells the user, and a log that outlives the terminal, how the AVD was prepared and booted.
    say() { printf '%s\n' "$1" | tee -a "$LOG_DIR/start.log"; }

    {{android_ask}}

    # Asks for something this start cannot go on without.
    must_ask() {
      ask "$@" || die "the client of this start is gone"
      [[ "$answer" == ok || "$answer" == "ok "* ]] || die "this emulator has no lease any more"
    }

    is_alive() { [[ -n "$1" ]] && kill -0 "$1" 2>/dev/null; }

    # A successful connect means something already listens on the port.
    port_is_free() { ! (: </dev/tcp/127.0.0.1/"$1") 2>/dev/null; }

    # Reserves a port for this worktree. A lock is live while its owner's target.env lists the
    # port under a port key, or while the start that took it still runs (the pid file holds that
    # start's PID, so it only covers a start in progress). Any other lock is stale and taken over.
    reserve_port() {
      local port=$1 lock="$LOCK_ROOT/$1" owner pid
      mkdir -p "$LOCK_ROOT"
      # One reservation at a time across worktrees, so that no other start sees a lock
      # half-written, or takes over a stale lock at the same moment. This runs in the
      # $(...) subshell of reserve_free_port, so the mutex is released when it returns.
      exec 9>"$LOCK_ROOT/.mutex"
      flock 9
      if ! mkdir "$lock" 2>/dev/null; then
        owner=$(cat "$lock/owner" 2>/dev/null || true)
        pid=$(cat "$lock/pid" 2>/dev/null || true)
        if is_alive "$pid" || grep -Eqs "^export (ANDROID_EMULATOR_PORT|RCT_METRO_PORT)=$port\$" "$owner/.android-target/target.env"; then
          return 1
        fi
        rm -rf "$lock"
        mkdir "$lock" 2>/dev/null || return 1
      fi
      printf '%s\n' "$PWD" >"$lock/owner"
      printf '%s\n' "$$" >"$lock/pid"
      echo "$port" >>"$RUN_DIR/reserved-ports"
    }

    release_ports() {
      local port
      [[ -f "$RUN_DIR/reserved-ports" ]] || return 0
      while read -r port; do
        if [[ "$(cat "$LOCK_ROOT/$port/owner" 2>/dev/null)" == "$PWD" ]]; then
          rm -rf "${LOCK_ROOT:?}/$port"
        fi
      done <"$RUN_DIR/reserved-ports"
      rm -f "$RUN_DIR/reserved-ports"
    }

    # Picks the first port in a range, stepping by STEP, whose every port in the
    # step is free and reservable.
    reserve_free_port() {
      local first=$1 last=$2 step=$3 port offset ok
      for ((port = first; port <= last; port += step)); do
        ok=1
        for ((offset = 0; offset < step; offset++)); do
          port_is_free $((port + offset)) || ok=0
        done
        [[ "$ok" == 1 ]] && reserve_port "$port" && {
          echo "$port"
          return 0
        }
      done
      return 1
    }

    load_target() {
      [[ -f "$TARGET_ENV" ]] || return 1
      # shellcheck disable=SC1090
      source "$TARGET_ENV"
    }

    # The recorded emulator PID, only while it still runs this worktree's AVD.
    owned_emulator_pid() {
      local pid=${ANDROID_EMULATOR_PID:-}
      is_alive "$pid" && grep -qs -- "$AVD_HOME" "/proc/$pid/environ" && echo "$pid"
    }

    # Whether a process ends within a number of seconds.
    ends_within() {
      local end=$((SECONDS + $2))
      while is_alive "$1"; do
        ((SECONDS < end)) || return 1
        sleep 0.2
      done
    }

    # Stops an emulator, more firmly each time, until its process is gone. Fails when it stays.
    stop_emulator() {
      local pid=$1
      {{adb_probe}} -s "$ANDROID_SERIAL" emu kill >/dev/null 2>&1 || true
      ends_within "$pid" 20 && return 0
      ask retry stop 2 "still running 20 s after emu kill" || true
      kill "$pid" 2>/dev/null || true
      ends_within "$pid" 5 && return 0
      ask retry stop 3 "still running 5 s after SIGTERM" || true
      kill -KILL "$pid" 2>/dev/null || true
      ends_within "$pid" 5
    }

    # Stops what this worktree owns and forgets the target. Safe to repeat.
    # It fails, and keeps the target, when the emulator cannot be stopped.
    stop_target() {
      local pid
      if ! load_target; then
        : # A start that was cut short can leave ports that no target names.
      elif [[ "$ANDROID_TARGET_KIND" == device ]]; then
        echo "released device $ANDROID_SERIAL; it keeps running and keeps its data"
      else
        pid=$(owned_emulator_pid || true)
        if [[ -n "$pid" ]]; then
          stop_emulator "$pid" || return 1
          echo "stopped emulator $ANDROID_SERIAL (pid $pid)"
        fi
      fi
      release_ports
      rm -f "$TARGET_ENV" "$RENDERER_ENV"
    }

    # Has the AVD of this worktree deleted, whose emulator is gone. The client says why when it is kept.
    discard_avd() {
      if ! ask discard-avd; then
        echo "the AVD in $AVD_HOME stays until the next start" >&2
        return 0
      fi
      [[ "$answer" == ok ]]
    }

    write_target() {
      # Exported and shell-quoted, so `source target.env` hands them to adb and Metro.
      {
        printf 'export ANDROID_SERIAL=%q\n' "$1"
        printf 'export ANDROID_TARGET_OWNER=%q\n' "${ANDROID_LOOP_OWNER:-}"
        printf 'export ANDROID_TARGET_KIND=%q\n' "$2"
        printf 'export ANDROID_EMULATOR_PORT=%q\n' "$3"
        printf 'export ANDROID_EMULATOR_PID=%q\n' "$4"
        printf 'export RCT_METRO_PORT=%q\n' "$5"
        printf 'export ANDROID_AVD_HOME=%q\n' "$AVD_HOME"
        printf 'export ANDROID_TARGET_DIR=%q\n' "$TARGET_DIR"
        printf 'export ANDROID_LOG_DIR=%q\n' "$LOG_DIR"
        printf 'export ANDROID_RUN_DIR=%q\n' "$RUN_DIR"
      } >"$TARGET_ENV.tmp"
      mv "$TARGET_ENV.tmp" "$TARGET_ENV"
    }

    # Sets gpu_mode, the renderer to launch with, and gpu_fallback, why it is not what was asked for.
    choose_renderer() {
      local found
      gpu_mode=software
      gpu_fallback=""
      case "$GPU_REQUESTED" in
      software) ;;
      host) gpu_mode=host ;;
      auto)
        found=$(just _android-gpu detect)
        if [[ "$found" == hardware\ * ]]; then gpu_mode=host; else gpu_fallback=${found#none }; fi
        ;;
      esac
      echo "renderer: $GPU_REQUESTED requested, launching with $gpu_mode${gpu_fallback:+ ($gpu_fallback)}"
    }

    # A phase detail holds only these characters, and at most 200 of them.
    phase_text() { printf '%s' "$1" | LC_ALL=C tr -cs '[:alnum:]_.,:-' ' ' | cut -c 1-190; }

    # Publishes the renderer a booted emulator reports in its log.
    write_renderer() {
      local verdict actual adapter=""
      verdict=$(just _android-gpu read "$LOG_DIR/emulator.log")
      case "$verdict" in
      host\ * | software\ *)
        actual=${verdict%% *}
        adapter=${verdict#* }
        ;;
      *) actual=unknown ;;
      esac
      {
        printf 'export ANDROID_GPU_REQUESTED=%q\n' "$GPU_REQUESTED"
        printf 'export ANDROID_GPU_ACTUAL=%q\n' "$actual"
        printf 'export ANDROID_GPU_ADAPTER=%q\n' "$adapter"
        printf 'export ANDROID_GPU_FALLBACK=%q\n' "$gpu_fallback"
      } >"$RENDERER_ENV.tmp"
      mv "$RENDERER_ENV.tmp" "$RENDERER_ENV"
    }

    # One line about the renderer of this worktree's emulator. One started before renderer.env
    # existed renders in software.
    describe_renderer() {
      local ANDROID_GPU_REQUESTED=software ANDROID_GPU_ACTUAL=software ANDROID_GPU_ADAPTER="" ANDROID_GPU_FALLBACK=""
      # shellcheck disable=SC1090
      if [[ -f "$RENDERER_ENV" ]]; then source "$RENDERER_ENV"; fi
      echo "renderer requested $ANDROID_GPU_REQUESTED, actual $ANDROID_GPU_ACTUAL${ANDROID_GPU_FALLBACK:+, fallback: $ANDROID_GPU_FALLBACK}, adapter: ${ANDROID_GPU_ADAPTER:-unknown}"
    }

    # Runs adb for at most $2 seconds, and never past the time $1.
    adb_until() {
      local allowed=$(($1 - SECONDS))
      if ((allowed > $2)); then allowed=$2; fi
      ((allowed > 0)) || return 1
      shift 2
      timeout --foreground -s KILL "$allowed" adb "$@"
    }

    # Names in slot $1 the process $2 that holds the lease's place, for launchers that know no daemon.
    # One of those takes the slot when it names a dead emulator, so this start may have lost its place.
    hold_slot() {
      local holder
      flock -w 5 8 || die "emulator slot allocation is busy"
      holder=$(cat "$LOCK_ROOT/slot-$1" 2>/dev/null || true)
      [[ "$holder" == $$ || "$holder" == "$pid" ]] ||
        die "another start took this emulator's place when it failed to boot" "run: just android-start, to wait in line again"
      echo "$2" >"$LOCK_ROOT/slot-$1"
      flock -u 8
    }

    # Boots this worktree's AVD on $port with the renderer $gpu_mode and the given extra flags, and
    # publishes it as the target. Sets pid. The shell around the emulator outlives this start and
    # writes how the emulator ended, which the daemon reports with the lease.
    launch_emulator() {
      local launched gpu_flag=swiftshader_indirect gpu_env=()
      if [[ "$gpu_mode" == host ]]; then
        gpu_flag=host
        mapfile -t gpu_env < <(just _android-gpu env)
      fi
      rm -f "$RUN_DIR/emulator.exit"
      # shellcheck disable=SC2016
      read -r launched < <(
        ANDROID_AVD_HOME="$AVD_HOME" exec setsid bash -c '
          log=$1 ended=$2
          shift 2
          "$@" >"$log" 2>&1 </dev/null &
          pid=$!
          echo "$pid"
          exec >/dev/null
          status=0
          wait "$pid" || status=$?
          echo "$pid $status" >"$ended"
        ' emulator-shell "$LOG_DIR/emulator.log" "$RUN_DIR/emulator.exit" \
          env "${gpu_env[@]}" emulator -avd "$AVD_NAME" -port "$port" "${EMULATOR_FLAGS[@]}" -gpu "$gpu_flag" "$@" \
          2>/dev/null </dev/null 3>&- 6>&- 8>&-
      )
      write_target "emulator-$port" emulator "$port" "$launched" "$metro"
      hold_slot "$slot" "$launched"
      pid=$launched
      must_ask booting "$pid" "emulator-$port" "$boots"
    }

    # Ends the emulator that failed to boot and keeps its slot. Its log stays for the caller to move.
    clear_failed_boot() {
      hold_slot "$slot" $$
      if load_target && owned_emulator_pid >/dev/null; then kill -KILL "$pid" 2>/dev/null || true; fi
      ends_within "$pid" 5 || die "previous emulator is still running"
    }

    # Makes way for another boot: reports the retry (step, attempt, reason), keeps the log and pauses $4 seconds.
    before_retry() {
      must_ask retry "$1" "$2" "$3"
      mv "$LOG_DIR/emulator.log" "$LOG_DIR/emulator-first.log"
      sleep "$4"
    }

    # Android can boot, and the log can name the GPU, while every frame comes out black. So look at
    # the screen itself: a raw screenshot of a black one is zeros, and full bytes for the alpha.
    # The first frames after a boot can be black too, hence the tries. Sets black_screen.
    screen_works() {
      local limit=$((SECONDS + 20)) lit
      black_screen=""
      if [[ "$gpu_mode" == software ]]; then return 0; fi
      while ((SECONDS < limit)); do
        lit=$(adb_until "$limit" 5 -s "emulator-$port" exec-out screencap 2>/dev/null | tail -c +17 | LC_ALL=C tr -d '\000\377' | wc -c) || lit=0
        if ((lit > 0)); then return 0; fi
        sleep 1
      done
      black_screen=1
      echo "the screen of emulator-$port is black" >&2
      return 1
    }

    # Says why the host's graphics made a boot fail. Says nothing when something else did.
    graphics_failure() {
      local verdict
      if [[ "$gpu_mode" == software ]]; then return 0; fi
      verdict=$(just _android-gpu read "$LOG_DIR/emulator.log")
      case "$verdict" in
      software\ *) echo "the host's GL driver is software: ${verdict#software }" ;;
      failed\ * | unfinished\ *) echo "host graphics failed: ${verdict#* }" ;;
      *)
        # The GPU drew this baseline when it was built, so a black screen after a restore is the
        # snapshot's fault, and the next attempt boots cold on the same renderer.
        if [[ -n "$black_screen" && "$boot_kind" == cold ]]; then
          echo "the host's GPU draws a black screen: ${verdict#host }"
        fi
        ;;
      esac
    }

    # Goes on in software, for the reason $1.
    use_software() {
      gpu_mode=software
      gpu_fallback=$1
      echo "trying again with software rendering: $1" >&2
    }

    start_device() {
      local serial=$1 state metro
      if [[ "$serial" == emulator-* ]]; then
        die "$serial is an emulator; another worktree may own it" "run: just android-start, to boot this worktree's own"
      fi
      state=$(adb_state "$serial")
      case "$state" in
      device) ;;
      unauthorized) die "$serial is unauthorized" "unlock it and accept the USB debugging prompt for this computer, then retry" ;;
      offline) die "$serial is offline" "reconnect the cable or re-enable USB debugging, then retry" ;;
      *)
        die "$serial is not attached" "attached: $({{adb_probe}} devices | tail -n +2 | awk 'NF { printf "%s(%s) ", $1, $2 }')" \
          "pass one serial from that list: just android-start <serial>"
        ;;
      esac
      metro=$(reserve_free_port 8090 8189 1) || die "no free Metro port in 8090-8189"
      write_target "$serial" device "" "" "$metro"
      phase execution
      echo "selected device $serial (metro port $metro); it is not wiped and android-stop leaves it running"
    }

    start_emulator() {
      local port metro images image relative package slot boots=1 moves=0 pid="" avd_place avd_reason SNAPSHOT built_renderer boot_flags started
      local gpu_mode gpu_fallback gpu_failure="" renderer reason boot_kind="" black_screen=""
      case "$GPU_REQUESTED" in
      software | host | auto) ;;
      *) die "ANDROID_GPU must be software, host or auto, not '$GPU_REQUESTED'" ;;
      esac
      if [[ ! -e /dev/kvm ]]; then
        die "the emulator needs KVM, and /dev/kvm does not exist" \
          "load the KVM module as root (modprobe kvm_intel or kvm_amd)" "or attach a test device: just android-start <serial>"
      elif [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then
        die "the emulator needs KVM, and $(id -un) cannot open /dev/kvm" \
          "ask an administrator: sudo usermod -aG $(stat -c %G /dev/kvm) $(id -un), then log in again" \
          "or attach a test device: just android-start <serial>"
      fi

      images=("$ANDROID_HOME"/system-images/*/*/x86_64)
      image=${images[0]}
      [[ -d "$image" ]] || die "no x86_64 system image in $ANDROID_HOME" "run: just android-doctor"
      relative=${image#"$ANDROID_HOME/system-images/"}
      package="system-images;${relative//\//;}"

      # Wait for a place among the host's emulators. The client says why when there is none.
      if ! ask acquire $$; then
        die "an emulator needs a lease, and the client that asks for it is not running" "run: just android-diagnostics"
      fi
      case "$answer" in
      granted\ *) slot=${answer#granted } ;;
      *) exit "${answer#refused }" ;;
      esac
      phase boot prepare
      choose_renderer

      # Even console ports from 5554; ADB takes the odd port above. adb only scans to 5585
      # by default, so the range stays inside it and ADB finds the emulator on its own.
      port=$(reserve_free_port 5554 5584 2) || die "no free emulator port pair in 5554-5585"
      metro=$(reserve_free_port 8090 8189 1) || die "no free Metro port in 8090-8189"
      exec 8>"$LOCK_ROOT/.slots"

      # Building may have to be repeated in software. Both builds share this limit.
      local baseline_limit=$((SECONDS + BOOT_TIMEOUT + 180))
      phase boot "$(phase_text "baseline, renderer $gpu_mode")"

      while true; do
        started=$SECONDS
        place_avd
        if [[ "$avd_place" == build ]]; then
          build_baseline
          continue
        fi
        boot_flags=(-no-snapshot-load)
        if [[ "$avd_place" == restore ]]; then boot_flags=(-snapshot "$SNAPSHOT"); fi
        launch_emulator "${boot_flags[@]}"
        phase boot "$(phase_text "attempt $boots, renderer $gpu_mode${gpu_fallback:+, fallback: $gpu_fallback}")"
        # android-trial reads when a boot starts and ends from this line and "is booted" below.
        echo "booting emulator-$port (attempt $boots, pid $pid, up to ${BOOT_TIMEOUT}s)"
        if wait_until_ready "emulator-$port" "$pid" $((SECONDS + BOOT_TIMEOUT)) 3 && screen_works; then
          write_renderer
          renderer=$(describe_renderer)
          reason=""
          if [[ "$boot_kind" == cold ]]; then reason=$(cold_boot_reason); fi
          # From here on the lease is this worktree's, whatever happens to this command.
          must_ask ready "$boot_kind"$'\t'"$reason"$'\t'"$(just _android-gpu read "$LOG_DIR/emulator.log")"
          if [[ "$answer" == "ok "* ]]; then say "${answer#ok }"; fi
          phase execution "$(phase_text "$boot_kind boot, $renderer")"
          echo "$renderer"
          if [[ "$boot_kind" == snapshot ]]; then
            say "emulator-$port is booted from the baseline snapshot, ready in $((SECONDS - started))s"
          else
            say "emulator-$port is booted cold, ready in $((SECONDS - started))s: $reason"
          fi
          return 0
        fi
        gpu_failure=$(graphics_failure)
        clear_failed_boot
        # With the emulator gone, whoever listens on its ports took them before it could. That says
        # nothing about the renderer.
        if ((moves < 3)) && ! { port_is_free "$port" && port_is_free $((port + 1)); }; then
          moves=$((moves + 1))
          echo "another process took port $port or $((port + 1)); trying the next pair" >&2
          before_retry port $((moves + 1)) "pair $port taken" "$moves"
          port=$(reserve_free_port 5554 5584 2) || die "no free emulator port pair in 5554-5585"
          continue
        fi
        if [[ "$boots" == 2 ]]; then
          die "emulator boot failed twice${gpu_failure:+: $gpu_failure}" "read $LOG_DIR/emulator.log"
        fi
        boots=2
        before_retry boot 2 "first boot failed" 1
        # Only a failure of the graphics moves the second attempt to software. Any other one is
        # retried as it was, so that a fallback never hides it.
        if [[ -n "$gpu_failure" ]]; then use_software "$gpu_failure"; fi
      done
    }

    clean_up_failed_start() {
      local exit_status=$?
      trap - EXIT
      # A second signal must not cut the cleanup short.
      trap '' INT TERM
      if [[ $exit_status != 0 ]]; then
        phase cleanup
        stop_target >/dev/null 2>&1 || true
      fi
      exit "$exit_status"
    }

    # Serialize lifecycle changes so two starts cannot claim the same AVD or
    # replace the ownership record between a stop's check and cleanup.
    if [[ "$ACTION" != status ]]; then
      mkdir -p "$RUN_DIR"
      exec 6>"$RUN_DIR/lifecycle.lock"
      flock -n 6 || die "another target lifecycle command is running in this worktree"
    fi
    case "$ACTION" in
    start)
      [[ "$BOOT_TIMEOUT" =~ ^[1-9][0-9]*$ ]] || die "ANDROID_BOOT_TIMEOUT must be positive whole seconds"
      mkdir -p "$LOG_DIR" "$RUN_DIR"
      rm -f "${LOG_DIR:?}/start.log"
      if load_target; then
        if [[ "$ANDROID_TARGET_KIND" == device || -n "$(owned_emulator_pid || true)" ]]; then
          die "this worktree already has $ANDROID_SERIAL ($ANDROID_TARGET_KIND)" "run: just android-stop, then start again"
        fi
        echo "cleaning up after an interrupted run: emulator pid ${ANDROID_EMULATOR_PID:-?} is gone"
        stop_target || die "could not clean up after it" "stop that process, then start again"
      fi
      # An interrupted or failed start leaves nothing behind. INT and TERM become an exit so
      # that the EXIT trap is the one place that cleans up.
      trap clean_up_failed_start EXIT
      trap 'exit 130' INT TERM
      trap 'exit 1' PIPE
      if [[ -n "$SERIAL" ]]; then start_device "$SERIAL"; else start_emulator; fi
      echo "target: $TARGET_ENV"
      ;;
    status)
      load_target || die "this worktree has no target" "run: just android-start [serial]"
      cat "$TARGET_ENV"
      if [[ "$ANDROID_TARGET_KIND" == emulator ]]; then
        if [[ -f "$RENDERER_ENV" ]]; then
          cat "$RENDERER_ENV"
          # shellcheck disable=SC1090
          source "$RENDERER_ENV"
        fi
        # android-loop sets ANDROID_REUSE before it reuses a target: that must be one it would have
        # started itself, so there the default counts as a request. A plain status only holds an
        # explicit ANDROID_GPU against the target.
        if [[ -n "${ANDROID_GPU:-}${ANDROID_REUSE:-}" && "$GPU_REQUESTED" != "${ANDROID_GPU_REQUESTED:-software}" ]]; then
          die "$ANDROID_SERIAL was started with ANDROID_GPU=${ANDROID_GPU_REQUESTED:-software}, not $GPU_REQUESTED" \
            "run: just android-stop, then start again"
        fi
      fi
      state=$(adb_state "$ANDROID_SERIAL")
      if [[ "$ANDROID_TARGET_KIND" == emulator && -z "$(owned_emulator_pid || true)" ]]; then
        die "the emulator of $ANDROID_SERIAL is not running" "run: just android-start, which cleans up first"
      fi
      [[ "$state" == device ]] || die "$ANDROID_SERIAL is $state" "run: just android-doctor"
      booted=$({{adb_probe}} -s "$ANDROID_SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')
      [[ "$booted" == 1 ]] || die "$ANDROID_SERIAL is attached but not booted"
      # A run that reuses this emulator did not boot it, so its events learn the renderer here.
      if [[ "$ANDROID_TARGET_KIND" == emulator ]]; then phase execution "$(phase_text "$(describe_renderer)")"; fi
      echo "ready: $ANDROID_SERIAL"
      ;;
    stop)
      if [[ -n "${ANDROID_LOOP_OWNER:-}" ]]; then
        load_target && [[ "${ANDROID_TARGET_OWNER:-}" == "$ANDROID_LOOP_OWNER" ]] || exit 0
      fi
      if [[ ! -f "$TARGET_ENV" ]]; then
        stop_target
        discard_avd || die "the AVD of this worktree is kept" "stop what uses it, then: just android-stop"
        ask released || true
        echo "this worktree has no target"
        exit 0
      fi
      # A journey must not go on against a port that another worktree can get next.
      if ask end-runs && [[ "$answer" != ok ]]; then die "a run still uses $ANDROID_SERIAL; it keeps running" "run: just android-diagnostics"; fi
      stop_target || die "$ANDROID_SERIAL is still running; its AVD is kept and its place stays taken" "run: just android-stop again"
      if [[ "$ANDROID_TARGET_KIND" == emulator ]]; then
        discard_avd || die "$ANDROID_SERIAL is stopped, and its AVD is kept" "stop what uses it, then: just android-stop"
      fi
      ask released || true
      ;;
    *) die "unknown action $ACTION" ;;
    esac


## Commits

GITLINT_CONFIG := ".github/gitlint"

# Lint the messages of the commits in a range against the commit format (gitlint)
[group: 'commits']
check-commit-msg RANGE="origin/main..HEAD" *EXTRA_FLAGS:
    #!/usr/bin/env bash
    set -e # Exit on error

    # Check if gitlint is installed
    if ! command -v "gitlint" &> /dev/null; then
        >&2 echo "=============================================================="
        >&2 echo "Required command 'gitlint' not available ❌"
        >&2 echo ""
        >&2 echo "Run this recipe in the dev shell, which provides gitlint"
        >&2 echo "  nix develop -c just check-commit-msg"
        >&2 echo "=============================================================="
        exit 1
    fi

    echo "📝 Checking commit messages..."
    gitlint --config {{GITLINT_CONFIG}} --commits {{RANGE}} {{EXTRA_FLAGS}}


# Check that a range is exactly one commit and that it is not a merge commit
[group: 'commits']
[script('bash')]
[positional-arguments]
check-commit-structure RANGE="origin/main..HEAD":
    set -euo pipefail
    # CONTRIBUTING.md, "One Commit per Pull Request".
    range=$1
    count=$(git rev-list --count "$range")
    if [[ "$count" -ne 1 ]]; then
      echo "check-commit-structure: $range holds $count commits; a pull request holds exactly one commit (squash it)" >&2
      exit 1
    fi
    if [[ -n "$(git rev-list --merges "$range")" ]]; then
      echo "check-commit-structure: $range is a merge commit; rebase instead of merging" >&2
      exit 1
    fi
    echo "✅ $range is one commit"

# Check that a pull request title equals the title of the commit REV
[group: 'commits']
[script('bash')]
[positional-arguments]
check-pr-title TITLE REV="HEAD":
    set -euo pipefail
    # CONTRIBUTING.md, "Mirror the commit in the pull request". The title is read as an argument,
    # never interpolated into the script, so a title holding quotes or `$(...)` is only text.
    title=$1 rev=$2
    subject=$(git log -1 --format=%s "$rev")
    if [[ "$title" != "$subject" ]]; then
      printf 'check-pr-title: the pull request title differs from the commit title\n  pull request: %s\n  commit:       %s\n' "$title" "$subject" >&2
      exit 1
    fi
    echo "✅ the pull request title is the commit title"


## Misc

PRECOMMIT_CONFIG := ".github/pre-commit-config.yaml"
PRECOMMIT_DEFAULT_HOOKS := "pre-commit commit-msg pre-push"

# Install Git hooks
[group: 'misc']
install-git-hooks HOOKS=PRECOMMIT_DEFAULT_HOOKS:
    #!/usr/bin/env bash
    set -e # Exit on error

    # Check if pre-commit is installed
    if ! command -v "pre-commit" &> /dev/null; then
        >&2 echo "=============================================================="
        >&2 echo "Required command 'pre-commit' not available ❌"
        >&2 echo ""
        >&2 echo "Run this recipe in the dev shell, which provides pre-commit"
        >&2 echo "  nix develop -c just install-git-hooks"
        >&2 echo "=============================================================="
        exit 1
    fi

    # Install all Git hooks (see PRECOMMIT_HOOKS for default hooks)
    pre-commit install --config {{PRECOMMIT_CONFIG}} {{replace_regex(HOOKS, "\\s*([a-z-]+)\\s*", "--hook-type $1 ")}}

# Remove Git hooks
[group: 'misc']
remove-git-hooks HOOKS=PRECOMMIT_DEFAULT_HOOKS:
    #!/usr/bin/env bash
    set -e # Exit on error

    # Check if pre-commit is installed
    if ! command -v "pre-commit" &> /dev/null; then
        >&2 echo "=============================================================="
        >&2 echo "Required command 'pre-commit' not available ❌"
        >&2 echo ""
        >&2 echo "Run this recipe in the dev shell, which provides pre-commit"
        >&2 echo "  nix develop -c just remove-git-hooks"
        >&2 echo "=============================================================="
        exit 1
    fi

    # Remove all Git hooks (see PRECOMMIT_HOOKS for default hooks)
    pre-commit uninstall --config {{PRECOMMIT_CONFIG}} {{replace_regex(HOOKS, "\\s*([a-z-]+)\\s*", "--hook-type $1 ")}}
