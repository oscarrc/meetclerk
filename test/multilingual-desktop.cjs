const { _electron } = require('playwright')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { openLibrary } = require('../desktop/library.cjs')
const { searchModels } = require('../desktop/search-models.cjs')
delete process.env.ELECTRON_RUN_AS_NODE

async function test() {
  const dir = fs.mkdtempSync(join(tmpdir(), 'meetclerk-languages-'))
  const lib = openLibrary(dir)
  const db = new DatabaseSync(join(dir, 'library.sqlite'))
  const meetings = [
    ['Planning', 'Decidimos aplazar el lanzamiento del producto hasta septiembre.'],
    ['Team update', 'The team approved a budget for hiring new staff.'],
    ['Operations', 'El taller arregló el motor del coche.'],
  ].map(([title, text]) => {
    const { id } = lib.begin({ title })
    lib.update(id, { status: 'Ready', pending: false, audio: false, summary: text })
    db.prepare('INSERT INTO embeddings VALUES(?,0,NULL,?)').run(id, new Float32Array(384))
    return id
  })
  const executablePath = process.env.MEETCLERK_BINARY
  const app = await _electron.launch({
    executablePath,
    args: [
      ...(executablePath ? [] : ['.']),
      '--user-data-dir=' + dir,
      '--ozone-platform=headless',
      '--disable-gpu',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  })
  try {
    const w = await app.firstWindow()
    w.setDefaultTimeout(5000)
    const shot = async (n) => {
      await w.waitForTimeout(300)
      await w.screenshot({ path: '.proof/' + n + '.png', scale: 'css' })
    }
    const click = (name) => w.getByRole('button', { name, exact: true }).click()
    await w.getByText('Choose your local models').waitFor()
    await shot('multilingual-setup')
    await w
      .getByText(/Multilingual · Built in/)
      .first()
      .click()
    await w
      .getByText(/English · Built in/)
      .last()
      .click()
    await w.waitForFunction(
      async () => (await window.meet.call('state')).settings.embedder === 'english',
    )
    await click('Skip setup for now')
    await click('Settings')
    await w.getByText('Local models', { exact: true }).first().click()
    await w
      .getByText(/English · Built in/)
      .first()
      .click()
    await w
      .getByText(/Multilingual · Built in/)
      .last()
      .click()
    await w.waitForFunction(
      async () => (await window.meet.call('state')).settings.embedder === 'multilingual',
    )
    await shot('multilingual-settings')
    await click('Close settings')
    for (const [i, query] of [
      'product release delay',
      'presupuesto para contratar empleados',
      'reparación de vehículos',
    ].entries()) {
      await w.waitForFunction(
        async ([query, id]) => {
          const results = await window.meet.call('search', query)
          return results[0]?.id === id && results[0].related
        },
        [query, meetings[i]],
      )
    }
    assert.equal(db.prepare('SELECT model FROM embedding_index').get().model, searchModels[0].sha256)
    await click('Search meetings')
    await w.getByText('Type to search',{exact:true}).waitFor()
    await w.getByRole('combobox').fill('presupuesto para contratar empleados')
    await w.getByRole('option').filter({ hasText: 'Team update' }).waitFor()
    assert.equal(await w.getByRole('option').count(), 1)
    await shot('multilingual-result')
    console.log('Offline Spanish, English, model selection and index migration passed')
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await app.close().catch(() => {})
    db.close()
    lib.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
test()
