# shellcheck shell=bash
# The launcher assigns and reads the variables these two warnings name.
# shellcheck disable=SC2154,SC2034
# The clean baseline AVD and the fresh copies made from it. Sourced by `_android-target` in the
# justfile, which owns the ports, the slot and the emulator process.
#
# The baseline is one settled AVD with a saved boot snapshot, kept per user and per renderer:
#
#   ~/.cache/selectrica/avd-baseline/<renderer>/        selectrica.avd, selectrica.ini, fingerprint,
#                                                       and renderer, what the emulator said it drew with
#   ~/.cache/selectrica/avd-baseline/<renderer>.new/    a baseline being published
#   ~/.cache/selectrica/avd-baseline/<renderer>.lock    exclusive to build it, shared to copy it
#
# <renderer> is software or host. It is $gpu_mode, which can go from host to software during a start.
#
# The launcher sets AVD_HOME, AVD_NAME, LOG_DIR, EMULATOR_FLAGS, BOOT_TIMEOUT, gpu_mode, image,
# package, port and slot, and defines die, say, is_alive, ends_within, adb_until, launch_emulator,
# screen_works, graphics_failure, clear_failed_boot and hold_slot.

# A snapshot does not load under another core count, so the AVD states it.
AVD_CORES=4
# Not default_boot: the emulator deletes that one when it exits with -no-snapshot-save.
SNAPSHOT=selectrica_clean
# Set in the guest just before the snapshot is saved. It lives only in memory, so a guest that
# has it was restored from the snapshot, and one without it booted cold.
SNAPSHOT_MARK=debug.selectrica.snapshot

BASELINE_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/selectrica/avd-baseline"

# Sets BASELINE, the directory of the baseline for the current renderer.
select_baseline() {
  BASELINE="$BASELINE_ROOT/${gpu_mode:?}"
  mkdir -p "$BASELINE_ROOT"
}

# Everything the snapshot depends on. A baseline with another fingerprint is stale.
baseline_fingerprint() {
  echo "layout=2"
  # The SDK's store path changes with every change to the emulator or the image.
  echo "sdk=$(readlink -f "$ANDROID_HOME")"
  echo "emulator=$(grep -s '^Pkg.Revision' "$ANDROID_HOME/emulator/source.properties" || true)"
  echo "image=$package $(grep -s '^Pkg.Revision' "$image/source.properties" || true)"
  echo "cores=$AVD_CORES"
  echo "snapshot=$SNAPSHOT"
  echo "flags=${EMULATOR_FLAGS[*]}"
  echo "renderer=$gpu_mode"
  if [[ "$gpu_mode" == host ]]; then
    # The GPU and the driver: Mesa's from the Android shell, NixOS's own, or one the caller chose.
    echo "adapter=$(just _android-gpu detect)"
    echo "driver=${ANDROID_GPU_DRIVERS:-} $(readlink -f /run/opengl-driver || true) ${__GLX_VENDOR_LIBRARY_NAME:-}"
  fi
  # The guest trusts the ADB key it booted with; a snapshot would refuse a newer one.
  echo "adb-key=$({ sha256sum "$HOME/.android/adbkey.pub" 2>/dev/null || true; } | cut -d ' ' -f 1)"
}

baseline_is_current() {
  [[ -f "$BASELINE/fingerprint" && "$(cat "$BASELINE/fingerprint")" == "$(baseline_fingerprint)" ]]
}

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

