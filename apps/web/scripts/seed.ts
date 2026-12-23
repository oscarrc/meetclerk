import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

const dir = process.argv[2]
const db = new DatabaseSync(join(dir, 'library.sqlite'))
db.exec(readFileSync('../../crates/core/src/schema.sql', 'utf8'))
db.prepare('INSERT INTO settings VALUES (1,?)').run(
  JSON.stringify({ onboarded: true, hideRecordingNotice: true }),
)
const lines = [
  'Before we close, can we settle the new workspace design for Atlas?',
  'Yes. Everyone found their recent projects faster with the simpler sidebar.',
  'Let’s keep the sidebar collapsed by default and put recent projects first.',
  'What about the command menu? People had trouble finding it in the first round.',
  'We agreed to keep the keyboard shortcut visible next to search.',
  'I’ll update the prototype today. Can we run the next usability test on Friday?',
  'Friday works. I’ll book the sessions and share the interview guide.',
  'Great. Let’s check the results together on Monday before we ship.',
]
const excerpt =
  'The team agreed on a simpler workspace for Atlas and a final round of usability testing.'
const summary = `${excerpt}

## Key decisions

- **Navigation.** Collapse the sidebar by default and put recent projects first.
- **Search.** Keep the keyboard shortcut visible beside the search field.

## Next steps

| Task | Owner | Due |
| --- | --- | --- |
| Update the workspace prototype | Maya | Today |
| Run the usability sessions | Luca | Friday |
| Review the findings | Team | Monday |`
const audio: Buffer[] = []
let frames = 0
const segments = lines.map((text, i) => {
  const raw = execFileSync('espeak-ng', ['--stdout', '-v', i % 2 ? 'en-us' : 'en-gb', '-s', '148', text])
  const pcm = execFileSync(
    'ffmpeg',
    ['-loglevel', 'error', '-i', 'pipe:0', '-ar', '16000', '-ac', '2', '-f', 's16le', 'pipe:1'],
    { input: raw, maxBuffer: 4000000 },
  )
  const start = frames / 16000
  audio.push(pcm)
  frames += pcm.length / 4
  return { start, end: frames / 16000, text }
})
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
    duration: i ? [0, 1536, 875, 1145, 2484, 1673][i] : frames / 16000,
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
    writeFileSync(join(dir, 'speech.pcm'), Buffer.concat(audio))
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-f',
      's16le',
      '-ar',
      '16000',
      '-ac',
      '2',
      '-i',
      join(dir, 'speech.pcm'),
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
