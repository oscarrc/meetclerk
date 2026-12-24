#!/usr/bin/env bash
set -euo pipefail

volume="$RUNNER_TEMP/volume"
app="$volume/Meetclerk.app"
mkdir "$volume"
hdiutil verify release/*.dmg
hdiutil attach -readonly -nobrowse -mountpoint "$volume" release/*.dmg
trap 'hdiutil detach "$volume"' EXIT

test -s "$app/Contents/_CodeSignature/CodeResources"
codesign --verify --deep --strict --verbose=2 "$app"
test -s "$app/Contents/Resources/workers/ggml-silero-v6.2.0.bin"
for worker in meetclerk-mcp meetclerk-transcribe meetclerk-speakers; do
  binary="$app/Contents/Resources/workers/$worker"
  test -x "$binary"
  codesign --verify --strict --verbose=2 "$binary"
done

COPYFILE_DISABLE=1 tar -czf release/Meetclerk.app.tar.gz -C "$volume" Meetclerk.app
