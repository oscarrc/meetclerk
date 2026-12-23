const { join } = require('node:path')
const { app, utilityProcess } = require('electron')

function createSearch(dir) {
  let worker,
    pending,
    sequence = 0
  function settle(results = []) {
    clearTimeout(pending?.timer)
    pending?.resolve(results)
    pending = null
  }
  function index() {
    worker?.postMessage({ index: true })
  }
  try {
    const model = join(
      app.isPackaged ? process.resourcesPath : join(__dirname, '../.model-cache'),
      'minilm.gguf',
    )
    worker = utilityProcess.fork(join(__dirname, 'search-worker.cjs'), [dir, model], { stdio: 'ignore' })
    worker.on('message', ({ id, results }) => {
      if (id === sequence) settle(results)
    })
    worker.on('error', () => settle())
    worker.on('exit', () => {
      worker = null
      settle()
    })
    app.once('will-quit', () => worker?.kill())
    index()
  } catch {
    worker = null
  }
  async function search(lib, query) {
    if (!/[\p{L}\p{N}]/u.test(query)) return []
    const exact = lib.list(query).filter((m) => m.status !== 'Recording')
    const results = exact.map((m) => {
      const hit = m.segments.find((s) => s.text.toLowerCase().includes(query.toLowerCase()))
      return { id: m.id, start: hit?.start }
    })
    settle()
    if (!worker || query.length < 3) return results
    const matches = await new Promise((resolve) => {
      pending = { resolve, timer: setTimeout(settle, 1500) }
      worker.postMessage({ query, id: ++sequence })
    })
    const seen = new Set(results.map((r) => r.id))
    for (const match of matches) if (!seen.has(match.id)) results.push({ ...match, related: true })
    return results
  }
  return { index, search }
}
module.exports = { createSearch }
