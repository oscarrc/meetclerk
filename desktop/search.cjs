const { join } = require('node:path')
const { app, utilityProcess } = require('electron')

const { searchModels } = require('./search-models.cjs')
function createSearch(dir, lib) {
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
  function select(id) {
    const model = searchModels.find((m) => m.id === id)
    if (!model) throw Error('Choose a supported search model.')
    lib.prepareIndex(model.sha256)
    settle()
    worker?.kill()
    worker = null
    try {
      const path = join(
        app.isPackaged ? process.resourcesPath : join(__dirname, '../.model-cache'),
        model.file,
      )
      const child = utilityProcess.fork(join(__dirname, 'search-worker.cjs'), [dir, path, model.id], {
        stdio: 'ignore',
      })
      worker = child
      child.on('message', ({ id, results }) => {
        if (worker === child && id === sequence) settle(results)
      })
      child.on('error', () => {
        if (worker === child) settle()
      })
      child.on('exit', () => {
        if (worker === child) {
          worker = null
          settle()
        }
      })
      index()
    } catch {
      worker = null
    }
  }
  app?.once('will-quit', () => worker?.kill())
  select(lib.settings().embedder)
  async function search(query) {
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
  return { index, search, select }
}
module.exports = { createSearch }
