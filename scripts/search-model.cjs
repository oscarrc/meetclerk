const fs = require('node:fs')
const { createHash } = require('node:crypto')
const { join } = require('node:path')
const folder = join(__dirname, '../.model-cache')
const file = join(folder, 'minilm.gguf')
const sha256 = '263215c3cadd6e16740741a7624ab4cbb6c8e777688bd5331ecfbf5681c2f8ed'
const valid = (bytes) => createHash('sha256').update(bytes).digest('hex') === sha256
async function prepare() {
  if (fs.existsSync(file) && valid(fs.readFileSync(file))) return
  const url =
    'https://huggingface.co/second-state/All-MiniLM-L6-v2-Embedding-GGUF/resolve/544f204f2eaa2d71361ffc74d6df7170285b286a/all-MiniLM-L6-v2-Q8_0.gguf'
  const response = await fetch(url)
  if (!response.ok) throw Error('Could not download MiniLM: ' + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (!valid(bytes)) throw Error('MiniLM checksum mismatch')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(file, bytes)
}
prepare()
