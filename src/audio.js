const processorCode = `
class StereoRecorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frames = new Int16Array(2048)
    this.offset = 0
    this.port.onmessage = ({ data }) => {
      if (data === 'pause' || data === 'resume') {
        this.paused = data === 'pause'
        this.offset = 0
      }
      if (data === 'stop') {
        this.stopped = true
        if (this.offset) this.port.postMessage(this.frames.slice(0, this.offset).buffer)
        this.port.postMessage('done')
      }
    }
  }

  process(inputs, outputs) {
    if (this.stopped) return false
    if (this.paused) return true
    for (let frame = 0; frame < outputs[0][0].length; frame++) {
      for (let channel = 0; channel < 2; channel++) {
        const sample = inputs[channel][0]?.[frame] ?? 0
        this.frames[this.offset++] = Math.round(Math.max(-1, Math.min(1, sample)) * 32767)
      }
      if (this.offset === this.frames.length) {
        this.port.postMessage(this.frames.buffer)
        this.offset = 0
      }
    }
    return true
  }
}
registerProcessor('stereo-recorder', StereoRecorder)
`

async function captureLoopback(bridge, warn) {
  const streams = []
  const context = new AudioContext({ sampleRate: 16000, latencyHint: 'interactive' })
  const cleanup = async () => {
    for (const stream of streams) stream.getTracks().forEach((track) => track.stop())
    await context.close()
  }
  try {
    const display = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })
    streams.push(display)
    display.getVideoTracks().forEach((track) => track.stop())
    if (!display.getAudioTracks().length)
      throw new Error('System audio is unavailable. Check your screen and audio permissions.')
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true })
    streams.push(mic)
    const url = URL.createObjectURL(new Blob([processorCode], { type: 'text/javascript' }))
    try {
      await context.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    const recorder = new AudioWorkletNode(context, 'stereo-recorder', {
      numberOfInputs: 2,
      channelCount: 1,
      channelCountMode: 'explicit',
    })
    for (const [channel, stream] of [mic, display].entries()) {
      stream.getAudioTracks()[0].onended = () =>
        warn((channel ? 'System audio' : 'Microphone') + ' disconnected.')
      context.createMediaStreamSource(stream).connect(recorder, 0, channel)
    }
    const done = new Promise((resolve) => {
      recorder.port.onmessage = ({ data }) => {
        if (data === 'done') resolve()
        else bridge.write(data)
      }
    })
    recorder.onprocessorerror = () => warn('Audio capture failed. Stop this recording and try again.')
    recorder.connect(context.destination)
    await context.resume()
    return {
      pause: (paused) => recorder.port.postMessage(paused ? 'pause' : 'resume'),
      async stop() {
        recorder.port.postMessage('stop')
        await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 500))])
        await cleanup()
      },
    }
  } catch (error) {
    await cleanup()
    throw error
  }
}

export async function startAudio(onLevels, onWarning) {
  const bridge = window.capture
  let paused = false
  let loopback
  let started = false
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
    started = true
    if (bridge.platform !== 'linux') loopback = await captureLoopback(bridge, warn)
  } catch (error) {
    unsubscribe()
    if (started) await bridge.stop()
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
    try {
      await loopback?.stop()
    } catch (error) {
      warn(error.message)
    }
    const seconds = await bridge.stop()
    onLevels(0, 0)
    return seconds
  }
  return {
    pause() {
      paused = true
      bridge.pause(true)
      loopback?.pause(true)
      onLevels(0, 0)
    },
    resume() {
      lastSound.fill(Date.now())
      paused = false
      loopback?.pause(false)
      bridge.pause(false)
    },
    stop() {
      finished ??= finish()
      return finished
    },
  }
}
