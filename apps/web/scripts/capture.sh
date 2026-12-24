#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ${1:-} != --isolated ]]; then
  exec bash ../desktop/test/capture-pulse.sh xvfb-run -a -s '-screen 0 2300x1580x24 -noreset -nolisten tcp' dbus-run-session -- bash scripts/capture.sh --isolated
fi
# Some Xvfb builds start with a smaller active pointer area than the framebuffer.
if ! xrandr | grep -q "connected 2300x1580"; then
  xrandr --newmode film 260 2300 2340 2400 2500 1580 1590 1595 1600
  xrandr --addmode screen film
  xrandr --output screen --mode film
fi
profile=$(mktemp -d)
trap 'kill "${app:-}" 2>/dev/null || true; rm -rf "$profile"' EXIT
# Choose a morning time zone so the fixture events always fall later today.
export TZ=$(node -p "'Etc/GMT' + (new Date().getUTCHours() >= 12 ? '+12' : '+0')")
node scripts/seed.ts "$profile"
unset WAYLAND_DISPLAY
export GDK_BACKEND=x11 GDK_SCALE=2 WEBKIT_DISABLE_DMABUF_RENDERER=1
version=$(node -p "require('../desktop/package.json').version")
"${APPIMAGE:-../../release/Meetclerk-$version.AppImage}" --user-data-dir="$profile" >"$profile/app.log" 2>&1 &
app=$!
timeout 15 xdotool search --sync --onlyvisible --name '^Meetclerk$' windowfocus windowmove 0 0
sleep 2
node scripts/film.ts "$profile"
node scripts/variants.ts
mv public/media/tour-1840.mp4 "$profile/master.mp4"
node scripts/direct.ts "$profile/master.mp4"
node scripts/verify-posters.ts
