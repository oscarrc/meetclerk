const { DatabaseSync } = require('node:sqlite')
const { join } = require('node:path')
const { LlamaContext } = require('@fugood/node-llama-' + process.platform + '-' + process.arch)
const [dir, model, modelId] = process.argv.slice(2)
const { sha256, threshold } = require('./search-models.cjs').searchModels.find((m) => m.id === modelId)
const db = new DatabaseSync(join(dir, 'library.sqlite'))
db.exec('PRAGMA busy_timeout=5000')

const currentModel = db.prepare('SELECT model FROM embedding_index WHERE id=1')
const context = new LlamaContext({
  model,
  embedding: true,
  n_ctx: 512,
  n_batch: 512,
  n_ubatch: 512,
  n_threads: 2,
  n_gpu_layers: 0,
})

async function encode(text) {
  const { embedding } = await context.embedding(text, { embd_normalize: 2 })
  if (embedding.length !== 384 || !embedding.every(Number.isFinite)) throw Error('Invalid MiniLM output')
  return embedding
}

// Bound even unbroken text and keep transcript offsets for playback.
function* passages(m) {
  const parts = [{ text: m.title }, { text: m.summary }, { text: m.notes }, ...m.segments]
  let text = '',
    start
  for (const part of parts) {
    if (!part.text.trim()) continue
    for (const chunk of part.text.match(/[\s\S]{1,360}/gu)) {
      if (text && (text.length + chunk.length > 360 || part.start == null || start == null)) {
        yield { text, start }
        text = ''
      }
      if (!text) start = part.start ?? null
      text += (text ? ' ' : '') + chunk
    }
  }
  if (text) yield { text, start }
}
const missing = db.prepare(`SELECT id,data FROM meetings m WHERE NOT EXISTS
  (SELECT 1 FROM embeddings e WHERE e.id=m.id) AND NOT json_extract(data,'$.pending')
  ORDER BY json_extract(data,'$.start') DESC LIMIT 1`)
const insert = db.prepare('INSERT INTO embeddings VALUES(?,?,?,?)')
async function* backfill() {
  let row
  while ((row = missing.get())) {
    const m = JSON.parse(row.data)
    const vectors = []
    for (const { text, start } of passages(m)) {
      vectors.push([start, await encode(text)])
      yield
    }
    if (!vectors.length) vectors.push([null, new Float32Array(384)])
    // An edit or discard during inference must never resurrect old content.
    db.exec('BEGIN IMMEDIATE')
    try {
      if (currentModel.get()?.model !== sha256) {
        db.exec('ROLLBACK')
        return
      }
      if (db.prepare('SELECT data FROM meetings WHERE id=?').get(row.id)?.data === row.data) {
        vectors.forEach(([start, v], i) => insert.run(row.id, i, start, v))
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}
async function related(query) {
  const q = await encode(query.slice(0, 360))
  const best = new Map()
  for (const { id, start, vector } of db.prepare('SELECT id,start,vector FROM embeddings').iterate()) {
    const v = new Float32Array(vector.buffer, vector.byteOffset, vector.byteLength / 4)
    let score = 0
    for (let i = 0; i < q.length; i++) score += q[i] * v[i]
    if (score > (best.get(id)?.score ?? threshold)) best.set(id, { id, start, score })
  }
  const ranked = [...best.values()].sort((a, b) => b.score - a.score)
  return ranked.slice(0, 8).filter((hit) => hit.score >= ranked[0].score * 0.7)
}

const port = process.parentPort
let running = false,
  pending,
  index
async function pump() {
  if (running) return
  running = true
  try {
    while (pending || index) {
      if (pending) {
        const { id, query } = pending
        pending = null
        port.postMessage({ id, results: await related(query) })
      } else if ((await index.next()).done) index = null
      await new Promise((resolve) => setImmediate(resolve))
    }
  } finally {
    running = false
  }
}
port.on('message', ({ data }) => {
  if (data.query) pending = data
  else index ??= backfill()
  pump().catch(() => process.exit(1))
})
