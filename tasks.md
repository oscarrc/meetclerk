# Meetclerk v1 checklist

These checks apply to the current Tauri app. Record the commit, OS, hardware, models and result for each run. Use test meetings and keep recordings, credentials and personal calendar data out of Git. Check off a cross-platform item only after it passes on all listed targets.

## Pending verification

### Capture and recovery

- [ ] On Linux, Windows and macOS, record a browser call and a native call. Replay both voices separately and together. Check for echo, clipping, missing audio and unrelated playback.
- [ ] Test speakers, wired headphones and Bluetooth. Change the active input and output during capture, disconnect and reconnect them, and confirm silence and disconnect warnings appear. Document any lost audio.
- [ ] Run a two-hour call with timing cues at the start, middle and end. Measure drift between microphone and playback, including after pause and resume.
- [ ] Interrupt capture, restart the app and recover the draft. Confirm the WAV plays and the draft stays private until saved.
- [ ] Close to tray during capture. Confirm recording continues, reminders appear and cancelling Quit leaves capture running.

### Scheduled end and calendars

- [ ] Record past the scheduled end, dismiss the notification, say a unique final sentence and stop manually. Find that sentence in playback, the transcript and search.
- [ ] Test Continue recording and the ten-minute reminder. Ignore one reminder entirely. Confirm only an explicit stop ends capture.
- [ ] Connect real Google and Outlook test accounts. Check read-only sign-in, refresh after restart, expired credentials, revocation and reconnection.
- [ ] Check file, Webcal and provider calendars across time zones and daylight saving changes. Reschedule one recurring occurrence and cancel another. Verify that updates leave active and saved recordings intact.
- [ ] Check that automatic recording requires per-calendar opt-in and skips private and all-day events.

### Offline processing and search

- [ ] Install models, disconnect the network, record, transcribe and summarize. Restart offline, find a transcript match and verify the playback position against the spoken passage.
- [ ] Test English and Spanish meetings, cross-language search and long transcripts. Compare excerpts, decisions, owners, deadlines and open questions with the original speech.
- [ ] Interrupt downloads and processing. Verify resume, checksum rejection, retry after restart and preservation of audio until text-only saving succeeds.
- [ ] Benchmark Whisper Small and Qwen3 4B against smaller options. Record peak memory, processing time and free storage to check the onboarding recommendations.

### Desktop UI and distribution

- [ ] On all three native webviews, check onboarding, model selection, recorder, meeting detail and long transcripts with keyboard navigation, focus rings, both themes and the minimum window size.
- [ ] Install the Linux AppImage on a clean machine. Check audio dependencies, tray, shortcuts, bundled workers, local search and MCP with the window closed.
- [ ] Build and install the Windows installer and macOS DMG on clean systems. Verify microphone and playback permissions, permission denial and retry, tray, shortcuts, workers and offline models.
- [ ] Confirm the minimum supported macOS version. Verify Windows signing and macOS signing and notarization before distribution.

### Assistant access

- [ ] Connect a third-party MCP client to the packaged app. Check disabled-by-default access, scoped transcript ranges, private meetings, excluded calendars, drafts and audio tests through search and direct lookup.
- [ ] Revoke a grant while the client is connected. Verify the next request fails, check the activity log and repeat with the UI closed.
- [ ] Verify that transcript instructions cannot change permissions and that unsupported recording requests have no effect.

## Implementation backlog

These require product or engineering work before their final acceptance checks.

- [ ] Improve recovery after device changes and evaluate capture of a single application's playback.
- [ ] Evaluate Opus storage against WAV for size, audio quality, seeking and recovery.
- [ ] Simplify provider sign-in so users can connect calendars without supplying developer credentials.
- [ ] Add persistent, editable action items and meeting tags.
- [ ] Define MCP client identity and approval handling. Add separately authorized notes, tags, task updates and summary regeneration.
- [ ] Add in-app approval for MCP recording controls. Verify that denied, unanswered and unavailable approvals never start or stop recording.
