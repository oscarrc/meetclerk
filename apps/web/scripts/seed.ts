import { excerpt, summary } from './atlas.ts'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

const dir = process.argv[2]
const db = new DatabaseSync(join(dir, 'library.sqlite'))
db.exec(readFileSync('../../crates/core/src/schema.sql', 'utf8'))
db.prepare('INSERT INTO settings VALUES (1,?)').run(
  JSON.stringify({ onboarded: true, hideRecordingNotice: true, language: 'en' }),
)
const audio = process.env.MEETCLERK_DEMO_AUDIO
const whisper = process.env.MEETCLERK_DEMO_WHISPER
if (!audio || !whisper) throw new Error('Provide MEETCLERK_DEMO_AUDIO and MEETCLERK_DEMO_WHISPER')
mkdirSync(join(dir, 'models'), { recursive: true })
copyFileSync(whisper, join(dir, 'models', 'ggml-tiny.bin'))

const lines: [number, string, string][] = [
  [0, 'You', 'Can we settle the new workspace design for Atlas?'],
  [5, 'Speaker 1', 'Everyone found their recent projects faster with the simpler sidebar.'],
  [12, 'You', 'What about the command menu? People had trouble finding it in the first round.'],
  [21, 'Speaker 1', 'We agreed to keep the keyboard shortcut visible next to search.'],
  [25, 'You', 'I’ll update the prototype today. Can we run the next usability test on Friday?'],
  [31, 'Speaker 1', 'Friday works. I’ll book the sessions and share the interview guide.'],
  [36, 'You', 'Great. Let’s check the results together on Monday before we ship.'],
]
const segments = lines.map(([start, speaker, text], i) => ({
  start,
  end: lines[i + 1]?.[0] ?? 41,
  text,
  speaker,
}))
const now = new Date()
const day = (offset: number, hour: number, minute = 0) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, hour, minute)
const stamp = (time: Date) => time.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
const calendar = join(dir, 'Studio.ics')
const events = [
  'Atlas weekly sync',
  'Research interviews',
  'Studio planning',
  'Copy review',
  'Launch check-in',
].map((title, i) => {
  const start = day([0, 0, 1, 2, 5][i], [13, 15, 10, 14, 11][i])
  return [
    'BEGIN:VEVENT',
    'UID:studio-' + i,
    'DTSTAMP:' + stamp(now),
    'DTSTART:' + stamp(start),
    'DTEND:' + stamp(new Date(+start + 1800000)),
    'SUMMARY:' + title,
    'END:VEVENT',
  ]
})
writeFileSync(
  calendar,
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Studio//Meetings//EN',
    ...events.flat(),
    'END:VCALENDAR',
    '',
  ].join('\r\n'),
)
writeFileSync(
  join(dir, 'calendars.json'),
  JSON.stringify([{ id: randomUUID(), type: 'file', name: 'Studio', path: calendar, events: [] }]),
)
const excerpts = [
  excerpt,
  'Participants found recent projects faster with the new navigation.',
  'The studio chose two directions for the next prototype.',
  'The mobile team agreed on a smaller tab bar.',
  'The first release will include the redesigned workspace.',
  'The design team reviewed the new project picker.',
]
const titles = [
  'Atlas design review',
  'Research debrief',
  'Studio planning',
  'Mobile navigation',
  'Launch checklist',
  'Weekly critique',
]
for (const [i, title] of titles.entries()) {
  const id = randomUUID()
  const start = +day(-1 - i, 10 + (i % 4), 30)
  const meeting = {
    id,
    title,
    start,
    status: 'Ready',
    duration: i ? [0, 1536, 875, 1145, 2484, 1673][i] : 41,
    participants: [],
    audio: !i,
    private: false,
    pending: false,
    test: false,
    notes: i
      ? ''
      : `## Usability test

- Ask each participant to find their last project.
- Watch how they open search without a prompt.

**Follow up** with Luca after Friday’s sessions.`,
    segments: i ? [] : segments,
    excerpt: excerpts[i],
    summary: i ? excerpts[i] : summary,
  }
  if (!i) {
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-stream_loop',
      '-1',
      '-i',
      audio,
      '-t',
      '41',
      '-ar',
      '16000',
      '-ac',
      '2',
      join(dir, id + '.wav'),
    ])
  }
  db.prepare('INSERT INTO meetings VALUES(?,?)').run(id, JSON.stringify(meeting))
  db.prepare('INSERT INTO search VALUES(?,?)').run(
    id,
    [title, meeting.summary, ...meeting.segments.map((s) => s.text)].join('\n'),
  )
}
db.close()
