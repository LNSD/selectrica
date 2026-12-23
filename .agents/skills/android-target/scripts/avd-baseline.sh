# shellcheck shell=bash
# The launcher assigns and reads the variables these two warnings name.
# shellcheck disable=SC2154,SC2034
# Boots and looks at the AVDs that the android-runner-daemon places. Sourced by `_android-target` in the
# justfile, which owns the ports, the slot and the emulator process.
#
# The daemon keeps the clean baselines and decides what a boot starts from: packages/android-runner/src/lease-avds.ts.
# This file does what takes the SDK or the guest: it creates an AVD, prepares one for a baseline, and tells
# whether a guest is ready.
#
# The launcher sets AVD_HOME, AVD_NAME, LOG_DIR, EMULATOR_FLAGS, BOOT_TIMEOUT, gpu_mode, package, port, slot,
# boots and baseline_limit, and defines die, say, ask, must_ask, is_alive, ends_within, adb_until,
# launch_emulator, screen_works, graphics_failure, clear_failed_boot, use_software and hold_slot.

# A snapshot does not load under another core count, so the AVD states it.
AVD_CORES=4
# Set in the guest just before the snapshot is saved. It lives only in memory, so a guest that
# has it was restored from the snapshot, and one without it booted cold.
SNAPSHOT_MARK=debug.selectrica.snapshot

# Creates an AVD that has never booted.
create_avd() {
  local config="$AVD_HOME/$AVD_NAME.avd/config.ini"
  echo "creating the AVD in $AVD_HOME from $package"
  mkdir -p "$AVD_HOME"
  echo no | ANDROID_AVD_HOME="$AVD_HOME" avdmanager create avd -n "$AVD_NAME" -k "$package" \
    -p "$AVD_HOME/$AVD_NAME.avd" -d pixel_6 >"$LOG_DIR/avdmanager.log" 2>&1 ||
    die "could not create the AVD" "read $LOG_DIR/avdmanager.log"
  sed -i '/^hw\.cpu\.ncore *=/d' "$config"
  echo "hw.cpu.ncore=$AVD_CORES" >>"$config"
}

# Has the daemon place this worktree's AVD for boot $boots. Sets avd_place to build, restore, copy or new, and SNAPSHOT
# to the name of the baseline's snapshot. avd_reason says why it is not restore, or how to rebuild the baseline when a
# restore fails. Creates the AVD unless it is a copy.
place_avd() {
  local left=$((baseline_limit - SECONDS))
  if ((left < 0)); then left=0; fi
  ask avd "$boots" "$gpu_mode" "$left" "$AVD_CORES" "$package" "${EMULATOR_FLAGS[@]}" || die "the client of this start is gone"
  read -r avd_place SNAPSHOT avd_reason <<<"$answer"
  case "$avd_place" in
  restore | copy) ;;
  build | new) create_avd ;;
  *) die "the daemon placed no AVD for this start" "run: just android-diagnostics" ;;
  esac
}

# Says which step of the build failed, and fails.
build_failed() {
  echo "baseline: $1" >&2
  return 1
}

# Boots the new AVD, saves its snapshot once it has settled and shuts it down cleanly.
# Sets built_renderer. Fails when anything goes wrong before the time $1.
prepare_baseline_avd() {
  local limit=$1 serial="emulator-$port" ready_by installed reply
  launch_emulator -no-snapshot-load
  echo "preparing the baseline on $serial (pid $pid)"
  # It gets as long as any other boot, or less when waiting for the lock used up the time.
  ready_by=$((SECONDS + BOOT_TIMEOUT))
  if ((ready_by > limit)); then ready_by=$limit; fi
  wait_until_ready "$serial" "$pid" "$ready_by" 10 || return 1
  screen_works || return 1
  built_renderer=$(just _android-gpu read "$LOG_DIR/emulator.log")

  installed=$(adb_until "$limit" 30 -s "$serial" shell pm list packages -3) ||
    { build_failed "could not list the installed apps"; return; }
  if [[ -n "$installed" ]]; then
    build_failed "an app was installed while it was prepared"
    return
  fi

  adb_until "$limit" 30 -s "$serial" shell setprop "$SNAPSHOT_MARK" 1 ||
    { build_failed "could not mark the guest"; return; }
  # The console answers OK or "KO: <reason>"; adb exits 0 for both.
  reply=$(adb_until "$limit" 120 -s "$serial" emu avd snapshot save "$SNAPSHOT" | tr -d '\r') ||
    { build_failed "the emulator did not answer the request to save the snapshot"; return; }
  if [[ "$(tail -n 1 <<<"$reply")" != OK ]]; then
    build_failed "the emulator did not save the snapshot: $reply"
    return
  fi

  # A killed guest loses writes it has not flushed, and the cold-boot fallback needs them.
  adb_until "$limit" 30 -s "$serial" shell sync ||
    { build_failed "the guest did not flush its writes"; return; }
  # The emulator is about to exit. Hold its slot with this process until the next one boots.
  hold_slot "$slot" $$
  adb_until "$limit" 30 -s "$serial" shell reboot -p || true
  if ! ends_within "$pid" 60; then
    build_failed "the emulator kept running after the guest was powered off"
    return
  fi
}

