import timing from './chapters.json' with { type: 'json' }
const { marks } = timing

export const chapters = [
  {
    name: 'calendar',
    label: 'Calendar',
    title: 'Start from your calendar',
    copy: 'Click Record next to the Atlas weekly sync.',
  },
  {
    name: 'recording',
    label: 'Recording',
    title: 'Follow the call as you record',
    copy: 'With Whisper installed, open captions to read along. Look for “You” and “Others” as the conversation unfolds.',
  },
  {
    name: 'timeline',
    label: 'Timeline',
    title: 'Find a past meeting',
    copy: "Open yesterday's Atlas design review in Timeline.",
  },
  {
    name: 'summary',
    label: 'Summary',
    title: 'Review decisions and tasks',
    copy: 'The team kept the shortcut next to search. Maya will update the prototype.',
  },
  {
    name: 'notes',
    label: 'Notes',
    title: 'Add a reminder',
    copy: 'Save a note to share the findings on Monday.',
  },
  {
    name: 'transcript',
    label: 'Transcript',
    title: 'Name a speaker and replay a line',
    copy: 'Rename Speaker 1 to Luca throughout the transcript. Click 00:21 to hear the decision.',
  },
  {
    name: 'search',
    label: 'Search',
    title: 'Find the same line later',
    copy: 'Search for "shortcut" across all your meetings to jump back to this conversation.',
  },
] as const

export const steps = [
  {
    name: 'capture',
    label: 'Record',
    start: marks.calendar.focus - 0.5,
    focus: 'recording',
    crop: 'agenda',
    width: 1320,
    height: 824,
    title: 'Read along as you record.',
    copy: 'Click Record on a calendar event or use a shortcut. Whisper transcribes both sides of the call on your computer.',
    alt: 'Calendar with Record buttons for Atlas weekly sync and Research interviews',
  },
  {
    name: 'understand',
    label: 'Summary',
    start: marks.timeline.at,
    focus: 'summary',
    crop: 'decisions',
    width: 1060,
    height: 550,
    title: 'Who agreed to do what?',
    copy: 'Open the meeting in Timeline to see decisions and tasks, with names and due dates when available.',
    alt: 'Atlas design review with the decision to keep the keyboard shortcut visible and a table of next steps',
  },
  {
    name: 'remember',
    label: 'Playback',
    start: marks.notes.at,
    focus: 'transcript',
    crop: 'passage',
    width: 960,
    height: 524,
    title: 'Hear the exact words.',
    copy: 'Name a speaker once to update all their lines. If you kept the audio, click 00:21 to hear the decision.',
    alt: 'Transcript with the decision about a keyboard shortcut selected at 00:21',
  },
  {
    name: 'rediscover',
    label: 'Search',
    start: marks.search.at,
    focus: 'search',
    crop: 'result',
    width: 1056,
    height: 350,
    title: 'Find a decision across meetings.',
    copy: 'Search for "shortcut" to find the original discussion, even if you forget which meeting it was in.',
    alt: 'A search for "shortcut" finds the matching line in the Atlas design review',
  },
] as const

export const questions = [
  {
    id: 'recording',
    title: 'Recording calls',
    items: [
      [
        'Does a bot join my call?',
        'No. Meetclerk records on your computer. It can pick up notifications and audio from other apps, too. Get permission from everyone on the call before you record.',
      ],
      [
        'How soon can I see the transcript?',
        'Install Whisper in Settings → Local models. While you record, open captions to see the transcript a few seconds behind the conversation. Recent words can change. If your computer falls behind, Meetclerk keeps recording and finishes the transcript after you stop.',
      ],
      [
        'Can Meetclerk tell speakers apart?',
        'Live captions show “You” for your microphone and “Others” for audio from your computer. For individual speakers, turn on Distinguish individual speakers in Settings → Local models. Two optional models group voices on your computer after the call. Click a speaker label to name that person throughout the meeting. Check the labels when people talk over each other.',
      ],
      [
        'Which calendars can I connect?',
        'Open an iCalendar file or subscribe to an HTTPS or Webcal feed. Google Calendar and Outlook each require your own desktop OAuth client. Both connections are still in testing.',
      ],
      [
        'Will Meetclerk record every meeting on my calendar?',
        'No. You can turn on automatic recording for individual calendars. Private events and all-day events never start a recording.',
      ],
      [
        'What happens if I close the window?',
        'Meetclerk keeps recording in the system tray, even after the scheduled end of the call. Click Stop to finish. If you quit from the tray, Meetclerk asks you to confirm and saves a draft you can reopen.',
      ],
    ],
  },
  {
    id: 'models',
    title: 'Local AI and search',
    items: [
      [
        'Can I use Meetclerk offline?',
        'Yes. You can record without an account or a model. For transcription, AI summaries or semantic search, download models from Hugging Face or import supported files. They run offline. Online calendars need a connection to refresh.',
      ],
      [
        'How do I search my meetings?',
        'Press Ctrl+K or Command+K to search for words and prefixes. For related results, open Settings → Local models and install English or multilingual MiniLM. It compares your search with meeting titles, summaries, notes and transcripts on your computer. Keyword search works while MiniLM builds its index.',
      ],
      [
        'How does Meetclerk write a summary?',
        'The built-in Key excerpts option picks out lines about decisions, tasks and questions in English or Spanish. Install Qwen3 for a written recap. Either option can miss names or dates. Check important details against the recording.',
      ],
    ],
  },
  {
    id: 'privacy',
    title: 'Privacy and storage',
    items: [
      [
        'Can I keep the text without the audio?',
        'Yes. Choose Keep text only when you stop. Meetclerk deletes the temporary audio file once it saves the transcript and summary. If processing fails, you can retry from the draft.',
      ],
      [
        'How long does Meetclerk keep recordings?',
        'Keep audio until you delete it, or set a limit of 7, 30 or 90 days in Settings. Each time you open Meetclerk, it removes audio past that limit from meetings it finished processing. It keeps the text and any unsaved drafts.',
      ],
      [
        'Is my library encrypted?',
        'Meetclerk stores your library on your computer and adds no encryption of its own. It deletes audio like any other file. Marking a meeting private hides it from connected assistants. The meeting stays on your computer.',
      ],
    ],
  },
  {
    id: 'access',
    title: 'Exports and licensing',
    items: [
      [
        'Can I export a meeting?',
        'Yes. Download the whole meeting, summary or notes as Markdown. You can also save the transcript as plain text and the recording as a WAV file.',
      ],
      [
        'Is the beta free?',
        "Yes. The beta is free. We haven't announced future pricing or published a license for the app. Whisper uses the MIT license. Qwen3 and MiniLM use Apache 2.0.",
        'pricing',
      ],
    ],
  },
] as const
