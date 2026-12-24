import timing from '../src/chapters.json' with { type: 'json' }
import { steps, chapters } from '../src/content.ts'
import { chromium, firefox, webkit, type Page } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'

const { marks } = timing
const url = process.env.QA_URL || 'http://127.0.0.1:4321'
const proof = '../../.proof/site'
mkdirSync(proof, { recursive: true })
async function go(page: Page, fraction: number) {
  await page.evaluate((percent) => {
    const el = document.querySelector('#tour')!
    const origin = document.querySelector('#smooth-content')!.getBoundingClientRect().top
    scrollTo(0, el.getBoundingClientRect().top - origin + (el.clientHeight - innerHeight) * percent)
  }, fraction)
}
async function synced(page: Page, index: number, time: number) {
  await page.waitForFunction(
    ({ name, time }) => {
      const v = document.querySelector<HTMLVideoElement>('.screen video')!
      return (
        v.readyState >= 2 &&
        !v.seeking &&
        Math.abs(v.currentTime - time) < 0.1 &&
        v.parentElement?.classList.contains('ready') &&
        document.querySelector('.stage [aria-current=true]')?.getAttribute('data-chapter') === name &&
        document.querySelector('.captions .active')?.getAttribute('data-name') === name
      )
    },
    { name: steps[index].name, time },
    { timeout: 6000 },
  )
  assert.equal(await page.locator('.captions article:visible').count(), 1)
}
function watchVitals() {
  const values = { lcp: 0, cls: 0, longestInteraction: 0 }
  Object.assign(window, { values })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) values.lcp = Math.round(entry.startTime)
  }).observe({ type: 'largest-contentful-paint', buffered: true })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if ('hadRecentInput' in entry && !entry.hadRecentInput && 'value' in entry)
        values.cls += Number(entry.value)
    }
  }).observe({ type: 'layout-shift', buffered: true })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if ('interactionId' in entry && entry.interactionId)
        values.longestInteraction = Math.max(values.longestInteraction, entry.duration)
    }
  }).observe({ type: 'event', durationThreshold: 16 } as PerformanceObserverInit)
}

