import { capture } from '../../shared/bridge'
import type { LiveUpdate, WaveSample } from '../../shared/types'

export async function startAudio(
  id: string,
  onLive: (update: LiveUpdate) => void,
  onLevels: (...levels: WaveSample) => void,
  onWarning: (message: string) => void,
) {
  let paused = false
  let finished: ReturnType<typeof capture.stop> | undefined
  const inputs = ['Microphone', 'System audio'].map((name) => ({ name, lastSound: Date.now() }))
  let silenceWarning = ''
  let failure = ''
  const warn = (message: string) => {
    failure = message
    onWarning(message)
  }
  const unsubscribe = capture.listen(({ levels, warning, meetingId, live }) => {
    if (live && id === meetingId) onLive(live)
    if (warning) warn(warning)
    if (!levels || paused) return
    inputs.forEach((input, i) => {
      if ((levels[i] ?? 0) > 0.035) input.lastSound = Date.now()
    })
    onLevels(...levels)
  })
  try {
    await capture.start()
  } catch (error) {
    unsubscribe()
    throw error
  }

  const check = setInterval(() => {
    if (paused || failure) return
    const silent = inputs
      .filter((input) => Date.now() - input.lastSound > 20000)
      .map((input) => input.name)
    const message = silent.length
      ? 'No sound detected from ' + silent.join(' and ') + ' for 20 seconds.'
      : ''
    if (message !== silenceWarning) onWarning(message)
    silenceWarning = message
  }, 1000)
  async function finish() {
    clearInterval(check)
    unsubscribe()
    const seconds = await capture.stop()
    onLevels(0, 0)
    return seconds
  }
  return {
    pause() {
      paused = true
      void capture.pause(true)
      onLevels(0, 0)
    },
    resume() {
      for (const input of inputs) input.lastSound = Date.now()
      paused = false
      void capture.pause(false)
    },
    stop() {
      finished ??= finish()
      return finished
    },
  }
}