# The emulator processes that use this worktree's AVD, recorded in target.env or not.
avd_users() {
  local environ pid
  # A shell that sourced target.env has the same variable, so the command line decides.
  for environ in $(grep -lszFx "ANDROID_AVD_HOME=$AVD_HOME" /proc/[0-9]*/environ 2>/dev/null); do
    pid=${environ#/proc/}
    pid=${pid%/environ}
    if { tr '\0' ' ' <"/proc/$pid/cmdline"; } 2>/dev/null | grep -qF -- "-avd $AVD_NAME "; then echo "$pid"; fi
  done
}

# Deletes this worktree's AVD. Fails, and deletes nothing, while an emulator still uses it.
discard_avd() {
  local user
  [[ -e "$AVD_HOME" ]] || return 0
  for user in $(avd_users); do
    if ! ends_within "$user" 5; then
      echo "process $user still uses $AVD_HOME; the AVD is kept" >&2
      return 1
    fi
  done
  rm -rf "${AVD_HOME:?}"
}

# Copies the baseline into this worktree. The AVD keeps its name and its files keep their
# timestamps, because the snapshot loads only when both match.
copy_baseline() {
  mkdir -p "$AVD_HOME"
  cp -a --reflink=auto "$BASELINE/$AVD_NAME.avd" "$AVD_HOME/" || return 1
  {
    grep -v '^path=' "$BASELINE/$AVD_NAME.ini"
    echo "path=$AVD_HOME/$AVD_NAME.avd"
  } >"$AVD_HOME/$AVD_NAME.ini"
}

# Replaces this worktree's AVD with a copy of the baseline or, without a current baseline, with a
# new AVD. Sets avd_source to baseline or new.
place_fresh_avd() {
  discard_avd || die "an emulator still uses this worktree's AVD" "stop that process, then start again"
  avd_source=new
  select_baseline
  exec 7>"$BASELINE.lock"
  if flock -s -w 60 7 && baseline_is_current; then
    copy_baseline || die "could not copy the baseline to $AVD_HOME" "free disk space there, then start again"
    avd_source=baseline
  fi
  exec 7>&-
  if [[ "$avd_source" == new ]]; then create_avd; fi
}

# Says which step of the build failed, and fails.
build_failed() {
  echo "baseline: $1" >&2
  return 1
}

# Boots a new AVD, saves its snapshot once it has settled and shuts it down cleanly.
# Sets built_renderer. Fails when anything goes wrong before the time $1.
prepare_baseline_avd() {
  local limit=$1 serial="emulator-$port" ready_by installed reply
  create_avd
  launch_emulator -no-snapshot-load
  echo "preparing the baseline on $serial (pid $pid)"
  # It gets as long as any other boot, or less when waiting for the lock used up the time.
  ready_by=$((SECONDS + BOOT_TIMEOUT))
  if ((ready_by > limit)); then ready_by=$limit; fi
  wait_until_ready "$serial" "$pid" "$ready_by" 10 || return 1
  screen_works || return 1
  built_renderer=$(just _android-gpu read "$LOG_DIR/emulator.log")
  if [[ "$built_renderer" != "$gpu_mode "* ]]; then
    build_failed "the emulator was started with the renderer $gpu_mode and reports: $built_renderer"
    return
  fi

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
  if [[ ! -s "$AVD_HOME/$AVD_NAME.avd/snapshots/$SNAPSHOT/ram.bin" ]]; then
    build_failed "the saved snapshot was gone once the emulator had exited"
    return
  fi
}

# Moves the prepared AVD to its place. The last step is a rename, so nobody sees half a baseline.
publish_baseline() {
  local staging="${BASELINE:?}.new" avd="${AVD_HOME:?}/${AVD_NAME:?}.avd"
  rm -rf "${staging:?}"
  mkdir -p "$staging" || return 1
  # A lock file left by the emulator that prepared it must not lock the copies.
  find "$avd" -maxdepth 1 -type f -name '*.lock' -delete || return 1
  mv "$avd" "$AVD_HOME/$AVD_NAME.ini" "$staging/" || return 1
  echo "$built_renderer" >"$staging/renderer" || return 1
  baseline_fingerprint >"$staging/fingerprint" || return 1
  # Reach the disk before the rename does, or a power loss could leave half a baseline in place.
  find "$staging" -type f -exec sync {} + || return 1
  rm -rf "${BASELINE:?}" || return 1
  mv -T "$staging" "$BASELINE"
}

# Builds the baseline when it is missing or stale. Another worktree may be building it: this one
# then waits and uses that result. Fails when there is no current baseline at the time $1, and sets
# gpu_failure when the host's graphics are the reason.
ensure_baseline() {
  local limit=$1
  gpu_failure=""
  select_baseline
  exec 7>"$BASELINE.lock"
  if flock -s -n 7 && baseline_is_current; then
    exec 7>&-
    return 0
  fi

  if ! flock -x -n 7; then
    say "waiting for another worktree that builds or copies the baseline"
    # In short waits: bash acts on a signal only between two commands.
    until flock -x -w 1 7; do
      ((SECONDS < limit)) && continue
      say "the baseline is still locked; this start goes on without it"
      exec 7>&-
      return 1
    done
  fi
  if baseline_is_current; then
    exec 7>&-
    return 0
  fi

  say "building the baseline in $BASELINE: it is missing, or the SDK, the GPU or the launch settings changed"
  discard_avd || die "an emulator still uses this worktree's AVD" "stop that process, then start again"
  # Without 7>&- the emulator, or an ADB server started here, would inherit the lock and keep it.
  if prepare_baseline_avd "$limit" 7>&- && publish_baseline; then
    mv "$LOG_DIR/emulator.log" "$LOG_DIR/emulator-baseline.log"
    say "the baseline is built ($(du -sh "$BASELINE" | cut -f 1))"
    exec 7>&-
    return 0
  fi

  gpu_failure=$(graphics_failure)
  clear_failed_boot
  mv "$LOG_DIR/emulator.log" "$LOG_DIR/emulator-baseline.log"
  rm -rf "${BASELINE:?}.new"
  say "the baseline could not be built; the next start tries again (read $LOG_DIR/emulator-baseline.log)"
  exec 7>&-
  return 1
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

# Marks the baseline stale when an emulator restored from it reports another adapter or driver
# version than the one that built it. The fingerprint is taken before a boot, so it can miss that.
check_restored_renderer() {
  local restored
  restored=$(just _android-gpu read "$LOG_DIR/emulator.log")
  if [[ "$restored" != "$(cat "$BASELINE/renderer")" ]]; then
    say "the baseline was built with another renderer ($(cat "$BASELINE/renderer")); the next start rebuilds it"
    rm -f "${BASELINE:?}/fingerprint"
  fi
}

# Says in one line why boot attempt $1 was a cold one.
cold_boot_reason() {
  local from_log
  if [[ "$avd_source" == new ]]; then
    echo "there is no baseline to copy"
  elif [[ "$1" == 2 ]]; then
    echo "the first boot failed, read $LOG_DIR/emulator-first.log"
  else
    from_log=$(grep -iE 'snapshot|cold boot' "$LOG_DIR/emulator.log" | tail -n 1 | sed 's/^[A-Z_]* *| *//' || true)
    echo "${from_log:-the snapshot did not load}; to rebuild the baseline, delete $BASELINE"
  fi
}
