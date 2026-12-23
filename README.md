# Meetclerk

Meetclerk records calls on your computer without joining the call. It stores meetings in your local desktop profile. You can use the recorder without an account, calendar, internet connection or AI model.

**Prototype status** The Linux x64 AppImage has been tested. Windows and macOS builds, physical audio devices and live calendar accounts still need verification. See the [v1 checklist](tasks.md) for release checks and the [product requirements](PRD.md) for the original scope.

## What you can do

- Start from a calendar event or record on demand. A scheduled end reminder leaves the recording running.
- Keep the audio, save just the text or discard the draft. Transcription and summaries run locally with installed models.
- Search across languages, jump to a transcript passage and replay the audio. Edit summaries and notes or export them as Markdown.
- Grant an assistant read-only access through MCP. Access is disabled by default.

## Workspace

Meetclerk runs on Tauri 2 and Rust. The TypeScript frontend built with React and Astryx lives in `apps/desktop/src`. The Tauri shell in `apps/desktop/src-tauri` handles windows, the tray, shortcuts, native playback, local models and semantic search.

| Rust package | Responsibility |
| --- | --- |
| `crates/audio` | Native input capture, stereo WAV writing and recovery |
| `crates/core` | SQLite library, draft retention and the stdio MCP server |
| `crates/calendar` | iCalendar, Webcal, Google and Microsoft calendars |
| `crates/transcribe` | Whisper transcription in an isolated worker |

Cargo and pnpm share the repository root. The [Astro website](apps/web/README.md) lives in `apps/web`. Start it with `pnpm --filter @meetclerk/web dev`. Each app owns its dependencies. Use `pnpm --filter meetclerk add <package>` for desktop UI dependencies. Commit both lockfiles.

`pnpm build` and `pnpm test` run across the workspace. `pnpm start` and `pnpm run package` target the desktop app. The packaging script stages the Rust executables, embeds the UI and copies the native installer to `release/`.

## Desktop frontend

Under `apps/desktop/src`, the `app/` directory owns startup, onboarding handoff and state refresh. `features/` groups audio, library, meetings, models, onboarding and settings. Each feature keeps its hooks, components and styles together. The stylesheet entry point is `style.css`.

Use `components/` for controls shared across features. `shared/types.ts` defines the data and command contracts. `shared/bridge.ts` handles Tauri commands and events. Keep calls to the native API there.

Run `pnpm typecheck` to check the UI and Node tooling separately. The desktop workflow runs these checks before Vite builds the UI. Node runs the TypeScript build scripts directly.

## Run the prototype

On Linux, open the executable AppImage in `release/`. The recorder needs PipeWire with PulseAudio compatibility or PulseAudio and the `parec` command. On Debian and Ubuntu, `pulseaudio-utils` supplies it. A desktop tray host lets you reopen the window from the tray. Launching the app again also brings it forward.

