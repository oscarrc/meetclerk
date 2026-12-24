import { pacing, filmTime, showClick } from './film'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { ScrollSmoother } from 'gsap/ScrollSmoother'
import { marks } from '../chapters.json'

gsap.registerPlugin(ScrollTrigger, ScrollSmoother)

export function scrollTour(
  tour: HTMLElement,
  screen: HTMLElement,
  source: () => string,
  select: (buttons: HTMLButtonElement[], index: number) => void,
) {
  const video = screen.querySelector('video')!
  const buttons = [...tour.querySelectorAll<HTMLButtonElement>('[data-chapter]')]
  const clips = [...tour.querySelectorAll('article')].map((caption) => ({
    caption,
    start: Number(caption.dataset.start),
    focus: marks[caption.dataset.focus as keyof typeof marks].focus,
    still: '/media/' + caption.dataset.focus + '-1840.webp',
  }))

  gsap.matchMedia().add(
    {
      smooth: '(pointer: fine) and (prefers-reduced-motion: no-preference)',
      animate: '(min-width: 761px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)',
      wide: '(min-width: 761px)',
    },
    ({ conditions }) => {
      if (!conditions?.smooth && !conditions?.animate) return
      tour.classList.toggle('motion', conditions.animate)
      const cleanup = conditions.smooth ? smoothPage(conditions.wide) : undefined
      if (!conditions.animate) return cleanup
      const events = new AbortController()
      const { signal } = events
      const still = new Image()
      still.alt = ''
      still.hidden = true
      const ring = screen.querySelector<HTMLElement>('.click-ring')!
      screen.append(still)

      let active = -1
      let failed = false
      let watchdog = 0
      const cursor = { position: 0 }
      const intro = { progress: 0 }

      function display(index: number) {
        if (active === index) return
        active = index
        select(buttons, index)
        clips.forEach(({ caption }, i) => caption.classList.toggle('active', i === index))
        if (failed) still.src = clips[index].still
      }

      // One seek in flight. Once decoded, show the matching caption and catch
      // up to the latest scroll position, even when the visitor reverses.
      function draw() {
        const target = filmTime(cursor.position)
        const index = clips.findLastIndex((clip) => target >= clip.start)
        const show = intro.progress >= 0.85
        screen.style.setProperty('--progress', cursor.position * 100 + '%')
        if (!show) {
          screen.classList.remove('ready')
          still.hidden = true
          display(0)
        }
        if (failed) {
          display(index)
          still.hidden = !show
          return
        }
        if (intro.progress < 0.15) return
        if (!video.src) {
          video.preload = 'auto'
          video.src = source()
        }
        if (video.seeking || video.readyState < 2) return
        const decoded = clips.findLastIndex((clip) => video.currentTime >= clip.start - 0.016)
        if (show && decoded >= 0) {
          display(decoded)
          screen.classList.add('ready')
        }
        showClick(ring, video.currentTime)
        if (Math.abs(video.currentTime - target) > 0.016) video.currentTime = target
      }

      function fallback() {
        failed = true
        active = -1
        screen.classList.remove('ready')
        draw()
      }
      function watchMedia() {
        clearTimeout(watchdog)
        watchdog = window.setTimeout(fallback, 4000)
      }
      function decoded() {
        clearTimeout(watchdog)
        draw()
      }
      video.addEventListener('error', fallback, { signal })
      video.addEventListener('loadstart', watchMedia, { signal })
      video.addEventListener('seeking', watchMedia, { signal })
      video.addEventListener('loadeddata', decoded, { signal })
      video.addEventListener('seeked', decoded, { signal })

      function tiltScreen() {
        const tilt = 1 - intro.progress
        tour.style.setProperty('--opening', String(tilt * tilt * (3 - 2 * tilt)))
        const scale = Math.min(0.955, (innerWidth * 0.79) / screen.offsetWidth)
        screen.style.transform = `rotateX(${tilt * 7}deg) rotateY(${tilt * -3}deg) rotateZ(${tilt}deg) scale(${1 + (scale - 1) * tilt})`
        draw()
      }
      display(0)
      tiltScreen()
      gsap.to(intro, {
        progress: 1,
        ease: 'none',
        scrollTrigger: { trigger: tour, start: 0, end: 'top top', scrub: true, onRefresh: tiltScreen },
        onUpdate: tiltScreen,
      })
      const tween = gsap.to(cursor, {
        position: 1,
        ease: 'none',
        scrollTrigger: {
          trigger: tour,
          start: 'top top',
          end: 'bottom bottom',
          pin: tour.querySelector<HTMLElement>('.stage')!,
          pinSpacing: false,
          scrub: 0.2,
        },
        onUpdate: draw,
      })
      buttons.forEach((button, i) =>
        button.addEventListener(
          'click',
          () => {
            const { start, end } = tween.scrollTrigger!
            const [fraction] = pacing.find(([, time]) => time === clips[i].focus)!
            const top = start + (end - start) * fraction
            jumpTo(top)
            tween.progress(fraction)
          },
          { signal },
        ),
      )
      document.fonts.ready.then(() => {
        if (!signal.aborted) ScrollTrigger.refresh()
      })
      return () => {
        cleanup?.()
        events.abort()
        clearTimeout(watchdog)
        still.remove()
        ring.hidden = true
        tour.style.removeProperty('--opening')
        tour.classList.remove('motion')
        screen.style.removeProperty('--progress')
        screen.style.transform = ''
        screen.classList.remove('ready')
        if (video.src) {
          video.removeAttribute('src')
          video.load()
        }
      }
    },
  )
}

