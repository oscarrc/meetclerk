const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { openLibrary } = require('../desktop/library.cjs')
const { recordings } = require('../desktop/drafts.cjs')

function setup(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'meetclerk-draft-'))
  const db = openLibrary(dir),
    files = recordings(dir, db)
  t.after(() => {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const { id } = db.begin({ title: 'Budget', event: { id: 'meeting' } })
  db.update(id, { status: 'Unsaved' })
  fs.writeFileSync(files.draft(id), 'draft data')
  return { db, files, id }
}
test('a stopped recording remains private until the user chooses what to keep', (t) => {
  const { db, files, id } = setup(t)
  assert.equal(db.get(id).pending, true)
  assert.equal(db.list('other').length, 0)
  assert.deepEqual(db.recordedEvents(), ['meeting'])
  assert.throws(() => files.keepText(id, { segments: [] }), /No speech/)
  assert(fs.existsSync(files.draft(id)))
  files.discard(id)
  assert.equal(db.list('budget').length, 0)
  assert(!fs.existsSync(files.draft(id)))
})
test('restart after moving a saved WAV restores playback and prevents discard', (t) => {
  const { db, files, id } = setup(t)
  fs.renameSync(files.draft(id), files.audio(id))
  files.restore()
  assert.equal(db.get(id).pending, false)
  assert.throws(() => files.discard(id), /Already saved/)
  assert(fs.existsSync(files.file(id)))
})
test('restart after removing temporary audio preserves searchable text', (t) => {
  const { db, files, id } = setup(t)
  db.update(id, {
    status: 'Processing',
    summary: 'Confirmed',
    segments: [{ start: 1, end: 3, text: 'Friday' }],
  })
  fs.unlinkSync(files.draft(id))
  files.restore()
  const [m] = db.list('friday')
  assert.equal(m.audio, false)
  assert.equal(m.pending, false)
  assert.equal(m.summary, 'Confirmed')
})
test('retention leaves failed jobs and pending recordings intact', (t) => {
  const { db, files, id } = setup(t)
  db.configure({ retention: '7' })
  db.update(id, { start: 1 })
  files.restore()
  assert(fs.existsSync(files.draft(id)))
  files.keepAudio(id)
  files.restore()
  assert(fs.existsSync(files.audio(id)))
  db.update(id, { status: 'Ready' })
  files.restore()
  assert(!fs.existsSync(files.audio(id)))
  assert.equal(db.get(id).audio, false)
})
