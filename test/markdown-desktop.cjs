const { _electron } = require('playwright')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { openLibrary } = require('../desktop/library.cjs')
const { excerpts } = require('../desktop/ai-worker.cjs')
delete process.env.ELECTRON_RUN_AS_NODE
const dir = fs.mkdtempSync(join(tmpdir(), 'meetclerk-md-'))
async function test() {
  const lib = openLibrary(dir)
  lib.configure({ onboarded: true })
  const { id } = lib.begin({ title: 'Weekly planning' })
  const segments = [
    { start: 2, end: 4, text: 'We agreed to launch on Thursday.' },
    { start: 5, end: 7, text: 'Maya will share the release notes.' },
    { start: 8, end: 10, text: 'Who will review the Spanish translation?' },
  ]
  lib.update(id, {
    status: 'Ready',
    duration: 11,
    pending: false,
    segments,
    summary:
      '### AI overview\n\n- [0:02] The team agreed to a **Thursday launch**.\n\n' + excerpts(segments),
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
    await shot('markdown-summary')
    await click('[0:05]')
    await w.waitForFunction(() => document.querySelector('audio').currentTime >= 5)
    await click('Pause playback')
    await click('Edit')
    const input = w.locator('textarea')
    summary = (await input.inputValue()) + '\n\n**Owner:** Maya'
    await input.fill(summary)
    await click('Save')
    await w.getByText('Owner:', { exact: true }).waitFor()
    await click('Notes')
    await click('Edit')
    notes =
      '## Release checklist\n\n**Target:** Thursday · [0:02]\n\n- Review the *Spanish* translation\n- Publish the `v1.0` release notes\n\n> Confirm the rollout with support.'
    await input.fill(notes)
    await shot('markdown-write')
    await click('Preview')
    await shot('markdown-preview')
    await click('Write')
    assert.equal(await input.inputValue(), notes)
    await click('Save')
    await w.locator('.meeting-markdown blockquote').waitFor()
    await shot('markdown-notes')
    await app.evaluate(
      ({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath })
      },
      join(dir, 'export.md'),
    )
    await click('Markdown')
    await w.waitForTimeout(300)
    const exported = fs.readFileSync(join(dir, 'export.md'), 'utf8')
    assert(exported.includes(notes) && exported.includes(summary))
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await app.close().catch(() => {})
  }
  const reopened = openLibrary(dir)
  assert.equal(reopened.get(id).notes, notes)
  assert.equal(reopened.get(id).summary, summary)
  reopened.close()
}
test()
  .finally(() => fs.rmSync(dir, { recursive: true, force: true }))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
