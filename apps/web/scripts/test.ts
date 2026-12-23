import timing from '../src/chapters.json' with { type: 'json' }
import { chromium, firefox, type Page } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'

const { duration, marks } = timing
const url = process.env.QA_URL || 'http://127.0.0.1:4321'
const proof = '../../.proof/site'
mkdirSync(proof, { recursive: true })
async function go(page: Page, fraction: number) {
  await page.evaluate((percent) => {
    const el = document.querySelector('#tour')!
    scrollTo(0, el.getBoundingClientRect().top + scrollY + (el.clientHeight - innerHeight) * percent)
  }, fraction)
}
for (const engine of [chromium, firefox]) {
  const browser = await engine.launch()
  try {
    for (const [width, height, reduce] of [
      [1440, 900, false],
      [1280, 720, false],
      [820, 1180, false],
      [390, 844, false],
      [320, 640, false],
      [1280, 900, true],
    ] as const) {
      const ctx = await browser.newContext({
        viewport: { width, height },
        reducedMotion: reduce ? 'reduce' : 'no-preference',
      })
      const page = await ctx.newPage()
      const name = engine.name() + '-' + width + 'x' + height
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
      if (engine === chromium && [1440, 390].includes(width)) {
        const audit = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze()
        assert.deepEqual(
          audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
          [],
        )
        console.log('axe passed', width, 'rules', audit.passes.length)
      }
      if (width > 760 && !reduce) {
        const chapters = Object.entries(marks)
        for (const [chapter, cue] of [...chapters, chapters[1]]) {
          const fraction = cue.focus / duration
          await go(page, fraction)
          await page.waitForFunction(
            (t) => {
              const v = document.querySelector('video')!
              return (
                v.readyState >= 2 &&
                !v.seeking &&
                Math.abs(v.currentTime / v.duration - t) < 0.012 &&
                v.parentElement?.classList.contains('ready')
              )
            },
            fraction,
            { timeout: 5000 },
          )
          await page.waitForSelector('article.active[data-name="' + chapter + '"]')
          assert.equal(
            await page.locator('.stage [aria-current="true"]').getAttribute('data-chapter'),
            chapter,
          )
          if (width === 1440 || chapter === 'notes') {
            await page.waitForTimeout(330)
            await page.screenshot({ path: proof + '/' + name + '-' + chapter + '.png' })
          }
        }
        await page.locator('.stage [data-chapter="notes"]').click()
        await page.waitForSelector('article.active[data-name=notes]')
        await page.waitForFunction(
          (time) => Math.abs(document.querySelector('video')!.currentTime - time) < 0.1,
          marks.notes.focus,
        )
        assert.equal(new Set(video).size, 1)
      } else {
        assert.equal(await page.locator('.captions img:visible').count(), Object.keys(marks).length)
        await page.locator('footer').scrollIntoViewIfNeeded()
        assert.equal(video.length, 0)
      }
      const bar = page.locator('.recorder')
      await bar.scrollIntoViewIfNeeded()
      if (reduce) {
        assert.equal(await bar.locator('video').getAttribute('src'), null)
      } else {
        await page.waitForFunction(
          () => {
            const clip = document.querySelector<HTMLVideoElement>('.recorder video')!
            return !clip.hidden && clip.currentTime > 0.15 && !clip.paused
          },
          null,
          { timeout: 5000 },
        )
        if (width === 1440) {
          await bar.screenshot({ path: proof + '/' + name + '-bar-start.png' })
          await page.waitForFunction(
            () => document.querySelector<HTMLVideoElement>('.recorder video')!.currentTime > 2,
          )
          await bar.screenshot({ path: proof + '/' + name + '-bar-playing.png' })
          await page.evaluate(() => scrollTo(0, 0))
          await page.waitForFunction(
            () => document.querySelector<HTMLVideoElement>('.recorder video')!.paused,
          )
          await bar.scrollIntoViewIfNeeded()
          await page.waitForFunction(() => {
            const clip = document.querySelector<HTMLVideoElement>('.recorder video')!
            return !clip.paused && clip.currentTime < 1
          })
        }
      }
      await page.locator('summary').first().press('Enter')
      assert.equal(await page.locator('details[open]').count(), 1)
      await page.locator('[data-watch]').first().click()
      await page.waitForFunction(
        () =>
          document.querySelector('dialog video') instanceof HTMLVideoElement &&
          (document.querySelector('dialog video') as HTMLVideoElement).currentTime > 0.05,
      )
      await page.locator('dialog [data-chapter="timeline"]').click()
      await page.waitForFunction(
        (time) =>
          Math.abs(document.querySelector<HTMLVideoElement>('dialog video')!.currentTime - time) < 1,
        marks.timeline.at,
      )
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({ state: 'hidden' })
      assert.deepEqual(errors, [])
      console.log(name, 'passed')
      await ctx.close()
    }
    const fallback = await browser.newPage()
    await fallback.route('**/*.mp4', (r) => r.abort())
    await fallback.goto(url)
    await go(fallback, marks.search.focus / duration)
    await fallback.waitForSelector('.poster[src*="search-"]', { timeout: 5000 })
    await fallback.locator('.recorder').scrollIntoViewIfNeeded()
    await fallback.waitForFunction(
      () => document.querySelector<HTMLVideoElement>('.recorder video')!.error !== null,
    )
    assert.equal(await fallback.locator('.recorder video').isVisible(), false)
    assert.equal(await fallback.locator('.recorder img').isVisible(), true)
    console.log(engine.name(), 'media fallback passed')
  } finally {
    await browser.close()
  }
}
