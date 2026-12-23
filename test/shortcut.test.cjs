const test = require('node:test')
const assert = require('node:assert/strict')
const { recordingShortcut } = require('../desktop/shortcut.cjs')

test('a failed shortcut change leaves the old binding and preference intact', () => {
  const active = new Map()
  const keys = {
    register(value, callback) {
      if (value === 'Alt+Shift+Y') return false
      active.set(value, callback)
      return true
    },
    unregister: (value) => active.delete(value),
  }
  let saved = {}
  const library = {
    settings: () => saved,
    configure: (patch) => {
      saved = patch
    },
  }
  let calls = 0
  const shortcut = recordingShortcut(keys, library, () => calls++)
  const initial = shortcut.state().shortcut
  assert.throws(() => shortcut.bind('CommandOrControl+K'), /reserved/)
  assert.throws(() => shortcut.bind('Alt+Shift+Y'), /unavailable/)
  assert.deepEqual(saved, {})
  active.get(initial)()
  assert.equal(calls, 1)
  shortcut.bind('CommandOrControl+Shift+Y')
  assert.equal(active.has(initial), false)
  assert.equal(saved.shortcut, 'CommandOrControl+Shift+Y')
  active.clear()
  recordingShortcut(keys, library, () => calls++)
  active.get(saved.shortcut)()
  assert.equal(calls, 2)
})
