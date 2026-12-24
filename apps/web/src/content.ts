export const chapters = [
  {
    name: 'calendar',
    label: 'Calendar',
    copy: 'Start recording from the Atlas weekly sync on the studio calendar.',
  },
  {
    name: 'recording',
    label: 'Recording',
    copy: 'Watch the audio levels, then stop and choose what to keep.',
  },
  {
    name: 'timeline',
    label: 'Timeline',
    copy: 'Open yesterday’s Atlas design review from the timeline.',
  },
  {
    name: 'summary',
    label: 'Summary',
    copy: 'Check the decision about the keyboard shortcut and review next steps.',
  },
  { name: 'notes', label: 'Notes', copy: 'Add a reminder to share the findings on Monday.' },
  {
    name: 'transcript',
    label: 'Transcript',
    copy: 'Select the line at 00:21 to hear the decision in the saved recording.',
  },
  { name: 'search', label: 'Search', copy: 'Search for “shortcut” to find the original passage.' },
] as const

export const steps = [
  {
    name: 'capture',
    label: 'Capture',
    start: 'calendar',
    focus: 'recording',
    crop: 'agenda',
    width: 1320,
    height: 824,
    title: 'Record both sides of the call.',
    copy: 'Start from your calendar or use a shortcut. Meetclerk records your mic and system audio without joining the call.',
    alt: 'Calendar with Record buttons for Atlas weekly sync and Research interviews',
  },
  {
    name: 'understand',
    label: 'Understand',
    start: 'timeline',
    focus: 'summary',
    crop: 'decisions',
    width: 1060,
    height: 550,
    title: 'See what the team decided.',
    copy: 'Open a meeting from your timeline. Read the local summary and check the decisions, tasks and due dates.',
    alt: 'Atlas design review with the decision to keep the keyboard shortcut visible and a table of next steps',
  },
  {
    name: 'remember',
    label: 'Remember',
    start: 'notes',
    focus: 'transcript',
    crop: 'passage',
    width: 960,
    height: 524,
    title: 'Keep the words behind the decision.',
    copy: 'Add your own notes. If you kept the audio, select a line in the transcript to replay that moment.',
    alt: 'Transcript with the decision about a keyboard shortcut selected at 00:21',
  },
  {
    name: 'rediscover',
    label: 'Rediscover',
    start: 'search',
    focus: 'search',
    crop: 'result',
    width: 1056,
    height: 350,
    title: 'Find it again, even without the exact words.',
    copy: 'Search for a phrase or use semantic search to find related ideas across meetings, even between English and Spanish.',
    alt: 'Searching for “shortcut” returns the line from Atlas design review',
  },
] as const

export const questions = [
  {
    id: 'recording',
    title: 'Recording calls',
    items: [
      [
        'Does a bot join my call?',
        'No. Meetclerk records your microphone and system playback on your computer. Other sounds, including notifications, can be recorded too. Tell participants and get permission before you start.',
      ],
      [
        'Which calendars can I connect?',
        'Import an iCalendar file or subscribe to an HTTPS or Webcal feed. Google Calendar and Outlook connections need your own desktop OAuth client and are still being tested. Automatic recording is off by default. Private and all-day events never start it.',
      ],
      [
        'What happens if I close the window?',
        'Meetclerk stays in the system tray. A scheduled end reminder leaves recording running until you stop. Quitting from the tray during a recording asks for confirmation and leaves a recoverable draft.',
      ],
    ],
  },
  {
    id: 'models',
    title: 'Local AI and search',
    items: [
      [
        'Can I use Meetclerk offline?',
        'Yes. Recording works without models or an account. Download models for transcription, summaries or semantic search from Hugging Face or import supported files once. Installed models work offline. Connected calendars need a network connection to refresh.',
      ],
      [
        'How does semantic search work?',
        'Press Ctrl+K or Command+K to find words and prefixes without a download. For related results, install English or multilingual MiniLM in Settings → Local models. It compares your query with titles, summaries, notes and transcript passages on your device. Keyword search stays available while the index builds.',
      ],
      [
        'What goes into a summary?',
        'Key excerpts uses English and Spanish phrases to pick out decisions, tasks and questions. Qwen3 can write a recap and explain key points. Owners and dates can be missed, and generated text can be wrong. Check important details against the recording.',
      ],
    ],
  },
  {
    id: 'privacy',
    title: 'Privacy and storage',
    items: [
      [
        'Can I keep the text without the audio?',
        'Yes. Choose Keep text only when you stop. Meetclerk deletes the temporary WAV after saving the transcript and summary. If processing fails, the draft stays on disk so you can retry.',
      ],
      [
        'How long does Meetclerk keep recordings?',
        'In Settings, choose to keep audio until you remove it or set a limit of 7, 30 or 90 days. On startup, Meetclerk removes older audio from successfully processed meetings. Text and unsaved drafts stay on your device.',
      ],
      [
        'Is my library encrypted?',
        'Meetclerk stores meeting data locally without adding its own encryption. Removing audio uses ordinary file deletion. A private meeting is hidden from MCP clients, but it still exists on your computer.',
      ],
    ],
  },
  {
    id: 'access',
    title: 'Exports and licensing',
    items: [
      [
        'Can I export a meeting?',
        'Yes. Export a full meeting, summary or notes as Markdown, a transcript as plain text, or saved audio as a WAV file.',
      ],
      [
        'What does the beta cost, and how is it licensed?',
        'The beta download requires no payment or subscription. Future pricing and an application license are not published in the repository. Model licenses are separate. Meetclerk lists MIT for Whisper and Apache 2.0 for Qwen3 and MiniLM.',
      ],
    ],
  },
] as const