For development, install Node 24 or 25, pnpm 12.29.0, stable Rust with Cargo, CMake, Clang with libclang, a C++ compiler and the Tauri 2 platform prerequisites. Linux builds need WebKitGTK 4.1, GTK 3, AppIndicator, ALSA, OpenSSL and D-Bus development files. The packaged app runs without Node or Cargo. Run the following commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm start
```

The first build downloads and verifies both MiniLM Q8_0 search models, then caches them under `apps/desktop/.model-cache/`. The installer includes both models so desktop search works offline.

Run `pnpm run package` on each target OS to build the Linux AppImage, macOS DMG or Windows installer. Local builds are unsigned. The Linux x64 build is the tested prototype. Windows and macOS need native permission, loopback and packaging checks. The macOS target requires 14.6 or later.

Quit the previous prototype before opening the new app. Meetclerk reuses its local profile, including the SQLite library, recordings, model downloads and settings. Calendars saved with Electron encryption show their cached events until you reconnect them.

## Record and find a meeting

1. Choose transcription, summary and semantic search models or skip setup. Downloads come from Hugging Face. Meetclerk verifies each file against a pinned checksum. Settings also accepts the exact model files listed in `apps/desktop/models.json`.
2. Run a private audio test and listen to both sides. The microphone is on the left channel and system playback is on the right. All system sounds can be captured. Tell everyone before starting.
3. Choose Record next to an event or start an unscheduled recording. The default global shortcut is Ctrl+Shift+R on Linux and Windows or Command+Shift+R on macOS, when supported by the desktop. To change it, open Settings → Recording, click the shortcut beside Quick recording and press a new combination. Escape cancels the change.
4. Closing the window hides it in the tray. Scheduled end reminders never stop capture. To quit, use the tray menu. Quitting while recording requires confirmation and leaves a recoverable draft.
5. On Stop, replay the draft. Keep audio saves the WAV and starts processing. Keep text only removes the temporary WAV after a transcript and summary are saved. If processing fails, the draft remains available for retry. Discard requires confirmation. Drafts remain on disk until you choose.
6. Meetings open on Summary. For a transcript match, choose Transcript to see the highlighted passage and select it for playback. Edit the title, summary or notes. Download offers the full meeting, summary or notes as Markdown, the transcript as text and saved audio as WAV.

Use Ctrl+K (Command+K on macOS) to search. SQLite FTS5 finds words and prefixes. Related meetings appear below these results as Meetclerk indexes saved titles, summaries, notes and transcript passages locally. Multilingual MiniLM L12 is the default and supports Spanish and English across languages. Choose English MiniLM L6 in onboarding or Settings → Local models for lower memory use. Switching models rebuilds the vector index locally without changing meeting content. Rust compares the query with passage vectors stored in the same SQLite database. Keyword search remains available during indexing or if the model fails to load. MCP search remains keyword-only.

Summaries start with a sentence for the timeline. Key excerpts uses English and Spanish cues to group transcript sentences into key points, decisions, tasks and questions. Task owners and dates are extracted from common phrases and may be missed. Qwen3 generates the opening sentence and explains the key points. Generated text can contain errors. Verify important statements against the recording. Whisper Tiny, Base and Small and Qwen3 0.6B, 1.7B, 4B and 8B run locally. Larger models need more memory. The app queues one inference job at a time.

## Calendars

In Settings, import an iCalendar file, subscribe to an HTTPS or Webcal feed, or connect a provider. The app refreshes connected sources on startup and every 15 minutes. A connected file must remain at its original path. Automatic recording is off by default. You can enable it separately for each source. Private and all-day events never auto-start.

Google needs a desktop OAuth client with Calendar API access. Paste the client JSON or ID in Settings. Outlook needs a public desktop client ID with a localhost redirect and delegated Calendars.Read access. Both read the primary calendar. Credentials use the operating system keyring. Without a usable system keyring, network connections last for the current session only.

## Assistant access

MCP is off until you grant a named client access in Settings. Paste the copied configuration into the client's MCP configuration. Protect the token like a password. Anyone with a copy inherits that grant. Clients can forward results to external services.

The stdio server supports meeting lists, search, details, transcript ranges, decisions, action items and upcoming events. Access is read-only. Summaries may quote spoken words even if detailed transcript access is disabled. Pending drafts, private meetings, audio tests and excluded calendars are filtered. Revocation applies to the next request. The client can launch the server when the UI is closed. There is no permanent network listener.

## Verification

Run the workspace tests from the root. The first command prepares the models and workers for the Tauri tests. The Linux audio test also needs Cargo on PATH, PipeWire, pipewire-pulse, WirePlumber and PulseAudio utilities.

```sh
pnpm typecheck
pnpm test
pnpm --filter meetclerk exec bash test/capture-pulse.sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
```

The audio harness uses a private PipeWire server with virtual microphone and system playback sources. It checks channel separation, pause, recovery and recording duration. For a separate local profile, run `pnpm start --user-data-dir=/absolute/path/to/test-profile` with the main app closed.

## Prototype limits

Audio uses 16 kHz stereo PCM WAV. A single recording reaches the format's 4 GiB limit in about 18 hours and 38 minutes. Long calls, physical device swaps, actual provider accounts and native calls on all three platforms still need validation. The app warns about lost sources. It does not automatically switch to another microphone. Meeting data is stored locally without application-level encryption. Audio removal is ordinary file deletion.
