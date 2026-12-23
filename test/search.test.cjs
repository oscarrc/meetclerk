const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { openLibrary } = require('../desktop/library.cjs')
const { createSearch } = require('../desktop/search.cjs')

test('a missing embedding runtime leaves keyword lookup and playback offsets working', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'meetclerk-keywords-'))
  const lib = openLibrary(dir)
  t.after(() => {
    lib.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const { id } = lib.begin({ title: 'Weekly check-in' })
  lib.update(id, {
    status: 'Ready',
    pending: false,
    segments: [{ start: 17, text: 'Budget approvals' }],
  })
  // Outside Electron there is no utility process available.
  const engine = createSearch(dir)
  assert.deepEqual(await engine.search(lib, 'budget'), [{ id, start: 17 }])
  assert.deepEqual(await engine.search(lib, '!'), [])
})

test('SQLite invalidates derived vectors with edits and discarded drafts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'meetclerk-index-'))
  const lib = openLibrary(dir)
  const db = new DatabaseSync(join(dir, 'library.sqlite'))
  t.after(() => {
    db.close()
    lib.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const { id } = lib.begin({ title: 'Temporary audio' })
  const seed = () =>
    db.prepare('INSERT INTO embeddings VALUES(?,0,NULL,?)').run(id, new Float32Array(384))
  const count = () => db.prepare('SELECT count(*) n FROM embeddings').get().n
  seed()
  lib.update(id, { notes: 'Change of plan' })
  assert.equal(count(), 0)
  seed()
  lib.discard(id)
  assert.equal(count(), 0)
})
