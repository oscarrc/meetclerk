const fs = require('node:fs')
const { createHash } = require('node:crypto')
const { join } = require('node:path')
const searchModels = require('../models.json').filter((m) => m.kind === 'embedder')
const folder = join(__dirname, '../.model-cache')
async function prepare(model) {
  const file = join(folder, model.file)
  const valid = (bytes) => createHash('sha256').update(bytes).digest('hex') === model.sha256
  if (fs.existsSync(file) && valid(fs.readFileSync(file))) return
  const response = await fetch(model.url)
  if (!response.ok) throw Error('Could not download ' + model.file + ': ' + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (!valid(bytes)) throw Error(model.file + ' checksum mismatch')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(file, bytes)
}
Promise.all(searchModels.map(prepare))
