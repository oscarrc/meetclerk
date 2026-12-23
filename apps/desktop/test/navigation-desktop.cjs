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
      segments:
        i === 0
          ? [{ start: 32, end: 36, text: 'The mechanic fixed the car engine at the garage.' }]
          : [],
      pending: false,
      audio: false,
      status: 'Ready',
      summary:
        'We agreed to share the prototype with the research team on Friday and collect feedback before the next review.',
    })
  }
  const edited = lib.list()[1]
  lib.update(edited.id, { notes: 'A veterinarian treated the injured puppy.' })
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
    const record = w.getByRole('button', { name: 'Record', exact: true })
    const roundedBounds = () =>
      record.evaluate((button) => {
        const { width, height } = button.getBoundingClientRect()
        const style = getComputedStyle(button)
        for (const corner of ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight']) {
          if (parseFloat(style[`border${corner}Radius`]) < height / 2)
            throw new Error(`Record button lost its rounded ${corner} corner`)
        }
        return { width, height }
      })
    await shot('record-circle')
    const circle = await roundedBounds()
    await record.hover()
    await shot('record-pill')
    const pill = await roundedBounds()
    assert.equal(circle.width, circle.height)
    assert(pill.width > circle.width && pill.height === circle.height)
    await w.mouse.move(0, 0)
    await w.keyboard.press('Control+k')
    const input = w.getByRole('combobox')
    await input.waitFor()
    await shot('search-empty')
    assert(await input.evaluate((el) => el === document.activeElement))
    await input.fill('automobile repairs')
    const result = w.getByRole('option').filter({ hasText: 'Design review' }).first()
    await result.waitFor({ timeout: 8000 })
    await shot('search-related')
    await w.keyboard.press('ArrowDown')
    await w.keyboard.press('Enter')
    await w.locator('.tabs button[aria-pressed=true]').filter({ hasText: 'Summary' }).waitFor()
    await w.locator('.tabs button').filter({ hasText: 'Transcript' }).click()
    await w.locator('.segment.matched').waitFor()
    await click('Back')
    await click('Search meetings')
    await input.fill('weekly')
    await w.getByRole('option').first().waitFor()
    await w.keyboard.press('Escape')
    await w.getByRole('dialog').waitFor({ state: 'hidden' })
    const find = (term) => w.evaluate((q) => window.meet.call('search', q), term)
    const exact = await find('mechanic')
    assert.equal(exact[0].start, 32)
    assert(!exact[0].related)
    assert((await find('dog medical care')).some((m) => m.id === edited.id && m.related))
    await w.evaluate(
      (id) => window.meet.call('edit', id, { notes: 'A bank increased the mortgage interest rate.' }),
      edited.id,
    )
    assert(!(await find('dog medical care')).some((m) => m.id === edited.id))
    await w.waitForFunction(
      async (id) =>
        (await window.meet.call('search', 'home loan rates')).some((m) => m.id === id && m.related),
      edited.id,
      { timeout: 10000 },
    )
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
    assert.equal(await w.locator('.prefs .search').count(), 0)
    await w.getByText('Local models', { exact: true }).first().click()
    const rows = w.locator('.prefs-box').first().locator('.setting')
    await rows.nth(1).waitFor()
    assert.equal(await rows.count(), 3)
    for (const action of ['Download model', 'Import model'])
      assert(await rows.nth(1).getByRole('button', { name: action }).isDisabled())
    await w.emulateMedia({ colorScheme: 'dark' })
    await shot('prefs-models')
    await w.emulateMedia({ colorScheme: 'light' })
    await w.keyboard.press('Escape')
    await click('Connect calendar')
    await shot('prefs-calendar')
    await w.getByText('Assistant access', { exact: true }).first().click()
    await shot('prefs-assistant')
    await click('Close settings')
    await click('Calendar')
    await shot('calendar')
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
