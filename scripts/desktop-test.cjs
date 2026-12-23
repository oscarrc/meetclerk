const { _electron } = require('playwright')
const { mkdtempSync, mkdirSync, copyFileSync, rmSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { execFile } = require('node:child_process')
const play = require('node:util').promisify(execFile)
const assert = require('node:assert/strict')
const { createCalendar } = require('../desktop/calendar.cjs')
const { openLibrary } = require('../desktop/library.cjs')
delete process.env.ELECTRON_RUN_AS_NODE
const [sample, model, executablePath] = process.argv.slice(2)
assert(
  sample &&
    model &&
    process.env.PULSE_SOURCE === 'meetclerk_mic.monitor' &&
    process.env.PULSE_SINK === 'meetclerk_playback',
  'Run via bash test/capture-pulse.sh node scripts/desktop-test.cjs speech.wav ggml-tiny.bin',
)
const profile = mkdtempSync(join(tmpdir(), 'meetclerk-desktop-'))
const iso = (t) => new Date(t).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
const now = Date.now()
const source = join(profile, 'sample.ics')
const proof = resolve('.proof')
mkdirSync(proof, { recursive: true })
async function run() {
  mkdirSync(join(profile, 'models'))
  copyFileSync(model, join(profile, 'models', 'ggml-tiny.bin'))
  const events = ['Product design review', 'Weekly planning', 'Research interviews'].map((title, i) =>
    [
      'BEGIN:VEVENT',
      'UID:test' + i,
      'SUMMARY:' + title,
      'DTSTART:' + iso(now + 3600000 * i - 1000),
      'DTEND:' + iso(now + 3600000 * i + (i ? 1500000 : 8500)),
      'END:VEVENT',
    ].join('\r\n'),
  )
  writeFileSync(source, ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR', ''].join('\r\n'))
  await createCalendar(profile, {}, {}).add({ type: 'file', value: source })
  const lib = openLibrary(profile)
  lib.configure({ language: 'en' })
  lib.close()
  for (let step = 0; step < 2; step++) {
    const app = await _electron.launch({
      executablePath,
      args: [
        ...(executablePath ? [] : ['.']),
        '--user-data-dir=' + profile,
        '--ozone-platform=headless',
        '--disable-gpu',
        '--force-device-scale-factor=1',
        '--host-resolver-rules=MAP * ~NOTFOUND',
      ],
      timeout: 15000,
    })
    const w = await app.firstWindow()
    w.setDefaultTimeout(15000)
    w.on('pageerror', console.error)
    w.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text())
    })
    const click = (name) => w.getByRole('button', { name, exact: true }).first().click()
    const shot = async (name) => {
      await w.waitForTimeout(300)
      await w.screenshot({ path: join(proof, name + '.png'), scale: 'css' })
    }
    try {
      if (!step) {
        await w.getByText('Key excerpts', { exact: false }).first().click()
        await w
          .getByText(/Qwen3 8B/)
          .first()
          .waitFor()
        await shot('qwen')
        await w.keyboard.press('Escape')
        await click('Continue')
        await click('Start recording')
        await w.getByRole('group', { name: 'Recording', exact: true }).waitFor()
        await w.getByText('Let everyone know you’re recording.').waitFor()
        await shot('reminder')
        const notice = w.getByRole('status').filter({ hasText: 'Let everyone know' })
        const surface = (el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).boxShadow]
        const expectedSurface = await notice.evaluate(surface)
        const assertRecorderAlignment = async () => {
          const bar = await w.locator('.recorder').boundingBox()
          const rect = await notice.boundingBox()
          assert(rect.y + rect.height < bar.y)
          assert.equal(rect.x + rect.width, bar.x + bar.width)
          assert.deepEqual(expectedSurface, await w.locator('.recorder').evaluate(surface))
          const [buttons, wave, clock] = await w
            .locator('.recorder > *')
            .evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect().toJSON()))
          assert(buttons.right <= wave.left && wave.right <= clock.left)
          for (const part of [buttons, wave, clock])
            assert(Math.abs(part.y + part.height / 2 - bar.y - bar.height / 2) < 1)
        }
        await assertRecorderAlignment()
        await click('Compact recorder')
        await shot('compact-reminder')
        await assertRecorderAlignment()
        await click('Expand')
        assert.equal(await notice.getByRole('button').count(), 2)
        const actions = await notice
          .getByRole('button')
          .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().top))
        assert.equal(actions[0], actions[1])
        assert(actions[0] > (await notice.locator('span').first().boundingBox()).y + 15)
        await click('OK, got it')
        await click('Pause')
        await click('Resume')
        assert.equal(
          await app.evaluate(({ BrowserWindow }) => {
            let win = BrowserWindow.getAllWindows()[0]
            win.close()
            return win.isVisible()
          }),
          false,
        )
        await app.evaluate(({ app }) => app.emit('second-instance'))
        await click('Continue recording')
        const speech = play('paplay', ['-d', 'meetclerk_playback', sample])
        await w.waitForTimeout(2400)
        await shot('recording')
        await speech
        await w.waitForTimeout(350)
        await click('Stop')
        await w.getByRole('slider', { name: 'Playback position' }).waitFor()
        const playback = w.locator('.player')
        assert.deepEqual(await playback.evaluate(surface), expectedSurface)
        await click('Play recording')
        await w.waitForFunction(() => document.querySelector('audio').currentTime > 0.1)
        await click('Pause playback')
        await click('Forward 10 seconds')
        assert(await w.locator('audio').evaluate((a) => a.currentTime >= 10))
        await click('Back 10 seconds')
        assert(await w.locator('audio').evaluate((a) => a.currentTime < 5))
        await w.getByRole('slider', { name: 'Playback position' }).fill('9')
        await w.waitForFunction(() => Math.abs(document.querySelector('audio').currentTime - 9) < 0.2)
        await shot('choice')
        await click('Keep audio')
        await w.getByText(/· Ready/).waitFor({ timeout: 30000 })
        await shot('detail')
        await click('Back')
        await shot('today')
        await w.emulateMedia({ colorScheme: 'dark' })
        await click('Calendar')
        await shot('calendar')
        await click('Settings')
        await shot('settings')
        await click('Start private audio test')
        await w.getByRole('group', { name: 'Recording', exact: true }).waitFor()
        await click('Do not ask again')
        await w.waitForTimeout(500)
        await click('Stop')
        await click('Discard')
        await click('Delete draft')
        const db = openLibrary(profile)
        assert.equal(db.list().length, 1)
        await click('Record')
        await w.getByRole('group', { name: 'Recording', exact: true }).waitFor()
        assert.equal(await w.getByText('Do not ask again').count(), 0)
        const first = play('paplay', ['-d', 'meetclerk_mic', sample])
        await w.waitForTimeout(1400)
        const second = play('paplay', ['-d', 'meetclerk_playback', '--volume=41000', sample])
        await w.waitForTimeout(6800)
        const bars = await w
          .locator('.signals path')
          .evaluateAll((paths) => paths.map((p) => p.getAttribute('d')))
        assert.equal(bars.length, 2)
        for (const path of bars) assert.match(path, /v[1-9][0-9]/)
        await shot('waves')
        await click('Compact recorder')
        await shot('compact')
        assert((await w.locator('.signals path.mic').getAttribute('d')).match(/v[1-9][0-9]/g).length > 5)
        await click('Expand')
        await Promise.all([first, second])
        await w.waitForTimeout(500)
        await click('Stop')
        await click('Keep text only')
        await w.getByText(/· Notes only/).waitFor({ timeout: 30000 })
        const text = db.list()[0]
        assert(text.segments.some((s) => /country/i.test(s.text)))
        assert.equal(text.audio, false)
        assert.equal(
          require('node:fs')
            .readdirSync(profile)
            .filter((s) => s.endsWith('.wav')).length,
          1,
        )
        db.close()
        console.log('Discard, text only and audio removal passed')
      } else {
        await click('Search meetings')
        await w.getByRole('combobox').fill('country')
        assert.equal(
          await w.evaluate(async () => (await window.meet.call('state')).settings.hideRecordingNotice),
          true,
        )
        await w.getByRole('option').filter({ hasText: 'Product design review' }).click()
        await w.locator('.tabs button[aria-pressed=true]').filter({ hasText: 'Summary' }).waitFor()
        await w.locator('.tabs button').filter({ hasText: 'Transcript' }).click()
        await w
          .locator('.segment')
          .filter({ hasText: /country/i })
          .last()
          .click()
        await w.waitForFunction(() => {
          const a = document.querySelector('audio')
          return a && !a.paused && a.currentTime > 0
        })
        await shot('search')
        console.log('Offline restart, search and playback passed')
      }
    } catch (e) {
      if (w.isClosed()) throw e
      console.error((await w.locator('body').innerText()).slice(0, 1000))
      await shot('failure')
      throw e
    } finally {
      await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
      await app.close().catch(() => {})
    }
  }
}
run()
  .finally(() => rmSync(profile, { recursive: true, force: true }))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