// Commit the native scroll and the displayed position in the same frame.
// The next wheel event must start at the destination, even after Skip tour.
function jumpTo(top: number) {
  scrollTo({ top, behavior: 'instant' })
  ScrollTrigger.update()
  ScrollSmoother.get()?.scrollTrigger.getTween()?.progress(1)
}

function smoothPage(wide: boolean) {
  const recorder = document.querySelector('.recorder')!
  const wrapper = document.getElementById('smooth-wrapper')!
  const smoother = ScrollSmoother.create({
    onFocusIn: (_, event) => !(event.target as Element).matches('[tabindex="-1"]'),
    smooth: 0.38,
    onUpdate: () => recorder.dispatchEvent(new Event('smoothscroll')),
  })
  // Browser find and scrollIntoView can move the fixed wrapper independently.
  function syncWrapper() {
    if (!wrapper.scrollTop) return
    const top = smoother.scrollTop() + wrapper.scrollTop
    wrapper.scrollTop = 0
    smoother.scrollTop(top)
  }
  wrapper.addEventListener('scroll', syncWrapper)
  document.body.classList.add('smooth')
  if (wide) {
    const topics = document.querySelector<HTMLElement>('.topics')!
    ScrollTrigger.create({
      trigger: topics,
      start: 'top 10%',
      endTrigger: topics.nextElementSibling!,
      end: () => 'bottom ' + (innerHeight * 0.1 + topics.offsetHeight),
      pin: topics,
      pinSpacing: false,
    })
  }
  function navigate(hash: string, smooth: boolean) {
    const target = document.getElementById(hash.slice(1) || 'top')
    if (!target) return
    const details = target.closest('details')
    if (details && !details.open) {
      details.open = true
      ScrollTrigger.refresh()
    }
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop)
    const top = target === document.body ? 0 : smoother.offset(target, 'top ' + margin)
    if (smooth) smoother.scrollTo(top, true)
    else jumpTo(top)
  }
  function link(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    )
      return
    const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#"]')
    if (!anchor || anchor.hasAttribute('data-watch')) return
    event.preventDefault()
    if (location.hash !== anchor.hash) history.pushState(null, '', anchor.hash)
    const target = document.getElementById(anchor.hash.slice(1))
    target?.focus({ preventScroll: true })
    // Let keyboard focus settle before WebKit computes its next scroll position.
    requestAnimationFrame(() => {
      wrapper.scrollTop = 0
      navigate(anchor.hash, !anchor.classList.contains('skip-tour'))
    })
  }
  const restore = () => navigate(location.hash, false)
  document.addEventListener('click', link)
  window.addEventListener('hashchange', restore)
  if (location.hash) requestAnimationFrame(restore)
  return () => {
    wrapper.removeEventListener('scroll', syncWrapper)
    document.removeEventListener('click', link)
    window.removeEventListener('hashchange', restore)
    document.body.classList.remove('smooth')
    smoother.kill()
  }
}
