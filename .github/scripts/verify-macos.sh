#!/usr/bin/env bash
set -euo pipefail

volume="$RUNNER_TEMP/volume"
app="$RUNNER_TEMP/Meetclerk.app"
profile="$RUNNER_TEMP/test-profile"
mkdir "$volume"
hdiutil verify release/*.dmg
hdiutil attach -readonly -nobrowse -mountpoint "$volume" release/*.dmg
ditto "$volume/Meetclerk.app" "$app"
hdiutil detach "$volume"

test -s "$app/Contents/_CodeSignature/CodeResources"
codesign --verify --deep --strict --verbose=2 "$app"
test -s "$app/Contents/Resources/workers/ggml-silero-v6.2.0.bin"
for worker in meetclerk-mcp meetclerk-transcribe meetclerk-speakers; do
  binary="$app/Contents/Resources/workers/$worker"
  test -x "$binary"
  codesign --verify --strict --verbose=2 "$binary"
done

# Update the installed app bundle directly, without mounting a DMG on the user's Mac.
COPYFILE_DISABLE=1 tar -czf release/Meetclerk.app.tar.gz -C "$RUNNER_TEMP" Meetclerk.app

log="$RUNNER_TEMP/meetclerk.log"
touch "$log"
open -n --stderr "$log" --stdout "$RUNNER_TEMP/meetclerk.stdout" "$app" --args "--user-data-dir=$profile"
for attempt in {1..30}; do
  if test -s "$profile/library.sqlite"; then break; fi
  sleep 1
done
sleep 5
cat "$log"
if ! test -s "$profile/library.sqlite" || ! pgrep -ix meetclerk; then
  echo "Meetclerk did not initialize its library or exited early"
  ls -la "$profile" || true
  for report in "$HOME"/Library/Logs/DiagnosticReports/[Mm]eetclerk*.ips; do
    if test -f "$report"; then head -c 4000 "$report"; fi
  done
  exit 1
fi
echo "Meetclerk started from the installed bundle and opened its library"
pkill -ix meetclerk
