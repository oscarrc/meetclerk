import { showClick } from './film'
import { marks } from '../chapters.json'

const tour = document.querySelector<HTMLElement>('#tour')!
const screen = tour.querySelector<HTMLElement>('.screen')!
const mediaWidth = () => (screen.clientWidth * devicePixelRatio > 1150 ? 1840 : 1150)
const motion = matchMedia(
  '(prefers-reduced-motion: no-preference) and (pointer: fine), (prefers-reduced-motion: no-preference) and (min-width: 761px)',
)
const source = () => '/media/tour-' + mediaWidth() + '.mp4'
function select(controls: HTMLButtonElement[], index: number) {
  controls.forEach((button, i) => button.setAttribute('aria-current', String(i === index)))
}

async function enableMotion() {
  if (!motion.matches) return
  motion.removeEventListener('change', enableMotion)
  try {
    const { scrollTour } = await import('./scroll-tour')
    scrollTour(tour, screen, source, select)
  } catch {
    // Leave the illustrated chapters accessible if the animation chunk fails.
    tour.classList.remove('motion')
  }
}
motion.addEventListener('change', enableMotion)
enableMotion()

const dialog = document.querySelector('dialog')!
const player = dialog.querySelector('video')!
const slide = dialog.querySelector('img')!
const status = dialog.querySelector('[role=status]')!
const cues = Object.entries(marks)
const playerButtons = [...dialog.querySelectorAll<HTMLButtonElement>('[data-chapter]')]
const descriptions = [...dialog.querySelectorAll<HTMLElement>('#description > div')]
const ring = dialog.querySelector<HTMLElement>('.click-ring')!
const progress = dialog.querySelector<HTMLElement>('.playback-progress')!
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
  ring.hidden = true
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
function updatePlayer() {
  if (!dialog.open || !slide.hidden || player.seeking || player.readyState < 2) return
  showClick(ring, player.currentTime)
  progress.style.transform = 'scaleX(' + player.currentTime / player.duration + ')'
  const i = cues.findLastIndex(([, cue]) => player.currentTime >= cue.at)
  if (i >= 0 && i !== current) chapter(i)
}
player.addEventListener('timeupdate', updatePlayer)
player.addEventListener('seeked', updatePlayer)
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
  ring.hidden = true
  progress.style.transform = 'scaleX(0)'
  player.poster = '/media/today-' + mediaWidth() + '.webp'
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
