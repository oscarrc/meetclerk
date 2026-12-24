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

The desktop workflow starts a Website run on `main` after publishing all three installers. Publishing a full release manually also starts a run on `main`, the branch allowed to deploy to Pages. To redeploy after adding an installer or updating the website, run the Website workflow manually on `main`.

Each deployment passes the latest full release’s tag and uploaded asset URLs to Astro in `MEETCLERK_RELEASE`. The static page matches each installer by version, platform and architecture. A missing installer appears as pending. Local builds without release metadata link to the releases page. The primary link downloads an x64 installer directly on matching Linux and Windows browsers. Mac visitors see the Apple silicon requirement before choosing the DMG. Phones and unrecognized systems get the desktop download list.

## Regenerate media

Run `pnpm run package` on Linux first or provide an absolute `APPIMAGE` path. Install Xvfb with xvfb-run, xauth, xrandr, xdotool, D-Bus, PipeWire, WirePlumber, pipewire-pulse, PulseAudio tools and FFmpeg with x11grab, libx264 and libwebp. The capture uses the desktop audio harness with virtual sources, a separate X display, a temporary SQLite database and a speech recording you supply. Set `MEETCLERK_DEMO_AUDIO` to an absolute path to a staged conversation and `MEETCLERK_DEMO_WHISPER` to the catalog’s Whisper Tiny binary. Use demo speech only. The video is silent but live captions appear on screen. It never needs a live calendar or personal meeting. Use a dark GTK theme.

```sh
pnpm --filter @meetclerk/web capture
pnpm --filter @meetclerk/web waves
```

The capture opens on Today and uses a real iCalendar file. It shows live captions during a weekly sync, stops at the draft choices, then opens a previous design review in Timeline. The design review uses scripted transcript lines and speaker labels. Renaming Speaker 1 to Luca updates every matching line. The rest of the tour shows the summary, a saved notes edit, timestamp playback and search.

The capture extracts unzoomed stills and the recorder clip first. Then `scripts/direct.ts` applies eased camera moves, highlights and timing adjustments to the same silent recording. It produces both MP4 sizes, updates the seven chapter markers in `src/chapters.json` and regenerates the first-frame posters. The capture checks both posters against the decoded video. Review the coordinates in `scripts/film.ts`, crops in `scripts/variants.ts` and shots in `scripts/direct.ts` when the desktop UI changes.

The page opens on the decision at 00:21. On desktop, ScrollTrigger scrubs the film from Calendar through Search over nine viewport heights in landscape and about seven in portrait. Skip tour jumps directly to the privacy section. Each step in `src/content.ts` sets the caption start and the frame its chapter button targets. The timing table in `src/scripts/film.ts` gives the zooms more scroll distance than typing and waits. Check the click markers in both players after recording a new tour.

Adjust ScrollSmoother’s duration in `src/scripts/scroll-tour.ts` to tune page-wide smoothing for fine pointers. The tour and the recorder follow the displayed position. Touch screens keep native scrolling. Watch demo plays the complete seven-chapter recording. Narrow screens, short windows, reduced motion and disabled JavaScript get four illustrated sections. A failed video request leaves chapter stills available.


## MCP example

The example uses the desktop capture’s Atlas summary. To repeat the tool calls from the repository root, run

```sh
cargo build --release -p meetclerk-core --bin meetclerk-mcp
pnpm --filter @meetclerk/web exec node scripts/mcp-demo.ts
```

The script uses a disposable SQLite library and an isolated grant without transcripts. It calls the real stdio server and writes only the query, meeting title, summary excerpt and transcript refusal to `src/mcp.json`. Check the displayed assistant answer against that excerpt after regeneration. The website renders the example statically and never opens a visitor’s library or calls an AI service.

## Browser checks

With the built preview running, use a second terminal. Set `QA_URL` for another preview origin. The social capture uses the actual page with navigation and buttons removed. Rebuild after generating it.

```sh
pnpm --filter @meetclerk/web exec playwright install chromium firefox webkit
pnpm --filter @meetclerk/web social
pnpm --filter @meetclerk/web test:browser
```

Linux WebKit needs the Playwright system libraries and GStreamer plugins for MP4 and H.264 playback, including the good plugin set and libav.

The suite exercises Chromium, Firefox and WebKit at seven viewport and motion combinations each. It checks rapid and reverse scrolling, direct chapter jumps, keyboard navigation, dialog focus return, delayed and failed media, reduced motion, no JavaScript and horizontal overflow. Chromium runs axe on desktop and mobile. Review screenshots under `.proof/site`.

The Chromium log includes local largest contentful paint, layout shifts without recent input and the longest observed interaction duration. These samples help spot regressions. Real-user Core Web Vitals, including the 75th percentile for interaction to next paint, require field data.