for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch()
  try {
    for (const [width, height, reduce] of [
      [1440, 900, false],
      [1280, 720, false],
      [820, 1180, false],
      [761, 620, false],
      [390, 844, false],
      [320, 640, false],
      [1280, 900, true],
    ] as const) {
      const ctx = await browser.newContext({
        viewport: { width, height },
        hasTouch: width < 761,
        userAgent: width <= 760 ? 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148' : undefined,
        reducedMotion: reduce ? 'reduce' : 'no-preference',
      })
      const page = await ctx.newPage()
      page.setDefaultTimeout(7500)
      const name = engine.name() + '-' + width + 'x' + height
      const audit = engine === chromium && [1440, 390].includes(width)
      if (audit) await page.addInitScript(watchVitals)
      const errors: string[] = []
      page.on('pageerror', (err) => errors.push(err.message))
      const video: string[] = []
      page.on('request', (req) => {
        if (req.url().endsWith('.mp4')) video.push(req.url())
      })
      await page.goto(url)
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: proof + '/' + name + '.png' })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, name)
      assert.equal(video.length, 0, 'videos requested before tour')
      const decision = page.locator('.decision')
      assert.match(await decision.innerText(), /00:21\s+We agreed to keep the keyboard shortcut/)
      assert(await decision.isVisible())
      assert(await decision.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight), name)
      if (width <= 760) {
        const primary = page.locator('#primary-download')
        assert.equal(await primary.getAttribute('href'), '#download')
        assert.equal(await primary.innerText(), 'Desktop downloads')
        assert(
          await page
            .locator('h1')
            .evaluate((el) => el.clientHeight < 2.5 * parseFloat(getComputedStyle(el).fontSize)),
        )
      }
      assert.equal(await page.locator('footer a[href="#faq"],footer a[href="#mcp"]').count(), 0)
      if (audit) {
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze()
        assert.deepEqual(
          results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
          [],
        )
        console.log('axe passed', width, 'rules', results.passes.length)
      }
      if (width > 760 && !reduce) {
        assert(await page.locator('#tour').evaluate((el) => el.clientHeight >= innerHeight * 8))
        await go(page, 0)
        await synced(page, 0, steps[0].start)
        await decision.waitFor({ state: 'hidden' })
        await page.evaluate(() => scrollTo(0, 0))
        await decision.waitFor({ state: 'visible' })
        await go(page, 0.105)
        await synced(page, 0, marks.recording.at)
        await page.locator('.screen .click-ring').waitFor({ state: 'visible' })
        assert.equal(
          await page.locator('#tour').evaluate((el) => getComputedStyle(el, '::after').opacity),
          '0',
        )
        // Visit the full-window transitions as well as the zoomed-in reading frames.
        for (const [pos, index, time] of [
          [0.235, 0, marks.recording.focus],
          [0.35, 1, marks.timeline.focus],
          [0.477, 1, marks.summary.focus],
          [0.72, 2, marks.transcript.at],
          [0.79, 2, marks.transcript.at + 3.16],
          [0.88, 2, marks.transcript.focus],
          [0.99, 3, marks.search.focus],
          [0.88, 2, marks.transcript.focus],
          [0.477, 1, marks.summary.focus],
          [0.235, 0, marks.recording.focus],
        ]) {
          await go(page, pos)
          await synced(page, index, time)
        }
        for (const pos of [0.9, 0.38, 0.72, 0.01, 0.95, 0.88]) await go(page, pos)
        await synced(page, 2, marks.transcript.focus)
        await page.waitForFunction(() => {
          const screen = document.querySelector<HTMLElement>('.screen')!
          const progress = parseFloat(screen.style.getPropertyValue('--progress'))
          return Math.abs(progress - 88) < 0.1 && getComputedStyle(screen, '::before').bottom === '0px'
        })
        for (const i of [3, 0, 2, 1]) {
          await page.locator('.stage [data-chapter="' + steps[i].name + '"]').press('Enter')
          await synced(page, i, marks[steps[i].focus].focus)
          assert(
            await page
              .locator('article.active')
              .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 1),
            name,
          )
          if (width === 1440 || width === 761) {
            await page.waitForTimeout(180)
            await page.screenshot({ path: proof + '/' + name + '-' + steps[i].name + '.png' })
          }
        }
        assert.equal(new Set(video).size, 1)
      } else {
        assert.equal(await page.locator('.captions img:visible').count(), steps.length)
        assert.equal(video.length, 0)
      }
      await page.locator('.skip-tour').click()
      await page.waitForURL('**/#local')
      await page.waitForFunction(
        () => Math.abs(document.querySelector('#local')!.getBoundingClientRect().top) < 2,
      )
      assert(await page.locator('#local').evaluate((el) => el === document.activeElement))
      const bar = page.locator('.recorder')
      if (reduce) {
        await bar.scrollIntoViewIfNeeded()
        assert.equal(await bar.locator('video').getAttribute('src'), null)
      } else {
        for (const fraction of [0, 0.5, 1, 0.25]) {
          await bar.evaluate((el, fraction) => {
            const rect = el.getBoundingClientRect()
            const origin = document.querySelector('#smooth-content')!.getBoundingClientRect().top
            scrollTo(0, rect.top - origin + rect.height / 2 - innerHeight * (0.85 - 0.7 * fraction))
          }, fraction)
          await page.waitForFunction((fraction) => {
            const clip = document.querySelector<HTMLVideoElement>('.recorder video')!
            return (
              !clip.hidden &&
              clip.paused &&
              !clip.seeking &&
              Math.abs(clip.currentTime - fraction * clip.duration) < 0.06
            )
          }, fraction)
        }
      }
      if (audit) {
        for (const part of ['local', 'mcp', 'faq', 'download']) {
          const section = page.locator('#' + part)
          await section.evaluate((el) => {
            const origin = document.querySelector('#smooth-content')!.getBoundingClientRect().top
            scrollTo(0, el.getBoundingClientRect().top - origin)
          })
          await page.waitForFunction((id) => {
            const rect = document.getElementById(id)!.getBoundingClientRect()
            return (
              rect.top >= -1 &&
              rect.top < innerHeight / 3 &&
              Math.abs(
                document.querySelector('#smooth-content')!.getBoundingClientRect().top + scrollY,
              ) < 1
            )
          }, part)
          await page.screenshot({ path: proof + '/' + name + '-' + part + '.png' })
        }
      }
      const picker = page.locator('.topic-picker button')
      const chooseTopic = async (id: string) => {
        if (width <= 760) {
          await picker.tap()
          await page.locator('#topic-' + id).tap()
        } else await page.locator('.topics a[href="#' + id + '"]').press('Enter')
      }
      const currentTopic = async (id: string) => {
        assert.deepEqual(
          await page.locator('.answers section:visible').evaluateAll((els) => els.map((el) => el.id)),
          [id],
        )
        assert.equal(await page.locator('.topics a[aria-current]').getAttribute('href'), '#' + id)
        assert.equal(await page.locator('.topics a:visible').count(), width <= 760 ? 0 : 4)
        assert.equal(await picker.isVisible(), width <= 760)
        assert.equal(await picker.getAttribute('aria-expanded'), 'false')
        assert.equal(
          await page.locator('#topic-options [aria-selected=true]').getAttribute('data-topic'),
          id,
        )
      }
      await currentTopic('recording')
      if (width <= 760) {
        await picker.press('Enter')
        await picker.press('ArrowDown')
        assert.equal(await picker.getAttribute('aria-activedescendant'), 'topic-models')
        await picker.press('Escape')
        await currentTopic('recording')
      } else {
        await page.evaluate(() => {
          const origin = document.querySelector('#smooth-content')!.getBoundingClientRect().top
          scrollTo(0, document.querySelector('#faq')!.getBoundingClientRect().top - origin)
        })
        await page.waitForFunction(
          () => Math.abs(document.querySelector('#faq')!.getBoundingClientRect().top) < 1,
        )
        await page.locator('.topics a[href="#models"]').hover()
        await page.waitForFunction(
          () =>
            getComputedStyle(document.querySelector('.topics a[href="#models"] svg')!).opacity === '1',
        )
      }
      await page.locator('a[href="#pricing"]').press('Enter')
      await page.locator('#pricing').waitFor({ state: 'visible' })
      await currentTopic('access')
      await page.waitForFunction(() => {
        const rect = document.querySelector('#pricing')!.getBoundingClientRect()
        return rect.top >= 0 && rect.top < innerHeight / 3
      })
      await chooseTopic('models')
      await page.waitForURL('**/#models')
      await currentTopic('models')
      assert.equal(await page.locator('#faq details[open]').count(), 0)
      await page.locator('#models summary').first().press('Enter')
      await page.locator('#models summary').nth(1).press('Space')
      assert.equal(await page.locator('#faq details[open]').count(), 1)
      await page.locator('#models details p').nth(1).waitFor({ state: 'visible' })
      await chooseTopic('privacy')
      await currentTopic('privacy')
      assert.equal(await page.locator('#faq details[open]').count(), 0)
      // Let the disclosure reach its full height before testing page navigation.
      for (const selector of ['#mcp > div details', '#mcp figure details', '.requirements']) {
        await page.locator(selector + ' summary').press('Enter')
        await page.waitForFunction((selector) => {
          const content = document.querySelector<HTMLElement>(selector + '[open] > div')
          return content && content.offsetHeight > 0 && content.offsetHeight === content.scrollHeight
        }, selector)
      }
      await page.waitForFunction(
        () =>
          !document.body.classList.contains('smooth') ||
          Math.abs(
            document.body.offsetHeight - document.getElementById('smooth-content')!.offsetHeight,
          ) < 2,
      )
      await page.locator('footer .brand').press('Enter')
      await page.waitForFunction(
        () =>
          scrollY === 0 && Math.abs(document.querySelector('header')!.getBoundingClientRect().top) < 1,
      )
      if (width > 760) await page.locator('[data-watch]').hover()
      await page.locator('[data-watch]').click()
      await page.locator('dialog[open]').waitFor()
      await page.waitForFunction(
        () => document.querySelector<HTMLVideoElement>('dialog video')!.currentTime > 0.05,
      )
      assert.equal(await page.locator('dialog [data-chapter]').count(), chapters.length)
      assert.equal(await page.locator('#description h2:visible').innerText(), chapters[0].title)
      for (const i of [6, 2, 4, 1, 5, 0]) {
        const chapter = chapters[i].name
        await page.locator('dialog [data-chapter="' + chapter + '"]').click()
        await page.waitForFunction(
          ({ time, chapter }) => {
            const v = document.querySelector<HTMLVideoElement>('dialog video')!
            return (
              !v.seeking &&
              Math.abs(v.currentTime - time) < 1 &&
              document.querySelector('dialog [aria-current=true]')?.getAttribute('data-chapter') ===
                chapter
            )
          },
          { time: marks[chapter].at, chapter },
        )
        assert.equal(await page.locator('#description h2:visible').innerText(), chapters[i].title)
        assert.equal(await page.locator('#description p:visible').innerText(), chapters[i].copy)
        await page.waitForFunction(() => {
          const v = document.querySelector<HTMLVideoElement>('dialog video')!
          const progress = document.querySelector<HTMLElement>('.playback-progress')!
          return (
            Math.abs(parseFloat(progress.style.transform.slice(7)) - v.currentTime / v.duration) < 0.02
          )
        })
      }
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({ state: 'hidden' })
      assert(await page.locator('[data-watch]').evaluate((el) => el === document.activeElement))
      await chooseTopic('models')
      await chooseTopic('privacy')
      await page.goBack()
      await page.locator('#models').waitFor({ state: 'visible' })
      await currentTopic('models')
      assert.deepEqual(errors, [])
      if (audit)
        console.log(
          'Local lab sample (ms, CLS, ms)',
          await page.evaluate(() => Reflect.get(window, 'values')),
        )
      console.log(name, 'passed')
      await ctx.close()
    }
    const mac = await browser.newPage({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' })
    await mac.goto(url)
    assert.equal(await mac.locator('#primary-download').getAttribute('href'), '#download')
    if (await mac.locator('[data-platform="macOS"][href]').count()) {
      assert.match(await mac.locator('#download-note').innerText(), /Apple silicon/)
    }
    await mac.close()
    const plain = await browser.newPage({ javaScriptEnabled: false })
    await plain.goto(url)
    assert.equal(await plain.locator('.captions article:visible').count(), steps.length)
    await plain.locator('#faq summary').first().press('Enter')
    assert.equal(await plain.locator('#faq details[open]').count(), 1)
    await plain.locator('.topics a[href="#models"]').click()
    assert.equal(await plain.locator('.answers section:visible').count(), 1)
    assert(await plain.locator('#models').isVisible())
    await plain.close()
    const fallback = await browser.newPage()
    fallback.setDefaultTimeout(6000)
    await fallback.route('**/*.mp4', (r) => r.abort())
    await fallback.goto(url)
    await fallback.locator('#tour.motion').waitFor()
    await go(fallback, 0.97)
    await fallback.waitForSelector('.screen img[src*="search-"]:visible')
    await fallback.locator('.recorder').scrollIntoViewIfNeeded()
    await fallback.waitForFunction(
      () => document.querySelector<HTMLVideoElement>('.recorder video')!.error !== null,
    )
    assert.equal(await fallback.locator('.recorder video').isVisible(), false)
    assert.equal(await fallback.locator('.recorder img').isVisible(), true)
    await fallback.evaluate(() => scrollTo(0, 0))
    await fallback.waitForFunction(
      () => Math.abs(document.querySelector('header')!.getBoundingClientRect().top) < 1,
    )
    await fallback.locator('[data-watch]').click()
    await fallback.waitForSelector('dialog img:visible')
    await fallback.locator('dialog [data-chapter="summary"]').click()
    assert.match((await fallback.locator('dialog img').getAttribute('src'))!, /summary-/)
    const slow = await browser.newPage()
    const gate = Promise.withResolvers<void>()
    await slow.route('**/*.mp4', async (r) => {
      await gate.promise
      await r.continue()
    })
    await slow.goto(url)
    await slow.locator('[data-watch]').click()
    assert.match(await slow.locator('dialog [role=status]').innerText(), /Loading/)
    assert(await slow.locator('dialog video').getAttribute('poster'))
    await slow.locator('dialog [data-chapter="summary"]').click()
    gate.resolve()
    await slow.waitForFunction(
      (t) => Math.abs(document.querySelector<HTMLVideoElement>('dialog video')!.currentTime - t) < 1,
      marks.summary.at,
      { timeout: 6000 },
    )
    await slow.waitForFunction(() => !document.querySelector('dialog [role=status]')!.textContent)
    console.log(engine.name(), 'no-JS, media fallback and delayed start passed')
  } finally {
    await browser.close()
  }
}