# Prepares the baseline that the daemon asked for and hands it over. Goes on in software when the host's graphics
# made it fail. Without a baseline the daemon places a new AVD next, so this never fails the start.
build_baseline() {
  local gpu_failure=""
  say "building the baseline for the renderer $gpu_mode: $avd_reason"
  if prepare_baseline_avd "$baseline_limit"; then
    mv "$LOG_DIR/emulator.log" "$LOG_DIR/emulator-baseline.log"
    if ask baseline-built "$built_renderer" && [[ "$answer" == ok ]]; then
      say "the baseline is built"
      return
    fi
  else
    gpu_failure=$(graphics_failure)
    clear_failed_boot
    mv "$LOG_DIR/emulator.log" "$LOG_DIR/emulator-baseline.log"
    must_ask baseline-failed "${gpu_failure:-read $LOG_DIR/emulator-baseline.log}"
  fi
  say "the baseline could not be built; the next start tries again (read $LOG_DIR/emulator-baseline.log)"
  if [[ -n "$gpu_failure" ]]; then use_software "$gpu_failure"; fi
}

# Prints what the guest still lacks, or "ready snapshot" or "ready cold" once it can take an
# install and a launch. sys.boot_completed alone is not enough: it is set before the launcher
# has settled, and a restored snapshot has it from the first moment.
guest_state() {
  local limit=$1 serial=$2 console_port=${2#emulator-} script
  # shellcheck disable=SC2016
  script='
    [ "$(getprop sys.boot_completed)" = 1 ] || { echo "the boot is not completed"; exit; }
    pm path android | grep -q "^package:" || { echo "the package manager does not answer"; exit; }
    dumpsys connectivity | grep -q "Active default network: [0-9]" || { echo "there is no network"; exit; }
    # 10.0.2.2 is the host. The console of this emulator listens there and greets every caller.
    echo quit | nc -w 2 10.0.2.2 '"$console_port"' | grep -q "Android Console" || { echo "the host is unreachable"; exit; }
    focus=$(dumpsys window displays | grep mCurrentFocus)
    case "$focus" in
    *"Not Responding"*) echo "a not-responding dialog is open"; exit ;;
    *auncher*) ;;
    *) echo "the launcher is not in front"; exit ;;
    esac
    [ "$(getprop '"$SNAPSHOT_MARK"')" = 1 ] && echo "ready snapshot" || echo "ready cold"
  '
  adb_until "$limit" 15 -s "$serial" shell "$script" 2>/dev/null | tr -d '\r'
}

# Waits until the guest was ready $4 times in a row, a second apart. Sets boot_kind to snapshot
# or cold. Fails at the time $3, or when the emulator exits.
wait_until_ready() {
  local serial=$1 pid=$2 limit=$3 wanted=$4 started=$SECONDS state="" in_a_row=0
  boot_kind=""
  while ((SECONDS < limit)); do
    if ! is_alive "$pid"; then
      tail -n 20 "$LOG_DIR/emulator.log" >&2 || true
      echo "the emulator exited during boot" >&2
      return 1
    fi
    # The host's driver can turn out to be a software one. And an emulator whose graphics failed
    # says so within seconds, but then hangs instead of exiting. Do not wait for the whole boot.
    if [[ "$gpu_mode" == host ]]; then
      case "$(just _android-gpu read "$LOG_DIR/emulator.log")" in
      software\ * | failed\ *)
        echo "the emulator cannot use the host's GPU" >&2
        return 1
        ;;
      esac
    fi
    state=$(guest_state "$limit" "$serial") || state="ADB does not answer"
    if [[ "$state" == "ready "* ]]; then
      in_a_row=$((in_a_row + 1))
      if ((in_a_row == wanted)); then
        boot_kind=${state#ready }
        return 0
      fi
    else
      in_a_row=0
    fi
    sleep 1
  done
  echo "$serial was not ready after $((SECONDS - started))s (last state: ${state:-unknown})" >&2
  return 1
}

# Says in one line why this boot was a cold one.
cold_boot_reason() {
  local from_log why=$avd_reason
  if [[ "$avd_place" != restore ]]; then
    if [[ "$boots" == 2 ]]; then why+="; the log of the first boot is $LOG_DIR/emulator-first.log"; fi
    echo "$why"
  else
    from_log=$(grep -iE 'snapshot|cold boot' "$LOG_DIR/emulator.log" | tail -n 1 | sed 's/^[A-Z_]* *| *//' || true)
    echo "${from_log:-the snapshot did not load}; $avd_reason"
  fi
}
