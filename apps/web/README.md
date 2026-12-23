# Meetclerk website

Astro builds the static site. Run these commands from the workspace root with Node 24 or 25 and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm --filter @meetclerk/web dev
pnpm --filter @meetclerk/web typecheck
pnpm --filter @meetclerk/web build
pnpm --filter @meetclerk/web preview
```

Set `SITE_URL` to the canonical origin before a public build. It defaults to http://localhost:4321 for local previews and controls the canonical URL, social metadata, structured data, robots file and sitemap. Serve `apps/web/dist` at the origin root with byte-range support for MP4 seeking.

Set `DOWNLOAD_URL` to a trusted release URL for hosted downloads. Otherwise the build copies the matching Linux AppImage from `release/` if available. The file is about 261 MiB, is ignored by Git and is only requested on click. Without a local or hosted release the page offers the tour and explains that a public download is unavailable. Check the unsigned build before distributing it.

## Regenerate media

Run `pnpm run package` on Linux first or provide an absolute `APPIMAGE` path. Install Xvfb with xvfb-run, xauth, xrandr, xdotool, D-Bus, PipeWire, WirePlumber, pipewire-pulse, PulseAudio tools, espeak-ng and FFmpeg with x11grab, libx264 and libwebp. The capture uses the desktop audio harness with virtual sources, a separate X display, a temporary SQLite database and synthetic speech. It never needs a live calendar or personal meeting. Use a dark GTK theme.

```sh
pnpm --filter @meetclerk/web capture
pnpm --filter @meetclerk/web waves
```

The capture opens on Today and uses a real iCalendar file. It records a weekly sync, stops at the draft choices, then opens a previous design review in Timeline. The rest of the tour shows the summary, a saved notes edit, timestamp playback and search.

The capture writes chapter start times and representative frames to `src/chapters.json`. Both players use these markers. The script checks that each poster matches the decoded first frame of its MP4. Review the footage after changing the desktop UI, especially the coordinates in `scripts/film.ts` and the crops in `scripts/variants.ts`.

## Browser checks

With the built preview running, use a second terminal. Set `QA_URL` for another preview origin. The social capture uses the actual page with navigation and buttons removed. Rebuild after generating it.

```sh
pnpm --filter @meetclerk/web exec playwright install chromium firefox
pnpm --filter @meetclerk/web social
pnpm --filter @meetclerk/web test:browser
```

Browser tests cover forward and reverse seeking, unavailable video, deferred requests, reduced motion, narrow screens, FAQ keyboard interaction and dialog playback. Chromium runs axe checks at desktop and mobile widths. Review screenshots under `.proof/site`.
