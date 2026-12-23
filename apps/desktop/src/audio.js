export async function startAudio(onLevels, onWarning) {
  const bridge = window.capture
  let paused = false
  let finished
  const lastSound = [Date.now(), Date.now()]
  let silenceWarning = ''
  let failure
  const warn = (message) => {
    failure = message
    onWarning(message)
  }
  const unsubscribe = bridge.listen(({ levels, warning }) => {
    if (warning) warn(warning)
    if (!levels || paused) return
    levels.forEach((value, i) => {
      if (value > 0.035) lastSound[i] = Date.now()
    })
    onLevels(...levels)
  })
  try {
    await bridge.start()
  } catch (error) {
    unsubscribe()
    throw error
  }

  const check = setInterval(() => {
    if (paused || failure) return
    const silent = ['Microphone', 'System audio'].filter((_, i) => Date.now() - lastSound[i] > 20000)
    const message = silent.length
      ? 'No sound detected from ' + silent.join(' and ') + ' for 20 seconds.'
      : ''
    if (message !== silenceWarning) onWarning(message)
    silenceWarning = message
  }, 1000)
  async function finish() {
    clearInterval(check)
    unsubscribe()
    const seconds = await bridge.stop()
    onLevels(0, 0)
    return seconds
  }
  return {
    pause() {
      paused = true
      bridge.pause(true)
      onLevels(0, 0)
    },
    resume() {
      lastSound.fill(Date.now())
      paused = false
      bridge.pause(false)
    },
    stop() {
      finished ??= finish()
      return finished
    },
  }
}
