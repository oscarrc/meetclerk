<div align="center">
  <img src="apps/desktop/src-tauri/icons/icon.png" width="72" alt="" />
  <h1>Meetclerk</h1>
  <p>Record a call, find a decision and replay the words behind it. All on your computer.</p>

[![Desktop installers](https://github.com/oscarrc/meetclerk/actions/workflows/desktop.yml/badge.svg)](https://github.com/oscarrc/meetclerk/actions/workflows/desktop.yml)
[![Website](https://github.com/oscarrc/meetclerk/actions/workflows/website.yml/badge.svg)](https://github.com/oscarrc/meetclerk/actions/workflows/website.yml)
[![GitHub release](https://img.shields.io/github/v/release/oscarrc/meetclerk?include_prereleases&label=download&color=8769bf)](https://github.com/oscarrc/meetclerk/releases)

**[Website](https://meetclerk.oscarrc.me) · [Watch the tour](https://meetclerk.oscarrc.me/#tour) · [Download the beta](https://github.com/oscarrc/meetclerk/releases)**

</div>

![Meetclerk showing an Atlas design review with decisions, owners, due dates and audio playback](apps/web/public/media/summary-1840.webp)

Meetclerk is a local meeting recorder for Windows, macOS and Linux. It captures your microphone and system audio without joining your call as a participant. You can record without an account or AI models. Once your models are installed, transcription, summaries and search work offline.

## Download

Choose an installer from [GitHub Releases](https://github.com/oscarrc/meetclerk/releases). The installer includes recording and keyword search. Download only the models you want during setup or later in Settings.

| Platform | Installer | Requirements |
| --- | --- | --- |
| Windows | EXE | x64 and WebView2 |
| macOS | DMG | Apple silicon, macOS 14.6 or newer |
| Linux | AppImage | x64, PulseAudio or PipeWire with PulseAudio compatibility, and `parec` |

On Linux, mark the AppImage executable before opening it. Debian and Ubuntu provide `parec` in `pulseaudio-utils`. A tray host lets you reopen Meetclerk from the system tray. Launching the app again also brings it forward.

**Beta status** · Linux has been tested with virtual audio devices. The Windows and macOS packages still need hands-on audio and permission checks. See the [verification checklist](tasks.md) before relying on Meetclerk for an important call.

### Updates and downloads

Install version 0.0.3 manually if you are upgrading from 0.0.2 or earlier. From 0.0.3 onward, Meetclerk checks GitHub for updates when the library opens and every six hours. Click **Up to date** at the bottom of the sidebar to check again. Model downloads appear just above it with a progress bar for each model.

Click **Update to v…** to download and verify the signed update. Meetclerk installs it and restarts. If a meeting or settings panel is open, a recording or processing job is active, or models are downloading, finish that work and click **Restart to update**. On Linux, run the AppImage from a writable location. On macOS, move Meetclerk into Applications before updating.

## From calendar to conversation

| Start from your calendar | Return to a meeting |
| --- | --- |
| ![Calendar with two scheduled calls and Record buttons](apps/web/public/media/calendar-1840.webp) | ![Timeline of meeting excerpts grouped by day](apps/web/public/media/timeline-1840.webp) |
| **Edit your notes** | **Find a spoken decision** |
| ![Rich text notes with a follow-up for Monday](apps/web/public/media/notes-1840.webp) | ![Search result for a keyboard shortcut in the Atlas meeting](apps/web/public/media/search-1840.webp) |

## Record and find a meeting

1. Choose local models or continue without downloads. The second step lets you connect a calendar or skip it. Downloads come from Hugging Face. Meetclerk verifies each file against a pinned checksum. Settings also accepts the exact model files listed in `crates/app/models.json`.
2. Run a private audio test and listen to both sides. The microphone is on the left channel and system playback is on the right. All system sounds can be captured. Tell everyone before starting.
3. Choose Record next to an event or start an unscheduled recording. The default global shortcut is Ctrl+Shift+R on Linux and Windows or Command+Shift+R on macOS, when supported by the desktop. To change it, open Settings → Recording, click the shortcut beside Quick recording and press a new combination. Escape cancels the change.
4. Closing the window hides it in the tray. Scheduled end reminders never stop capture. To quit, use the tray menu. Quitting while recording requires confirmation and leaves a recoverable draft.
5. On Stop, replay the draft. Keep audio saves the WAV and starts processing. Keep text only removes the temporary WAV after a transcript and summary are saved. If processing fails, the draft remains available for retry. Discard requires confirmation. Drafts remain on disk until you choose.
6. Meetings open on Summary. For a transcript match, choose Transcript to see the highlighted passage and select it for playback. Edit the title, summary or notes. Download offers the full meeting, summary or notes as Markdown, the transcript as text and saved audio as WAV.
7. To keep the text, choose **Remove audio**. To delete the saved meeting, select the trash icon next to Download and confirm **Delete meeting**. This removes its local recording, transcript, summary, notes and search entries. Exported files and the original calendar event stay intact.

With Whisper installed, live captions appear above the recorder. Toggle the captions button to hide or show them. “You” is the microphone and “Others” is audio playing on the computer. Recent words may change. If live processing falls behind, the recording continues and Meetclerk finishes transcribing when you save. To transcribe only after recording, turn off **Settings → Recording → Live transcript**.

Installers built from this branch contain no model weights. Version 0.0.5 included the Silero speech detector. In newer builds, choosing to download models during setup also downloads Silero (885 KB) to filter background noise on each channel. You can download, import or remove it separately in **Settings → Local models**. Without Silero, Whisper still transcribes offline using a basic volume threshold.

**Settings → Local models → Spoken language** defaults to **Automatic**. Once Meetclerk identifies the meeting language with enough confidence, it uses that language for both sides of the conversation. If the first few captions use the wrong language, select the spoken language before recording your next meeting.

Enable **Settings → Local models → Distinguish individual speakers** to download two additional models (36 MB). Meetclerk groups voices locally after you stop. Click the pencil next to a label in **Transcript** to name that speaker throughout the meeting and in text exports. Names are specific to one meeting. Check the labels if people share a microphone or talk at the same time.

Use Ctrl+K (Command+K on macOS) to search. SQLite FTS5 finds words and prefixes. To see related meetings below keyword results, install a MiniLM model in onboarding or Settings → Local models. Multilingual MiniLM L12 (132 MB) is recommended for searches across languages, including Spanish and English. English MiniLM L6 (25 MB) uses less memory. Choose Keywords only to skip both. Meetclerk indexes saved titles, summaries, notes and transcript passages locally. Switching models rebuilds the vector index locally without changing meeting content. Rust compares the query with passage vectors stored in the same SQLite database. Keyword search remains available during indexing or if the model fails to load. MCP search remains keyword-only.

Summaries start with a sentence for the timeline. Key excerpts uses English and Spanish cues to group transcript sentences into key points, decisions, tasks and questions. Task owners and dates are extracted from common phrases and may be missed. Qwen3 generates the opening sentence and explains the key points. Generated text can contain errors. Verify important statements against the recording. Whisper Tiny, Base and Small and Qwen3 0.6B, 1.7B, 4B and 8B run locally. Larger models need more memory. The app queues one inference job at a time.

## Calendars

Calendar shows synced events even when you never recorded them. After a scheduled event ends, it also appears in Timeline. If you delete its last saved meeting, **No recording** opens the event details. Deleting a meeting during its calendar slot suppresses automatic recording for the rest of that occurrence.

In onboarding or Settings, connect an iCalendar file, subscribe to an HTTPS or Webcal feed, or connect a provider. The app refreshes connected sources on startup and every 15 minutes. A connected file must remain at its original path. Automatic recording is off by default. You can enable it separately for each source. Private and all-day events never auto-start.

Google needs a desktop OAuth client with Calendar API access. Paste the client JSON or ID in the calendar form. Outlook needs a public desktop client ID with a localhost redirect and delegated Calendars.Read access. Both read the primary calendar. Credentials use the operating system keyring. Without a usable system keyring, network connections last for the current session only.

## Assistant access

MCP is off until you grant a named client access in Settings. Paste the copied configuration into the client's MCP configuration. Protect the token like a password. Anyone with a copy inherits that grant. Clients can forward results to external services.

The stdio server supports meeting lists, search, details, transcript ranges, decisions, action items and upcoming events. Access is read-only. Summaries may quote spoken words even if detailed transcript access is disabled. Pending drafts, private meetings, audio tests and excluded calendars are filtered. Revocation applies to the next request. The client can launch the server when the UI is closed. There is no permanent network listener.

## Privacy and current limits

Audio uses 16 kHz stereo PCM WAV. A single recording reaches the format's 4 GiB limit in about 18 hours and 38 minutes. Long calls, physical device swaps, actual provider accounts and native calls on all three platforms still need validation. The app warns about lost sources. It does not automatically switch to another microphone. Meeting data is stored locally without application-level encryption. Audio removal is ordinary file deletion.

## Build from source

For development, install Node 24 or 25, pnpm 12.29.0, stable Rust with Cargo, CMake, Clang with libclang, a C++ compiler and the Tauri 2 platform prerequisites. Linux builds need WebKitGTK 4.1, GTK 3, AppIndicator, ALSA, OpenSSL and D-Bus development files. The packaged app runs without Node or Cargo. Run the following commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm start
```

Builds run without downloading model weights. Since 0.0.2, the app stores optional search models in the profile’s `models/` directory. When upgrading from a version that bundled MiniLM, select Download or Import once in Settings → Local models to restore semantic search. Keyword search remains available throughout.

Run `pnpm run package` on each target OS to build the Linux AppImage, macOS DMG or Windows installer. The macOS app has an ad hoc signature and lacks Apple notarization. The Windows and Linux packages are unsigned.

## Workspace

Meetclerk runs on Tauri 2 and Rust. The TypeScript frontend built with React and Astryx lives in `apps/desktop/src`. The Tauri shell in `apps/desktop/src-tauri` handles windows, the tray, shortcuts, system dialogs, notifications and the command bridge.

| Rust package | Responsibility |
| --- | --- |
| `crates/app` | Tauri-independent recording and meeting workflows, local models, playback, export and semantic search |
| `crates/audio` | Native input capture, stereo WAV writing and recovery |
| `crates/core` | SQLite library, draft retention and the stdio MCP server |
| `crates/calendar` | iCalendar, Webcal, Google and Microsoft calendars |
| `crates/transcribe` | Separate workers for Whisper transcription and local speaker detection |

Cargo and pnpm share the repository root. The [Astro website](apps/web/README.md) lives in `apps/web`. Start it with `pnpm --filter @meetclerk/web dev`. Each app owns its dependencies. Use `pnpm --filter meetclerk add <package>` for desktop UI dependencies. Commit both lockfiles.

`pnpm build` and `pnpm test` run across the workspace. `pnpm start` and `pnpm run package` target the desktop app. The packaging script stages the Rust executables, embeds the UI and copies the native installer to `release/`.

## Desktop frontend

Under `apps/desktop/src`, the `app/` directory owns startup, onboarding handoff and state refresh. `features/` groups audio, library, meetings, models, onboarding and settings. Each feature keeps its hooks, components and styles together. The stylesheet entry point is `style.css`.

Use `components/` for controls shared across features. `shared/types.ts` defines the data and command contracts. `shared/bridge.ts` handles Tauri commands and events. Keep calls to the native API there.

Run `pnpm typecheck` to check the UI and Node tooling separately. The desktop workflow runs these checks before Vite builds the UI. Node runs the TypeScript build scripts directly.

## Verification

Run the workspace tests from the root. The default tests run without model weights. To exercise multilingual search and model switching, point `MEETCLERK_TEST_MODELS` at a directory containing the catalog files `minilm.gguf` and `multi.gguf`, then run `cargo test -p meetclerk-app -- --ignored`. The Linux audio test also needs Cargo on PATH, PipeWire, pipewire-pulse, WirePlumber and PulseAudio utilities.

```sh
pnpm typecheck
pnpm test
pnpm --filter meetclerk exec bash test/capture-pulse.sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
```

The audio harness uses a private PipeWire server with virtual microphone and system playback sources. It checks channel separation, pause, recovery and recording duration. For a separate local profile, run `pnpm start --user-data-dir=/absolute/path/to/test-profile` with the main app closed.

## Release workflow

Match the desktop version to the tag, then push a new tag such as `v0.0.2`. The [desktop workflow](.github/workflows/desktop.yml) builds Linux, Windows and macOS installers and publishes a GitHub release once all three builds pass. Tags with a suffix are for packaging only. A suffix such as `-macos.1` runs only the macOS build.

The Mac build uses macOS 26. It verifies the DMG and creates the update archive without installing or launching the app. If the Mac job fails and the other two builds succeeded, open **Actions → Desktop installers → Run workflow** on `main`. Enter the failed tag run’s numeric ID from its URL. The workflow checks the tag, rebuilds the same commit on macOS 26, and reuses the original Linux and Windows installers. Those installers expire after seven days.

After publication, the [Astro website](apps/web/README.md) deploys from `main` with the latest full release’s tag and installer URLs. The live site stays unchanged during packaging. Merges to `main` do not trigger a build.

The release job signs the AppImage, Windows installer and macOS app archive with the `TAURI_SIGNING_PRIVATE_KEY` Actions secret. It publishes the version-bound signatures and URLs in `latest.json`. The app verifies packages with the public key in the Tauri configuration. Keep a private backup of the signing key outside Git. The DMG remains the macOS download for manual installation.

See the [product requirements](PRD.md) for the original scope. To report a problem, [open an issue](https://github.com/oscarrc/meetclerk/issues) with your OS, app version and steps to reproduce it. Please leave out private recordings, transcripts, calendar URLs and access tokens.
