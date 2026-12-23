const { app, BrowserWindow } = require('electron')
const { mkdtempSync } = require('node:fs')
const { join } = require('node:path')
const assert = require('node:assert/strict')

assert.ok(process.env.MEETCLERK_TEST_RUNTIME, 'Run bash test/capture-pulse.sh')
const profile = mkdtempSync(join(process.env.MEETCLERK_TEST_RUNTIME, 'worklet-'))
app.setPath('userData', profile)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

async function run() {
  const { startAudio } = await import('../src/audio.js')
  const generator = new AudioContext()
  function tone(frequency) {
    const source = generator.createOscillator()
    source.frequency.value = frequency
    const output = generator.createMediaStreamDestination()
    source.connect(output)
    source.start()
    return output.stream
  }
  navigator.mediaDevices.getDisplayMedia = async () => tone(880)
  navigator.mediaDevices.getUserMedia = async () => tone(440)
  const changes = [0, 0]
  const last = [0, 0]
  let frames = 0
  let paused = false
  window.capture = {
    platform: 'win32',
    start() {},
    listen: () => () => {},
    pause(value) {
      paused = value
    },
    write(data) {
      if (paused) return
      const samples = new Int16Array(data)
      for (let i = 0; i < samples.length; i++) {
        const channel = i % 2
        if (samples[i] > 0 && last[channel] <= 0) changes[channel]++
        last[channel] = samples[i]
      }
      frames += samples.length / 2
    },
    stop: () => frames / 16000,
  }
  const audio = await startAudio(
    () => {},
    (error) => {
      throw new Error(error)
    },
  )
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  await wait(800)
  audio.pause()
  const before = frames
  await wait(250)
  if (frames !== before) throw new Error('Paused frames persisted')
  audio.resume()
  await wait(800)
  const seconds = await audio.stop()
  await generator.close()
  return { seconds, frequencies: changes.map((value) => value / seconds) }
}

app
  .whenReady()
  .then(async () => {
    const window = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } })
    await window.loadFile(__filename)
    const result = await window.webContents.executeJavaScript('(' + run.toString() + ')()')
    console.log(result)
    assert.ok(result.seconds > 1)
    assert.ok(Math.abs(result.frequencies[0] - 440) < 30)
    assert.ok(Math.abs(result.frequencies[1] - 880) < 60)
    app.quit()
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
