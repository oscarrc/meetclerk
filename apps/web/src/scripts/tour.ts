import { duration, marks } from '../chapters.json'
const cues = Object.entries(marks).map(([name, times]) => ({ name, ...times }))
const buttons = [...document.querySelectorAll<HTMLButtonElement>('.stage [data-chapter]')]
const playerButtons = [...document.querySelectorAll<HTMLButtonElement>('dialog [data-chapter]')]
function chapterAt(time: number) {
  return cues.reduce((index, cue, i) => (time >= cue.at ? i : index), 0)
}
function highlight(controls: HTMLButtonElement[], index: number) {
  controls.forEach((button, i) => button.setAttribute('aria-current', String(i === index)))
}
const tour = document.querySelector<HTMLElement>('#tour')!
const screen = tour.querySelector<HTMLElement>('.screen')!
const poster = screen.querySelector('img')!
const video = screen.querySelector('video')!
const captions = [...tour.querySelectorAll('article')]
const dialog = document.querySelector('dialog')!
const player = dialog.querySelector('video')!
const motion = matchMedia(
  '(min-width:761px) and (min-height:620px) and (prefers-reduced-motion:no-preference)',
)
const source = () => '/media/tour-' + (poster.currentSrc.includes('1840') ? 1840 : 1150) + '.mp4'
const clamp = (n: number) => Math.min(1, Math.max(0, n))
let frame = 0,
  target = 0,
  active = -1,
  failed = false
let start = 0,
  height = 0,
  scale = 1

function seek() {
  if (!motion.matches || !Number.isFinite(video.duration) || video.seeking || failed) return
  const time = Math.min(target, video.duration - 0.05)
  if (Math.abs(video.currentTime - time) > 0.032) video.currentTime = time
  else if (video.readyState >= 2) screen.classList.toggle('ready', scrollY >= start)
}
// The right edge anchors the meeting pane, so the sidebar slides out as one unit.
const shots = [
  { start: marks.recording.at + 0.35, end: marks.recording.focus + 0.9, zoom: 1.28, x: 100, y: 100 },
  { start: marks.summary.at + 0.35, end: marks.transcript.at, zoom: 1.28, x: 100, y: 0 },
  { start: marks.search.at + 0.35, end: Infinity, zoom: 1.48, x: 50, y: 50 },
]

function focusWindow(time: number) {
  const shot = shots.find((shot) => time >= shot.start && time < shot.end)
  if (!shot) {
    video.style.transform = ''
    return
  }
  const { start, end, zoom, x, y } = shot
  const ramp = clamp(Math.min((time - start) / 1.1, (end - time) / 0.8))
  const strength = ramp * ramp * (3 - 2 * ramp)
  video.style.transformOrigin = x + '% ' + y + '%'
  video.style.transform = 'scale(' + (1 + (zoom - 1) * strength) + ')'
}
function draw() {
  frame = 0
  if (!motion.matches) return
  const tilt = clamp(1 - scrollY / start)
  const progress = clamp((scrollY - start) / (height - innerHeight))
  const zoom = 1 + (scale - 1) * tilt
  screen.style.transform = `rotateX(${tilt * 14}deg) rotateY(${tilt * -6}deg) rotateZ(${tilt * 1.6}deg) scale(${zoom})`
  target = progress * duration
  const chapter = chapterAt(target)
  focusWindow(target)
  if (chapter !== active) {
    active = chapter
    highlight(buttons, active)
    captions.forEach((c, i) => c.classList.toggle('active', i === active))
    if (failed) {
      const name = captions[active].dataset.name
      poster.alt = captions[active].querySelector('img')!.alt
      poster.srcset = ''
      poster.src = '/media/' + name + '-1840.webp'
    }
  }
  if (failed) return
  if (tilt < 0.85 && !video.src) {
    video.preload = 'auto'
    video.src = source()
    video.load()
  }
  seek()
}
function queue() {
  if (!frame) frame = requestAnimationFrame(draw)
}
function setup() {
  tour.classList.toggle('motion', motion.matches)
  if (!motion.matches) {
    screen.style.transform = ''
    video.style.transform = ''
    screen.classList.remove('ready')
    if (video.src) {
      video.removeAttribute('src')
      video.load()
    }
    return
  }
  start = tour.getBoundingClientRect().top + scrollY
  height = tour.offsetHeight
  scale = Math.min(0.955, (innerWidth * 0.79) / screen.offsetWidth)
  draw()
}
video.addEventListener('loadeddata', queue)
video.addEventListener('seeked', seek)
function fallback() {
  if (!motion.matches || failed) return
  failed = true
  active = -1
  screen.classList.remove('ready')
  queue()
}
video.addEventListener('error', fallback)
// A stalled decoder can leave a perfectly valid source stuck on the poster.
let watchdog: number
function watchMedia() {
  clearTimeout(watchdog)
  watchdog = window.setTimeout(fallback, 3000)
}
video.addEventListener('loadstart', watchMedia)
video.addEventListener('seeking', watchMedia)
video.addEventListener('loadeddata', () => clearTimeout(watchdog))
video.addEventListener('seeked', () => clearTimeout(watchdog))
video.addEventListener('emptied', () => clearTimeout(watchdog))
motion.addEventListener('change', setup)
window.addEventListener('resize', setup)
window.addEventListener('scroll', queue, { passive: true })
buttons.forEach((button, i) =>
  button.addEventListener('click', () => {
    scrollTo({ top: start + ((height - innerHeight) * cues[i].focus) / duration, behavior: 'instant' })
  }),
)
playerButtons.forEach((button, i) =>
  button.addEventListener('click', () => {
    player.currentTime = cues[i].at
    highlight(playerButtons, i)
    if (player.paused) player.play().catch(() => {})
  }),
)
player.addEventListener('timeupdate', () => highlight(playerButtons, chapterAt(player.currentTime)))
setup()
document.fonts.ready.then(setup)
for (const link of document.querySelectorAll('[data-watch]')) {
  link.addEventListener('click', (event) => {
    if (!player.canPlayType('video/mp4')) return
    event.preventDefault()
    dialog.showModal()
    player.src = source()
    player.play().catch(() => {})
  })
}
dialog.addEventListener('close', () => {
  player.pause()
  player.removeAttribute('src')
  player.load()
})
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close()
})

player.addEventListener('error', () => {
  if (!dialog.open) return
  dialog.close()
  fallback()
  tour.scrollIntoView()
})
