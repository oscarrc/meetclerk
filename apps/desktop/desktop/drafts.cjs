const fs = require('node:fs')
const { join } = require('node:path')
const { recover } = require('./capture.cjs')
function recordings(dir, lib) {
  const audio = (id) => join(dir, id + '.wav')
  const draft = (id) => join(dir, id + '.pending.wav')
  const file = (id) => (fs.existsSync(draft(id)) ? draft(id) : audio(id))
  function finish(id, interrupted = false) {
    let duration
    try {
      duration = recover(draft(id))
    } catch (e) {
      lib.update(id, { status: 'Interrupted', error: e.message })
      return id
    }
    if (!duration) {
      discard(id)
      return
    }
    lib.update(id, { duration, status: interrupted ? 'Interrupted' : 'Unsaved' })
    return id
  }
  function discard(id) {
    if (!lib.get(id).pending) throw Error('Already saved')
    fs.rmSync(draft(id), { force: true })
    lib.discard(id)
  }
  function keepAudio(id) {
    fs.renameSync(draft(id), audio(id))
    lib.update(id, { pending: false, status: 'Audio saved', error: '' })
  }
  function keepText(id, result) {
    if (!result.segments.length)
      throw Error('No speech detected. Check playback before discarding the audio.')
    lib.update(id, { segments: result.segments, summary: result.summary })
    fs.rmSync(draft(id))
    lib.update(id, { audio: false, pending: false, status: 'Notes only' })
  }
  function restore() {
    const retention = Number(lib.settings().retention)
    for (const m of lib.list()) {
      if (m.status === 'Recording') {
        finish(m.id, true)
        continue
      }
      if (m.pending && !fs.existsSync(draft(m.id))) {
        if (fs.existsSync(audio(m.id))) lib.update(m.id, { pending: false, status: 'Audio saved' })
        else if (m.segments.length)
          lib.update(m.id, { audio: false, pending: false, status: 'Notes only' })
        else lib.discard(m.id)
      } else if (m.status === 'Processing') lib.update(m.id, { status: 'Retry processing' })
      else if (
        !m.pending &&
        m.audio &&
        m.status === 'Ready' &&
        [7, 30, 90].includes(retention) &&
        m.start < Date.now() - retention * 86400000
      ) {
        fs.rmSync(audio(m.id), { force: true })
        lib.update(m.id, { audio: false, status: 'Notes only' })
      }
    }
  }
  return { audio, draft, file, finish, discard, keepAudio, keepText, restore }
}
module.exports = { recordings }
