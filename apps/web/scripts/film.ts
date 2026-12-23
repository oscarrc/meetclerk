import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { readdirSync, writeFileSync } from 'node:fs'
const root = process.argv[2]
const out = 'public/media/'
const input = root + '/screen.mkv'
const ff = (...args: string[]) =>
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' })
const x = (...args: (string | number)[]) => execFileSync('xdotool', args.map(String))
const click = () => x('click', 1)
let prev = [1200, 792]
async function move(a: number, b: number, ms = 850) {
  const t = performance.now()
  for (;;) {
    const p = Math.min(1, (performance.now() - t) / ms)
    const s = p * p * (3 - 2 * p)
    x(
      'mousemove',
      Math.round(prev[0] + s * (a - prev[0])),
      Math.round(prev[1] + s * (b - prev[1]) - Math.sin(p * Math.PI) * 42),
    )
    if (p === 1) break
    await wait(14)
  }
  prev = [a, b]
  await wait(180)
}
prev = [1050, 100]
x('mousemove', ...prev)
const file = readdirSync(root).find((f) => f.endsWith('.wav'))!
const started = performance.now()
const now = () => Number(((performance.now() - started) / 1000).toFixed(2))
const marks: Record<string, { at: number; focus: number }> = {}
function chapter(name: string) {
  const cue = { at: now(), focus: 0 }
  marks[name] = cue
  return () => {
    cue.focus = now()
  }
}
const film = spawn(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-f',
    'x11grab',
    '-framerate',
    '30',
    '-video_size',
    '2300x1580',
    '-i',
    process.env.DISPLAY!,
    '-an',
    '-c:v',
    'libx264rgb',
    '-crf',
    '0',
    '-preset',
    'ultrafast',
    '-threads',
    '6',
    input,
  ],
  { stdio: 'inherit' },
)

const calendar = chapter('calendar')
marks.calendar.at = 0
await wait(1200)
await move(162, 525, 650)
click()
await wait(1150)
calendar()
await move(2060, 1192, 1000)
const recording = chapter('recording')
click()
for (const sink of ['meetclerk_mic', 'meetclerk_playback']) {
  spawn('paplay', ['-d', sink, root + '/' + file], { stdio: 'ignore' }).unref()
  await wait(480)
}
await move(1550, 1310, 480)
await wait(2600)
recording()
await move(1066, 1480, 650)
click()
await move(1050, 650, 650)
await wait(1250)
await move(152, 435, 720)
const timeline = chapter('timeline')
click()
await wait(750)
timeline()
await move(486, 758, 550)
await wait(950)
await move(946, 667, 660)
const summary = chapter('summary')
click()
await wait(950)
await move(1320, 900, 740)
summary()
await wait(1400)
await move(968, 306, 600)
const notes = chapter('notes')
click()
await wait(700)
await move(2110, 306, 660)
click()
await wait(500)
x('key', 'ctrl+End', 'Return')
x('type', '--delay', 80, 'Share the findings on Monday.')
await wait(550)
notes()
await move(2126, 305, 330)
click()
await wait(650)
await move(810, 303, 720)
const transcript = chapter('transcript')
click()
await wait(660)
await move(937, 797, 600)
click()
await wait(1300)
transcript()
await wait(580)
await move(175, 225, 700)
const search = chapter('search')
click()
await wait(460)
x('type', '--delay', 137, 'shortcut')
await wait(1450)
search()
await move(866, 820, 650)
await wait(700)
film.kill('SIGINT')
await once(film, 'exit')
const duration = Number(
  execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', input]),
)
writeFileSync('src/chapters.json', JSON.stringify({ duration, marks }, null, 2) + '\n')
console.log(duration, marks)
for (const width of [1840, 1150]) {
  const video = out + 'tour-' + width + '.mp4'
  ff(
    '-i',
    input,
    '-vf',
    'scale=' + width + ':-2:flags=lanczos,format=yuv420p',
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '18',
    '-g',
    '18',
    '-threads',
    '6',
    '-movflags',
    '+faststart',
    video,
  )
  for (const [name, time] of Object.entries({
    today: 0,
    ...Object.fromEntries(Object.entries(marks).map(([name, cue]) => [name, cue.focus])),
  })) {
    if (width === 1150 && name !== 'today') continue
    ff(
      '-ss',
      String(time),
      '-i',
      video,
      '-frames:v',
      '1',
      '-vf',
      'format=rgb24,format=bgra',
      '-lossless',
      '1',
      out + name + '-' + width + '.webp',
    )
  }
}
