import { duration, marks } from '../chapters.json'

const tour = document.querySelector<HTMLElement>('#tour')!
const screen = tour.querySelector<HTMLElement>('.screen')!
const poster = screen.querySelector('img')!
const video = screen.querySelector('video')!
const captions = [...tour.querySelectorAll('article')]
const buttons = [...tour.querySelectorAll<HTMLButtonElement>('[data-chapter]')]
const motion = matchMedia(
  '(min-width:761px) and (min-height:620px) and (prefers-reduced-motion:no-preference)',
)
const source = () => '/media/tour-' + (poster.currentSrc.includes('1840') ? 1840 : 1150) + '.mp4'
const clamp = (n: number) => Math.min(1, Math.max(0, n))
const steps = captions.map(({ dataset }) => ({
  at: marks[dataset.start as keyof typeof marks].at,
  focus: marks[dataset.focus as keyof typeof marks].focus,
  still: '/media/' + dataset.focus + '-1840.webp',
}))
function select(controls: HTMLButtonElement[], index: number) {
  controls.forEach((button, i) => button.setAttribute('aria-current', String(i === index)))
}

// Each stage gets equal scroll distance regardless of its length in the film.
function end(i: number) {
  return steps[i + 1]?.at ?? duration
}
let start = 0,
  distance = 0,
  scale = 1,
  frame = 0
let target = 0,
  active = -1,
  failed = false,
  watchdog = 0
const still = new Image()
still.alt = ''
still.hidden = true
screen.append(still)

function display(index: number) {
  if (index === active) return
  active = index
  select(buttons, index)
  captions.forEach((caption, i) => caption.classList.toggle('active', i === index))
  if (failed) still.src = steps[index].still
}

// Coalesce wheel, scrollbar and chapter jumps into a single outstanding seek.
// Commit the caption and current button together with the decoded frame.
function seek() {
  if (failed || !motion.matches || video.seeking || !Number.isFinite(video.duration)) return
  const decoded = video.currentTime
  const needsSeek = Math.abs(decoded - target) > 0.016
  if (video.readyState >= 2 && scrollY >= start - 1) {
    display(steps.findLastIndex((step) => (needsSeek ? decoded : target) >= step.at))
    screen.classList.add('ready')
  }
  if (needsSeek) video.currentTime = target
}
function draw() {
  frame = 0
  if (!motion.matches) return
  if (scrollY > start + distance + innerHeight) return
  const tilt = clamp(1 - scrollY / start)
  const zoom = 1 + (scale - 1) * tilt
  screen.style.transform = `rotateX(${tilt * 14}deg) rotateY(${tilt * -6}deg) rotateZ(${tilt * 1.6}deg) scale(${zoom})`
  if (scrollY < start - 1) {
    screen.classList.remove('ready')
    still.hidden = true
    display(0)
  }
  if (tilt >= 0.85) return
  const position = clamp((scrollY - start) / distance) * steps.length
  const index = Math.min(steps.length - 1, Math.floor(position))
  const at = steps[index].at
  target = Math.min(duration - 0.05, at + (position - index) * (end(index) - at))
  if (failed) {
    display(index)
    still.hidden = scrollY < start - 1
    return
  }
  if (!video.src) {
    video.preload = 'auto'
    video.src = source()
  }
  seek()
}
function queue() {
  if (!frame && motion.matches) frame = requestAnimationFrame(draw)
}
function setup() {
  tour.classList.toggle('motion', motion.matches)
  if (!motion.matches) {
    screen.style.transform = ''
    screen.classList.remove('ready')
    still.hidden = true
    clearTimeout(watchdog)
    if (video.src) {
      video.removeAttribute('src')
      video.load()
    }
    return
  }
  start = tour.getBoundingClientRect().top + scrollY
  distance = tour.offsetHeight - tour.querySelector<HTMLElement>('.stage')!.offsetHeight
  scale = Math.min(0.955, (innerWidth * 0.79) / screen.offsetWidth)
  draw()
}
function fallback() {
  if (!motion.matches || failed) return
  failed = true
  active = -1
  screen.classList.remove('ready')
  queue()
}
function watchMedia() {
  clearTimeout(watchdog)
  watchdog = window.setTimeout(fallback, 4000)
}
video.addEventListener('error', fallback)
video.addEventListener('loadstart', watchMedia)
video.addEventListener('seeking', watchMedia)
for (const event of ['loadeddata', 'seeked']) {
  video.addEventListener(event, () => {
    clearTimeout(watchdog)
    queue()
  })
}
motion.addEventListener('change', setup)
window.addEventListener('resize', setup)
window.addEventListener('scroll', queue, { passive: true })
buttons.forEach((button, i) =>
  button.addEventListener('click', () => {
    const { at, focus } = steps[i]
    const fraction = (i + (focus - at) / (end(i) - at)) / steps.length
    scrollTo({ top: start + distance * fraction, behavior: 'instant' })
  }),
)
display(0)
setup()
document.fonts.ready.then(setup)

const dialog = document.querySelector('dialog')!
const player = dialog.querySelector('video')!
const slide = dialog.querySelector('img')!
const status = dialog.querySelector('[role=status]')!
const cues = Object.entries(marks)
const playerButtons = [...dialog.querySelectorAll<HTMLButtonElement>('[data-chapter]')]
const descriptions = [...dialog.querySelectorAll('p')]
let current = 0,
  pending = 0,
  timeout = 0
function chapter(i: number) {
  current = i
  select(playerButtons, i)
  descriptions.forEach((p, index) => (p.hidden = index !== i))
  if (!slide.hidden) slide.src = '/media/' + cues[i][0] + '-1840.webp'
}
function slides() {
  clearTimeout(timeout)
  if (!dialog.open) return
  player.pause()
  player.removeAttribute('src')
  player.load()
  player.hidden = true
  slide.hidden = false
  status.textContent = 'Video unavailable. Choose a chapter to view a still.'
  chapter(current)
}
function play() {
  player.play().catch(() => {
    if (dialog.open && !player.error && player.paused && slide.hidden)
      status.textContent = 'Press play to start the walkthrough.'
  })
}
playerButtons.forEach((button, i) =>
  button.addEventListener('click', () => {
    chapter(i)
    if (!slide.hidden) return
    pending = cues[i][1].at
    if (player.readyState >= 1) player.currentTime = pending
    if (player.paused) play()
  }),
)
player.addEventListener('loadedmetadata', () => {
  if (pending) player.currentTime = pending
})
player.addEventListener('timeupdate', () => {
  if (!dialog.open || !slide.hidden || player.seeking || player.readyState < 2) return
  const i = cues.findLastIndex(([, cue]) => player.currentTime >= cue.at)
  if (i >= 0 && i !== current) chapter(i)
})
player.addEventListener('waiting', () => {
  if (dialog.open && slide.hidden) status.textContent = 'Loading walkthrough…'
})
player.addEventListener('canplay', () => {
  clearTimeout(timeout)
  if (slide.hidden) status.textContent = ''
})
player.addEventListener('error', slides)
document.querySelector('[data-watch]')!.addEventListener('click', (event) => {
  event.preventDefault()
  pending = 0
  player.poster = poster.currentSrc || poster.src
  player.hidden = false
  slide.hidden = true
  chapter(0)
  dialog.showModal()
  if (!player.canPlayType('video/mp4')) return slides()
  status.textContent = 'Loading walkthrough…'
  timeout = window.setTimeout(slides, 12000)
  player.src = source()
  play()
})
dialog.addEventListener('close', () => {
  clearTimeout(timeout)
  player.pause()
  player.removeAttribute('src')
  player.load()
})
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close()
})
