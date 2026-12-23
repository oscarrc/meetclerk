const defaultShortcut = 'CommandOrControl+Shift+R'

function recordingShortcut(keys, library, start) {
  let active
  function bind(shortcut) {
    if (shortcut === active) return
    if (
      !/^(?:CommandOrControl\+(?:Alt\+)?(?:Shift\+)?|Alt\+(?:Shift\+)?)(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/.test(
        shortcut,
      ) ||
      shortcut === 'CommandOrControl+K'
    )
      throw Error('Choose a different shortcut. Ctrl + K is reserved for search.')
    if (!keys.register(shortcut, start)) throw Error('Shortcut unavailable. Try another combination.')
    try {
      library.configure({ shortcut })
    } catch (error) {
      keys.unregister(shortcut)
      throw error
    }
    if (active) keys.unregister(active)
    active = shortcut
  }
  const saved = library.settings().shortcut || defaultShortcut
  if (keys.register(saved, start)) active = saved
  return {
    bind,
    state: () => ({ shortcut: active || saved, defaultShortcut, shortcutAvailable: !!active }),
  }
}
module.exports = { recordingShortcut }
