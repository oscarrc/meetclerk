import timing from '../chapters.json' with { type: 'json' }

const { calendar, recording, timeline, summary, notes, transcript, search } = timing.marks

// [scroll fraction, film seconds]. Give the camera moves more room than
// the waits and typing between them. Keep the whole recording continuous.
export const pacing = [
  [0, calendar.focus - 0.5],
  [0.018, recording.at - 1.55],
  [0.078, recording.at - 0.72],
  [0.105, recording.at],
  [0.14, recording.at + 1.6],
  [0.17, recording.at + 2.9],
  [0.205, recording.focus - 1.36],
  [0.235, recording.focus],
  [0.27, recording.focus + 1.12],
  [0.295, recording.focus + 2.04],
  [0.32, timeline.at],
  [0.35, timeline.focus],
  [0.395, summary.at],
  [0.45, summary.at + 1.1],
  [0.477, summary.focus],
  [0.51, notes.at - 0.9],
  [0.56, notes.at],
  [0.59, notes.at + 1.9],
  [0.64, notes.at + 2.8],
  [0.668, notes.focus - 0.4],
  [0.69, notes.focus + 0.42],
  [0.72, transcript.at],
  [0.755, transcript.at + 1.6],
  [0.79, transcript.at + 3.16],
  [0.82, transcript.at + 4.65],
  [0.85, transcript.focus - 1.36],
  [0.88, transcript.focus],
  [0.895, search.at - 1],
  [0.935, search.at],
  [0.965, search.at + 1.04],
  [0.99, search.focus],
  [1, timing.duration - 0.05],
]

export function filmTime(progress: number) {
  const next = pacing.findIndex(([at]) => at > progress)
  if (next < 0) return pacing.at(-1)![1]
  if (!next) return pacing[0][1]
  const [a, start] = pacing[next - 1]
  const [b, end] = pacing[next]
  return start + ((progress - a) / (b - a)) * (end - start)
}

// Pointer positions in the edited film, after scripts/direct.ts applies its crops.
const clicks = [
  [calendar.focus - 1.3, 7, 33.2],
  [recording.at, 87.2, 67.6],
  [recording.focus + 1.04, 45.4, 93.6],
  [timeline.at, 6.6, 27.5],
  [summary.at, 41.1, 42.2],
  [notes.at, 42.1, 19.4],
  [notes.at + 1.62, 91.7, 19.4],
  [notes.focus + 0.7, 92.4, 19.3],
  [transcript.at, 35.2, 19.2],
  [transcript.at + 1.6, 18.7, 31],
  [transcript.focus - 1.38, 35.7, 69.5],
  [search.at, 7.6, 14.2],
]

export function showClick(ring: HTMLElement, time: number) {
  const click = clicks.find(([at]) => Math.abs(at - time) < 0.28)
  ring.hidden = !click
  if (!click) return
  const [at, x, y] = click
  const offset = (time - at) / 0.28
  ring.style.left = x + '%'
  ring.style.top = y + '%'
  ring.style.transform = 'translate(-50%, -50%) scale(' + (1 + 0.42 * offset) + ')'
  ring.style.opacity = String(1 - offset * offset)
}
