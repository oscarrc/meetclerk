// Finish the full-window recording after extracting unzoomed stills and the recorder clip.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import timing from '../src/chapters.json' with { type: 'json' }

const { recording, timeline, summary, notes, transcript, search } = timing.marks
const input = process.argv[2]
const out = 'public/media/'
const ff = (...args: string[]) =>
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' })

// Ease into an anchored crop, hold it still for reading, then reveal the next control.
// Perspective evaluates floating-point corners, avoiding integer crop jitter.
const shots = [
  [recording.at - 1.45, recording.focus + 0.94, 1.32, 0.97, 1],
  // Move in a little closer once both caption lines have room to appear.
  [recording.at + 1.3, recording.focus + 0.15, 1.24, 0.16, 1],
  [recording.focus + 0.96, timeline.at - 0.12, 1.42, 0.63, 0.12],
  [summary.at + 0.2, notes.at - 0.1, 1.48, 0.58, 0.11],
  [notes.at + 1.95, notes.focus + 0.36, 1.58, 0.5, 0.17],
  [transcript.at + 0.24, search.at - 0.23, 1.54, 0.5, 0.54],
  [search.at + 0.12, timing.duration + 2, 1.65, 0.5, 0.5],
]
function corner(axis: number, edge: number) {
  const size = axis === 3 ? 'W' : 'H'
  const shifts = shots.map((shot) => {
    const [start, end, zoom] = shot
    const ramp = `clip(min((in/30-${start})/0.85,(${end}-in/30)/0.67),0,1)`
    return `${(shot[axis] - edge) * (1 - 1 / zoom)}*(1-cos(PI*${ramp}))/2`
  })
  return `'${size}*(${edge}+${shifts.join('+')})'`
}
const corners = [0, 1, 2, 3].flatMap((i) => [corner(3, i % 2), corner(4, i >> 1)])
function highlight(x: number, y: number, w: number, h: number, start: number, end: number) {
  return `drawbox=${x}:${y}:${w}:${h}:0xc6a0ff@0.18:fill:enable='between(t,${start},${end})'`
}

// Compress idle time, leaving the pointer approaches and reading pauses intact.
const cuts = [
  [0.14, 0.8, 0.4],
  // Linger over Record, Stop and the timestamp before each click.
  [recording.at - 0.33, recording.at, -0.22],
  [recording.focus + 0.55, recording.focus + 0.84, -0.18],
  [transcript.focus - 1.68, transcript.focus - 1.41, -0.24],
  [recording.at + 1.8, recording.focus - 0.1, 1.5],
  [notes.at + 2.45, notes.focus - 0.1, 0.72],
]
const filters = [
  'fps=30',
  highlight(1570, 924, 156, 58, recording.at - 0.43, recording.at),
  highlight(448, 442, 734, 42, summary.focus - 0.54, summary.focus + 1.32),
  highlight(450, 778, 1036, 70, transcript.focus - 1.26, transcript.focus + 0.65),
  `perspective=${corners.join(':')}:eval=frame:interpolation=cubic`,
  `setpts='PTS${cuts.map(([a, b, seconds]) => `-clip((T-${a})/${b - a},0,1)*${seconds}/TB`).join('')}'`,
  'fps=30',
]
const outputs = [1840, 1150].flatMap((width) => [
  '-map',
  `[v${width}]`,
  '-an',
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-crf',
  '22',
  '-preset',
  'medium',
  '-g',
  '24',
  '-threads',
  '6',
  '-movflags',
  '+faststart',
  out + 'tour-' + width + '.mp4',
])
ff(
  '-i',
  input,
  '-filter_complex',
  filters.join(',') + ',split[v1840][small];[small]scale=1150:790:flags=lanczos[v1150]',
  ...outputs,
)

function edited(time: number) {
  const saved = cuts.reduce(
    (sum, [a, b, s]) => sum + s * Math.min(1, Math.max(0, (time - a) / (b - a))),
    0,
  )
  return Math.round((time - saved) * 1000) / 1000
}
for (const cue of Object.values(timing.marks)) {
  cue.at = edited(cue.at)
  cue.focus = edited(cue.focus)
}
timing.duration = Number(
  execFileSync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'csv=p=0',
    out + 'tour-1840.mp4',
  ]),
)
writeFileSync('src/chapters.json', JSON.stringify(timing, null, 2) + '\n')
for (const width of [1150, 1840]) {
  ff(
    '-i',
    out + 'tour-' + width + '.mp4',
    '-frames:v',
    '1',
    '-vf',
    'format=rgb24,format=bgra',
    '-lossless',
    '1',
    out + 'today-' + width + '.webp',
  )
}
