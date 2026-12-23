const { _electron } = require('playwright')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { openLibrary } = require('../desktop/library.cjs')
const { classify, formatSummary } = require('../desktop/summary.cjs')
delete process.env.ELECTRON_RUN_AS_NODE
const dir = fs.mkdtempSync(join(tmpdir(), 'meetclerk-md-'))
async function test() {
  const lib = openLibrary(dir)
  lib.configure({ onboarded: true })
  const blank = lib.begin({ title: 'Fresh notes' })
  lib.update(blank.id, { status: 'Ready', start: Date.now() - 60000, audio: false, pending: false })
  const { id } = lib.begin({ title: 'Weekly planning' })
  const segments = [
    { start: 2, end: 4, text: 'We agreed to launch on Thursday.' },
    { start: 5, end: 7, text: 'Maya will share the release notes by Tuesday.' },
    { start: 8, end: 10, text: 'Who will review the Spanish translation?' },
  ]
  const initialNotes =
    '## Release checklist\n\n**Target:** Thursday · [0:02]\n\n- Review the *Spanish* translation\n- Publish the `v1.0` release notes\n\n> Confirm the rollout with support.'
  lib.update(id, {
    notes: initialNotes,
    status: 'Ready',
    duration: 11,
    pending: false,
    segments,
    summary: formatSummary(
      classify(segments),
      ['**Thursday launch** gives the team time to finish the translations.'],
      'The team set a launch date and assigned the release notes.',
    ),
  })
  lib.close()
  const wav = Buffer.alloc(44 + 11 * 64000)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(2, 22)
  wav.writeUInt32LE(16000, 24)
  wav.writeUInt32LE(64000, 28)
  wav.writeUInt16LE(4, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  for (let i = 44; i < wav.length; i += 4)
    wav.writeInt16LE(Math.round(18000 * Math.sin(i / 34) * Math.cos(i / 24620)), i)
  fs.writeFileSync(join(dir, id + '.wav'), wav)
  const app = await _electron.launch({
    executablePath: process.env.MEETCLERK_BINARY,
    args: [
      ...(process.env.MEETCLERK_BINARY ? [] : ['.']),
      '--user-data-dir=' + dir,
      '--ozone-platform=headless',
      '--disable-gpu',
    ],
  })
  let notes, summary
  try {
    const w = await app.firstWindow()
    w.setDefaultTimeout(4500)
    w.on('pageerror', console.error)
    const click = (name) => w.getByRole('button', { name, exact: true }).click()
    const shot = async (n) => {
      await w.waitForTimeout(300)
      await w.screenshot({ path: '.proof/' + n + '.png', scale: 'css' })
    }
    await w.locator('.meeting').first().click()
    await w.locator('.meeting-markdown').waitFor()
    await w.getByText('Thursday launch', { exact: true }).waitFor()
    await w.locator('.meeting-markdown table').waitFor()
    await w.locator('.meeting-markdown').scrollIntoViewIfNeeded()
    await shot('markdown-summary')
    await w.getByRole('button', { name: 'Transcript', exact: true }).last().click()
    await w.locator('.segment').nth(1).click()
    await w.waitForFunction(() => document.querySelector('audio').currentTime >= 5)
    await click('Pause playback')
    await click('Summary')
    await click('Edit')
    const editor = w.locator('.meeting-editor [contenteditable=true]')
    await editor.locator('table').waitFor()
    await editor.locator('p').first().click()
    await w.keyboard.press('Control+Home')
    await w.keyboard.type('Updated meeting. ')
    assert.equal(await w.getByRole('button', { name: /^(Write|Preview)$/ }).count(), 0)
    assert.equal(await editor.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
    await w.locator('main').evaluate((el) => (el.scrollTop = 0))
    await shot('summary-edit')
    await click('Save')
    await w.locator('.meeting-markdown table').waitFor()
    summary = await w.evaluate(
      async (id) => (await window.meet.call('state')).meetings.find((m) => m.id === id).summary,
      id,
    )
    assert(summary.includes('Updated meeting.'))
    assert(summary.includes('Maya') && summary.includes('Tuesday'))
    await click('Notes')
    await click('Edit')
    await editor.locator('h2').waitFor()
    await editor.click()
    await w.keyboard.press('Control+End')
    await w.keyboard.type(' ')
    await click('Bold')
    await w.keyboard.type('Maya')
    notes = initialNotes + ' **Maya**'
    await shot('markdown-write')
    await click('Save')
    await w.locator('.meeting-markdown blockquote').waitFor()
    await shot('markdown-notes')
    await app.evaluate(
      ({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath })
      },
      join(dir, 'export.md'),
    )
    const download = async (label) => {
      await click('Download')
      await w.getByRole('menuitem').filter({ hasText: label }).click()
      await w.waitForTimeout(200)
    }
    await w.getByRole('button', { name: 'Download' }).hover()
    await click('Download')
    const checkSurface = async () => {
      const style = (el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderRadius]
      const menu = w.getByRole('menu')
      const button = w.getByRole('button', { name: 'Download' })
      assert.deepEqual(await menu.evaluate(style), await button.evaluate(style))
      const label = menu.getByText('Full meeting', { exact: true })
      assert.equal(
        await label.evaluate((el) => getComputedStyle(el).color),
        await button.evaluate((el) => getComputedStyle(el).color),
      )
    }
    const items = w.getByRole('menuitem')
    await items.nth(2).hover()
    assert.deepEqual(
      (await items.allInnerTexts()).map((s) => s.split('\n')[0]),
      ['Full meeting', 'Summary', 'Transcript', 'Notes', 'Recording'],
    )
    await shot('download-menu')
    await checkSurface()
    await w.emulateMedia({ colorScheme: 'dark' })
    await shot('download-dark')
    await checkSurface()
    await w.emulateMedia({ colorScheme: 'light' })
    await w.keyboard.press('Escape')
    await download('Full meeting')
    await w.waitForTimeout(300)
    const exported = fs.readFileSync(join(dir, 'export.md'), 'utf8')
    assert(exported.includes(notes) && exported.includes(summary))
    for (const [label, expected] of [
      ['Summary', summary],
      ['Notes', notes],
      ['Recording', wav],
    ]) {
      await download(label)
      assert.deepEqual(fs.readFileSync(join(dir, 'export.md')), Buffer.from(expected))
    }
    await download('Transcript')
    assert(fs.readFileSync(join(dir, 'export.md'), 'utf8').includes('[0:05] Maya'))

    await click('Back')
    await w.getByText('Fresh notes', { exact: true }).click()
    await click('Download')
    await w.getByRole('menuitem').filter({ hasText: 'Full meeting' }).waitFor()
    assert.equal(await w.getByRole('menuitem').filter({ hasText: 'Recording' }).count(), 0)
    await w.keyboard.press('Escape')
    await click('Notes')
    await click('Edit')
    await editor.click()
    await w.keyboard.type('First note')
    await click('Save')
    await w.locator('.meeting-markdown').getByText('First note', { exact: true }).waitFor()
    await click('Edit')
    await editor.click()
    await w.keyboard.type('Ignore')
    await click('Cancel')
    await w.locator('.meeting-markdown').getByText('First note', { exact: true }).waitFor()
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await app.close().catch(() => {})
  }
  const reopened = openLibrary(dir)
  assert.equal(reopened.get(id).notes, notes)
  assert.equal(reopened.get(id).summary, summary)
  assert.equal(reopened.get(blank.id).notes, 'First note')
  reopened.close()
}
test()
  .finally(() => fs.rmSync(dir, { recursive: true, force: true }))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
