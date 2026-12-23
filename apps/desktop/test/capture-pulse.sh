#!/usr/bin/env bash
set -euo pipefail

root=$(mktemp -d)
pids=()
cleanup() {
  if (( ${#pids[@]} )); then
    kill "${pids[@]}" 2>/dev/null || true
    wait || true
  fi
  rm -rf "$root"
}
trap cleanup EXIT
mkdir -p "$root/config/wireplumber/wireplumber.conf.d"
cat > "$root/config/wireplumber/wireplumber.conf.d/isolated.conf" <<'CONF'
wireplumber.profiles = {
  main = {
    monitor.alsa = disabled
    monitor.alsa-midi = disabled
    monitor.bluez = disabled
    monitor.v4l2 = disabled
    monitor.libcamera = disabled
  }
}
CONF

export MEETCLERK_TEST_RUNTIME="$root"
export PIPEWIRE_RUNTIME_DIR="$root"
export PULSE_RUNTIME_PATH="$root/pulse"
export PULSE_SERVER="unix:$root/pulse/native"
start() {
  env XDG_RUNTIME_DIR="$root" XDG_CONFIG_HOME="$root/config" XDG_STATE_HOME="$root/state" "$@" > "$root/$1.log" 2>&1 &
  pids+=("$!")
}
start pipewire
start wireplumber
start pipewire-pulse
for i in {1..50}; do
  if pactl info >/dev/null 2>&1; then break; fi
  sleep .1
done
for sink in meetclerk_mic meetclerk_playback; do
  pactl load-module module-null-sink sink_name="$sink" > /dev/null
done
export PULSE_SOURCE=meetclerk_mic.monitor
export PULSE_SINK=meetclerk_playback
if (( $# )); then
  "$@"
else
  node --test test/capture.test.cjs
  env -u ELECTRON_RUN_AS_NODE "$(node -p "require('electron')")" test/capture-worklet.cjs
fi
