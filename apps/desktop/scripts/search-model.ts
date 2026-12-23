import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import models from '../models.json' with { type: 'json' }

const searchModels = models.filter((m) => m.kind === 'embedder')
const folder = join(import.meta.dirname, '../.model-cache')
async function prepare(model: (typeof models)[number]) {
  if (!model.file || !model.url || !model.sha256)
    throw new Error('Incomplete embedding model: ' + model.id)
  const file = join(folder, model.file)
  const valid = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex') === model.sha256
  if (fs.existsSync(file) && valid(fs.readFileSync(file))) return
  const response = await fetch(model.url)
  if (!response.ok) throw Error('Could not download ' + model.file + ': ' + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (!valid(bytes)) throw Error(model.file + ' checksum mismatch')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(file, bytes)
}
await Promise.all(searchModels.map(prepare))
