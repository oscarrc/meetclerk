# Meetclerk v1

Design brief from the original planning conversation. The working prototype and its verified scope are described in README.md.

## Product goal

Record both sides of a meeting without sending a bot into the call. Find a decision later, read the summary, and jump to the moment someone said it. Meetclerk runs on Windows, macOS, and Linux, with an AppImage for Linux. It requires no hosted backend or Meetclerk account.

## User requirements

- Start a recording from a calendar event or record an unscheduled conversation.
- Support standard iCalendar files and Webcal subscriptions. Include direct Google Calendar and Outlook connections where desktop authentication works without a hosted backend.
- Capture the microphone and the audio the user hears, including through headphones. Show the recording state throughout the session.
- After stopping, offer to keep the audio, keep only the text, or discard the draft. Remove temporary audio only when text is saved successfully or the user confirms deletion.
- Closing the window hides Meetclerk in the system tray. Recording and reminders continue. Confirm before quitting during capture.
- At the scheduled end, notify the user and keep recording until the user stops it. A missed or dismissed notification must leave the recorder running.
- Let users choose the transcription and summary models during onboarding. Process meetings locally. Once the models are installed, recording, transcription, summaries, and search work offline.
- Provide a polished desktop library with search, a chronological timeline, and a calendar.
- Include Model Context Protocol (MCP) integration for third-party AI assistants in v1.

## Proposed v1 experience

### First run

Show a short privacy explanation. Request audio permissions, display overlapping microphone and system waveforms, and offer a test recording with playback. Recommend a model pair based on available hardware and storage. Show download sizes and let users select each model independently. Allow recording while downloads run or when users skip AI setup.

Settings support resumable downloads, integrity checks, model licenses, compatible local imports, removal, switching models, and reprocessing saved meetings. Users can choose transcript and summary languages independently. Calendar setup is optional.

### Before and during the call

A reminder offers Start recording, Remind me later, and Dismiss. Automatic start is off by default and requires explicit opt-in per calendar. A global shortcut starts an unscheduled recording.

A compact recorder shows elapsed time, overlapping live audio waveforms, pause, and stop. Warn when a source disconnects or falls silent. Prefer application playback capture where reliable. Explain when the selected source includes unrelated system sounds. Show a dismissible reminder toast when recording starts. Let the user opt out and re-enable it in Settings.

At the scheduled end, offer Stop and summarize, Continue recording, and Remind me in 10 minutes. A calendar update or cancellation cannot stop the recording or delete an existing session.

### After the call

Save audio incrementally. Transcription may run in the background if it cannot disrupt capture. On explicit stop, finish transcription and generate an editable summary with decisions, action items, open questions, and timestamped evidence. Preserve the audio if inference fails. Allow retry after restart.

Today shows upcoming meetings and processing status. Search covers titles, participants, transcripts, summaries, and notes. A transcript match opens the corresponding playback position. The calendar and timeline open the same meeting record. Include Markdown and transcript export, configurable retention, and an option to remove audio while keeping notes.

### Third-party assistants

Propose a bundled meetclerk-mcp executable that a local client starts over standard input and output. It shares the Rust domain and storage code with the desktop app. Local reads can work with the UI closed. Commands that affect capture go through the running desktop app.

- Start with MCP disabled. Explain that an external client can forward retrieved content to a cloud model.
- After opt-in, allow scoped search, meeting lists, metadata, and summaries. Support retrieval of transcript ranges, decisions, action items, and upcoming events with appropriate permissions.
- Proposed write tools add notes and tags, update tasks, regenerate summaries, and request recording controls. Require explicit permission for writes and in-app confirmation for start and stop. Exclude raw audio and deletion by default.
- Enforce per-client access, private meeting and calendar exclusions, revocation, and an activity log. Treat transcript text as untrusted data. A spoken instruction cannot grant permission.
- Validate a client identity mechanism before relying on per-client grants. Define how approval requests behave when the UI is closed. Deny requests that require unavailable approval.

## Engineering direction under consideration

| Area | Proposed approach |
|---|---|
| Desktop | Tauri 2, Rust, React, TypeScript, Vite |
| UI | Use Astryx for the desktop interface. |
| Capture | Windows WASAPI loopback, macOS Core Audio taps, Linux PipeWire. Validate the proposed macOS 14.2 minimum. Store separate synchronized microphone and playback tracks. Evaluate Ogg Opus. |
| Local AI | Bundle whisper.cpp and llama.cpp as isolated workers. Benchmark multilingual Whisper Small and quantized Qwen3 4B as starting candidates. No default pair or performance targets are final. |
| Storage | SQLite with FTS5 and local audio files. Separate calendar occurrences from recordings. Persist transcript segments, summaries, tasks, tags, and recoverable jobs. |
| Calendars | Handle recurrence exceptions, cancellations, time zones, and rescheduling. Use desktop OAuth with PKCE and read-only access for Google Calendar and Microsoft Graph. A temporary local sign-in callback is acceptable. Keep tokens and private feed URLs in the OS credential store. |
| MCP | Evaluate the Rust rmcp SDK and local IPC for actions. Avoid a permanent network listener. |
| Distribution | Windows installer, macOS DMG, Linux AppImage. Validate signing, notarization, permissions, and bundled workers on each target. |

## First proofs and acceptance checks

1. Capture a browser call and a native call on each OS. Replay both tracks through a headset test, a device change, and a long session. Check synchronization, unrelated audio, and recovery after interruption.
2. Verify model selection, meeting detail, and the floating recorder in Astryx. Check keyboard navigation, focus, dark mode, long transcripts, and each target webview.
3. Run a meeting past its scheduled end. Dismiss the reminder, record another sentence, then stop. Confirm the final sentence appears in playback, the transcript, and search.
4. With models installed and the network disconnected, record, summarize, restart, and reopen a result at its timestamp.
5. Connect an MCP client. Verify that private meetings never appear in search or direct lookup, that revocation takes effect, and that an unconfirmed recording request has no effect.

Speaker diarization for individual remote participants, semantic search, built-in AI chat, and CalDAV are candidates for later releases.
