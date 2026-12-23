const { DatabaseSync } = require('node:sqlite')
const { join } = require('node:path')
const { randomUUID, createHash, randomBytes } = require('node:crypto')
const digest = (token) => createHash('sha256').update(token).digest('hex')

function openLibrary(dir, onSaved = () => {}) {
  const db = new DatabaseSync(join(dir, 'library.sqlite'))
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS meetings(id TEXT PRIMARY KEY, data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS embedding_index(id INTEGER PRIMARY KEY, model TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS embeddings(
   id TEXT NOT NULL, passage INTEGER NOT NULL, start REAL, vector BLOB NOT NULL,
   PRIMARY KEY(id,passage)) WITHOUT ROWID;
 CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(id UNINDEXED,body);
 CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY,data TEXT);
 CREATE TABLE IF NOT EXISTS clients(id TEXT PRIMARY KEY,name TEXT,hash TEXT,transcripts INTEGER);
 CREATE TABLE IF NOT EXISTS activity(at INTEGER,client TEXT,tool TEXT);`)
  function get(id) {
    const row = db.prepare('SELECT data FROM meetings WHERE id=?').get(id)
    if (!row) throw Error('Meeting unavailable')
    return JSON.parse(row.data)
  }
  function save(m) {
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('INSERT OR REPLACE INTO meetings VALUES(?,?)').run(m.id, JSON.stringify(m))
      db.prepare('DELETE FROM embeddings WHERE id=?').run(m.id)
      db.prepare('DELETE FROM search WHERE id=?').run(m.id)
      db.prepare('INSERT INTO search VALUES(?,?)').run(
        m.id,
        [m.title, ...m.participants, m.notes, m.summary, ...m.segments.map((s) => s.text)].join('\n'),
      )
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    if (!m.pending) onSaved()
    return m
  }
  function list(query = '') {
    const words = query.match(/[\p{L}\p{N}]+/gu)
    const rows = words
      ? db
          .prepare('SELECT data FROM meetings WHERE id IN (SELECT id FROM search WHERE search MATCH ?)')
          .all(words.map((w) => '"' + w + '"*').join(' AND '))
      : db.prepare('SELECT data FROM meetings').all()
    return rows.map((r) => JSON.parse(r.data)).sort((a, b) => b.start - a.start)
  }
  function settings() {
    return {
      transcriber: 'tiny',
      summarizer: 'extractive',
      language: 'auto',
      embedder: 'multilingual',
      auto: [],
      excluded: [],
      ...JSON.parse(db.prepare('SELECT data FROM settings WHERE id=1').get()?.data || '{}'),
    }
  }
  function discard(id) {
    if (!get(id).pending) throw Error('Only unsaved recordings can be discarded')
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('DELETE FROM embeddings WHERE id=?').run(id)
      db.prepare('DELETE FROM search WHERE id=?').run(id)
      db.prepare('DELETE FROM meetings WHERE id=?').run(id)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function recordedEvents() {
    return db
      .prepare(
        "SELECT json_extract(data,'$.eventId') AS event FROM meetings WHERE json_extract(data,'$.eventId') IS NOT NULL",
      )
      .all()
      .map((row) => row.event)
  }
  return {
    get,
    save,
    list,
    settings,
    discard,
    recordedEvents,
    prepareIndex(model) {
      if (db.prepare('SELECT model FROM embedding_index WHERE id=1').get()?.model === model) return
      db.exec('BEGIN IMMEDIATE')
      try {
        db.exec('DELETE FROM embeddings')
        db.prepare('INSERT OR REPLACE INTO embedding_index VALUES(1,?)').run(model)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    update(id, patch) {
      return save({ ...get(id), ...patch })
    },
    configure(patch) {
      db.prepare('INSERT OR REPLACE INTO settings VALUES(1,?)').run(
        JSON.stringify({ ...settings(), ...patch }),
      )
    },
    begin({ title, event, test = false }) {
      return save({
        id: randomUUID(),
        title: title.trim() || 'Quick recording',
        start: Date.now(),
        eventId: event?.id,
        sourceId: event?.sourceId,
        end: event?.end,
        participants: event?.participants || [],
        private: !!event?.private || test,
        test,
        pending: true,
        status: 'Recording',
        notes: '',
        summary: '',
        segments: [],
        duration: 0,
        audio: true,
      })
    },
    grant(name, transcripts) {
      const token = randomBytes(32).toString('hex')
      db.prepare('INSERT INTO clients VALUES(?,?,?,?)').run(
        randomUUID(),
        name,
        digest(token),
        +transcripts,
      )
      return token
    },
    revoke(id) {
      db.prepare('DELETE FROM clients WHERE id=?').run(id)
    },
    clients() {
      return db.prepare('SELECT id,name,transcripts FROM clients').all()
    },
    activity() {
      return db.prepare('SELECT * FROM activity ORDER BY at DESC LIMIT 20').all()
    },
    access(token, tool) {
      const client = db.prepare('SELECT * FROM clients WHERE hash=?').get(digest(token))
      if (!client) throw Error('Access disabled or revoked')
      db.prepare('INSERT INTO activity VALUES(?,?,?)').run(Date.now(), client.name, tool)
      return client
    },
    close() {
      db.close()
    },
  }
}
module.exports = { openLibrary }
