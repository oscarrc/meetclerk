const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { spawn } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { installCapture, recover } = require('../desktop/capture.cjs')

function tempRecording(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meetclerk-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return path.join(dir, 'test.wav')
}

test('recovery only touches Meetclerk stereo WAV files', (t) => {
  const file = tempRecording(t)
  assert.equal(recover(file), 0)
  const other = Buffer.alloc(100, 1)
  fs.writeFileSync(file, other)
  assert.throws(() => recover(file), /Unexpected recording format/)
  assert.deepEqual(fs.readFileSync(file), other)
})

function playTone(t, sink, frequency) {
  const player = spawn('pacat', [
    '-d',
    sink,
    '--playback',
    '--raw',
    '--rate=16000',
    '--channels=1',
    '--format=s16le',
    '--latency-msec=50',
  ])
  t.after(() => player.kill())
  const audio = Buffer.alloc(16000 * 2 * 6)
  for (let i = 0; i < audio.length / 2; i++) {
    audio.writeInt16LE(12000 * Math.sin((2 * Math.PI * frequency * i) / 16000), 2 * i)
  }
  player.stdin.on('error', (error) => {
    if (error.code !== 'EPIPE') throw error
  })
  player.stdin.end(audio)
}

function frequency(wav, channel, start) {
  let changes = 0
  let previous = 0
  for (let frame = start; frame < start + 8000; frame++) {
    const sample = wav.readInt16LE(44 + 4 * frame + 2 * channel)
    if (previous <= 0 && sample > 0) changes++
    previous = sample
  }
  return 2 * changes
}

const isolated =
  process.platform === 'linux' &&
  process.env.PULSE_SOURCE === 'meetclerk_mic.monitor' &&
  process.env.PULSE_SINK === 'meetclerk_playback' &&
  process.env.PULSE_SERVER?.startsWith('unix:/tmp/')
test(
  'two virtual devices record separate tones across pause, stop and recovery',
  {
    skip: !isolated && 'Run bash test/capture-pulse.sh for the private PipeWire test.',
  },
  async (t) => {
    let file = tempRecording(t)
    const ipcMain = new EventEmitter()
    const handlers = {}
    ipcMain.handle = (name, fn) => {
      handlers[name] = fn
    }
    const sender = new EventEmitter()
    sender.isDestroyed = () => false
    const meters = []
    sender.send = (name, { levels }) => {
      if (levels) meters.push(levels)
    }
    const close = installCapture({ ipcMain, getPath: () => file })
    t.after(close)
    playTone(t, 'meetclerk_mic', 440)
    playTone(t, 'meetclerk_playback', 880)
    await handlers['capture:start']({ sender })
    await delay(1200)
    ipcMain.emit('capture:pause', { sender }, true)
    const size = fs.statSync(file).size
    assert.ok(size > 64044)
    assert.ok(fs.readFileSync(file).readUInt32LE(40) >= 64000)
    await delay(350)
    assert.equal(fs.statSync(file).size, size)
    ipcMain.emit('capture:pause', { sender }, false)
    await delay(900)
    const duration = handlers['capture:stop']({ sender })
    const wav = fs.readFileSync(file)
    assert.ok(meters.some(([left, right]) => left > 0.1 && right > 0.1))
    assert.equal(duration, (wav.length - 44) / 64000)
    assert.equal(wav.readUInt32LE(40), wav.length - 44)
    assert.equal(wav.readUInt32LE(4), wav.length - 8)
    for (const start of [6400, (size - 44) / 4 + 3200]) {
      assert.ok(Math.abs(frequency(wav, 0, start) - 440) <= 4)
      assert.ok(Math.abs(frequency(wav, 1, start) - 880) <= 4)
    }
    const torn = Buffer.concat([wav, Buffer.alloc(3)])
    torn.writeUInt32LE(0, 40)
    torn.writeUInt32LE(36, 4)
    fs.writeFileSync(file, torn)
    assert.equal(recover(file), duration)
    assert.deepEqual(fs.readFileSync(file), wav)
    file = tempRecording(t)
    await handlers['capture:start']({ sender })
    await delay(250)
    sender.emit('render-process-gone')
    const interrupted = fs.readFileSync(file)
    assert.ok(interrupted.length > 44)
    assert.equal(interrupted.readUInt32LE(40), interrupted.length - 44)
    assert.equal(close(), 0)
  },
)
