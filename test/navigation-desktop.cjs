const { _electron } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
delete process.env.ELECTRON_RUN_AS_NODE
;(async () => {
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'meetclerk-prefs-'))
  const lib = require('../desktop/library.cjs').openLibrary(dir)
  lib.configure({ onboarded: true })
  const titles = [
    'Design review',
    'Weekly planning',
    'Customer interviews',
    'Release check-in',
    'Research roundup',
    'Team sync',
  ]
  for (let i = 0; i < 48; i++) {
    const m = lib.begin({ title: titles[i % titles.length] })
    lib.update(m.id, {
      start: Date.now() - i * 86400000,
      duration: 1362 + i * 10,
      pending: false,
      audio: false,
      status: 'Ready',
      summary:
        'We agreed to share the prototype with the research team on Friday and collect feedback before the next review.',
    })
  }
  lib.close()
  const executablePath = process.env.MEETCLERK_BINARY
  const app = await _electron.launch({
    executablePath,
    args: [
      ...(executablePath ? [] : ['.']),
      '--user-data-dir=' + dir,
      '--ozone-platform=headless',
      '--disable-gpu',
    ],
  })
  try {
    const w = await app.firstWindow()
    w.setDefaultTimeout(3000)
    w.on('pageerror', console.error)
    const click = (name) => w.getByRole('button', { name, exact: true }).click()
    const shot = async (n) => {
      await w.waitForTimeout(350)
      await w.screenshot({ path: '.proof/' + n + '.png', scale: 'css' })
    }
    await click('Today')
    await w.keyboard.press('Control+k')
    assert(await w.locator('aside .search input').evaluate((el) => el === document.activeElement))
    await shot('library-focus')
    await click('Settings')
    await shot('prefs')
    await w.emulateMedia({ colorScheme: 'dark' })
    await click('Change quick recording shortcut')
    await w.keyboard.press('Control+Shift+Y')
    await w.getByText('Ctrl + Shift + Y', { exact: true }).waitFor()
    await shot('prefs-dark')
    await click('Reset shortcut')
    await w.getByText('Ctrl + Shift + R', { exact: true }).waitFor()
    await w.emulateMedia({ colorScheme: 'light' })
    await w.keyboard.press('Control+k')
    await w.locator('.prefs .search input').fill('qwen')
    await w.keyboard.press('Enter')
    await shot('prefs-models')
    await w.keyboard.press('Escape')
    await click('Connect calendar')
    await shot('prefs-calendar')
    await click('Close settings')
    await w.emulateMedia({ colorScheme: 'dark' })
    await click('Timeline')
    const rail = w.getByRole('slider', { name: 'Browse recordings' })
    const box = await rail.boundingBox()
    const x = box.x + 14
    await w.mouse.move(x, box.y + 4)
    await w.mouse.down()
    await w.mouse.move(x, box.y + 180, { steps: 10 })
    await w.mouse.up()
    await shot('timeline')
    const preview = await w.locator('.rail-preview p').innerText()
    assert(preview.includes('research team'))
    assert((await w.locator('.meeting small').nth(22).innerText()).includes(preview))
    assert.equal(await rail.getAttribute('aria-valuenow'), '23')
    const scroll = () => w.locator('main').evaluate((el) => el.scrollTop)
    const mid = await scroll()
    assert(mid > 0)
    await rail.press('End')
    await w.waitForTimeout(100)
    assert.equal(await rail.getAttribute('aria-valuenow'), '48')
    assert((await scroll()) > mid)
    await rail.press('Home')
    assert.equal(await scroll(), 0)
    await w.mouse.wheel(0, 800)
    await w.waitForFunction(
      () => document.querySelector('[role=slider]').getAttribute('aria-valuenow') !== '1',
    )
    console.log('Navigation passed')
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await app.close().catch(() => {})
    fs.rmSync(dir, { recursive: true, force: true })
  }
})()
