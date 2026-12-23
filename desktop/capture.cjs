const fs = require('node:fs')
const { spawn } = require('node:child_process')

const rate = 16000
const frameBytes = 4
const bytesPerSecond = rate * frameBytes
const headerSize = 44

function header(bytes) {
  const wav = Buffer.alloc(headerSize)
  wav.write('RIFF')
  wav.writeUInt32LE(36 + bytes, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(2, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(bytesPerSecond, 28)
  wav.writeUInt16LE(frameBytes, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(bytes, 40)
  return wav
}

function writeAt(fd, data, position) {
  let offset = 0
  while (offset < data.length) {
    const n = fs.writeSync(fd, data, offset, data.length - offset, position + offset)
    if (!n) throw new Error('Unable to write the recording.')
    offset += n
  }
}

function recover(path) {
  if (!fs.existsSync(path)) return 0
  const fd = fs.openSync(path, 'r+')
  try {
    const size = fs.fstatSync(fd).size
    if (size < headerSize) return 0
    const bytes = size - headerSize
    const full = bytes - (bytes % frameBytes)
    const existing = Buffer.alloc(headerSize)
    fs.readSync(fd, existing, 0, headerSize, 0)
    if (
      existing.toString('ascii', 0, 4) !== 'RIFF' ||
      !existing.subarray(8, 40).equals(header(0).subarray(8, 40))
    ) {
      throw new Error('Unexpected recording format.')
    }
    if (full !== bytes) fs.ftruncateSync(fd, headerSize + full)
    writeAt(fd, header(full), 0)
    return full / bytesPerSecond
  } finally {
    fs.closeSync(fd)
  }
}

function wavWriter(path, notify) {
  const fd = fs.openSync(path, 'wx', 0o600)
  let bytes = 0
  let nextSync = bytesPerSecond
  let nextLevel = 0
  let peaks = [0, 0]
  try {
    writeAt(fd, header(0), 0)
  } catch (error) {
    fs.closeSync(fd)
    throw error
  }
  return {
    write(data) {
      if (bytes + data.length > 0xffffffff - 36)
        throw new Error('WAV file reached 4 GB. Start a new recording.')
      writeAt(fd, data, headerSize + bytes)
      bytes += data.length
      if (bytes >= nextSync) {
        writeAt(fd, header(bytes), 0)
        fs.fdatasyncSync(fd)
        nextSync = bytes + bytesPerSecond
      }
      for (let i = 0; i < data.length; i += frameBytes) {
        peaks[0] = Math.max(peaks[0], Math.abs(data.readInt16LE(i)))
        peaks[1] = Math.max(peaks[1], Math.abs(data.readInt16LE(i + 2)))
      }
      if (bytes >= nextLevel) {
        notify({ levels: peaks.map((peak) => Math.sqrt(peak / 32768)) })
        peaks = [0, 0]
        nextLevel = bytes + bytesPerSecond / 15
      }
    },
    close() {
      try {
        writeAt(fd, header(bytes), 0)
        fs.fdatasyncSync(fd)
        return bytes / bytesPerSecond
      } finally {
        fs.closeSync(fd)
      }
    },
  }
}

function pulseCapture(write, notify) {
  const sink = process.env.PULSE_SINK
  const devices = [
    process.env.PULSE_SOURCE || '@DEFAULT_SOURCE@',
    sink ? sink + '.monitor' : '@DEFAULT_MONITOR@',
  ]
  const labels = ['Microphone', 'System audio']
  const queues = [Buffer.alloc(0), Buffer.alloc(0)]
  const children = []
  let stopped = false
  let paused = false

  function flush(final = false) {
    const [left, right] = queues
    const shorter = Math.min(left.length, right.length)
    const longer = Math.max(left.length, right.length)
    const maxSkewBytes = rate * 2 * 0.5
    const count = final ? longer : Math.max(shorter, longer - maxSkewBytes)
    if (count < 2) return
    const size = count - (count % 2)
    const pcm = Buffer.alloc(size * 2)
    for (let i = 0; i < size; i += 2) {
      if (i + 1 < left.length) pcm.writeInt16LE(left.readInt16LE(i), i * 2)
      if (i + 1 < right.length) pcm.writeInt16LE(right.readInt16LE(i), i * 2 + 2)
    }
    queues[0] = left.subarray(size)
    queues[1] = right.subarray(size)
    write(pcm)
  }

  const ready = devices.map(
    (device, index) =>
      new Promise((resolve, reject) => {
        const child = spawn(
          'parec',
          [
            '--raw',
            '--format=s16le',
            '--channels=1',
            '--rate=' + rate,
            '--latency-msec=50',
            '--client-name=Meetclerk',
            '--device=' + device,
          ],
          { stdio: ['ignore', 'pipe', 'ignore'] },
        )
        children.push(child)
        const timeout = setTimeout(() => reject(new Error(labels[index] + ' timed out.')), 5000)
        child.stdout.on('data', (data) => {
          clearTimeout(timeout)
          resolve()
          if (paused || stopped) return
          queues[index] = Buffer.concat([queues[index], data])
          flush()
        })
        child.once('error', (error) =>
          reject(
            error.code === 'ENOENT'
              ? new Error('Install parec from PulseAudio utilities to record on Linux.')
              : error,
          ),
        )
        child.once('close', () => {
          clearTimeout(timeout)
          const warning = labels[index] + ' disconnected. Check your sound settings.'
          reject(new Error(warning))
          if (!stopped) notify({ warning })
        })
      }),
  )
  return {
    ready: Promise.all(ready),
    pause(value) {
      paused = value
      if (paused) flush(true)
    },
    stop() {
      stopped = true
      for (const child of children) child.kill()
      flush(true)
    },
  }
}

function installCapture({ ipcMain, session, desktopCapturer, getPath }) {
  let active
  const linux = process.platform === 'linux'
  if (!linux) {
    session.setDisplayMediaRequestHandler(async (request, callback) => {
      if (!active || active.owner.mainFrame !== request.frame || !request.audioRequested)
        return callback(null)
      const screens = await desktopCapturer
        .getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
        .catch(() => [])
      if (!screens.length || active?.owner.mainFrame !== request.frame) return callback(null)
      callback({ video: screens[0], audio: 'loopback' })
    })
  }

  function stop() {
    const recording = active
    if (!recording) return 0
    active = undefined
    recording.owner.off('destroyed', stop)
    recording.owner.off('render-process-gone', stop)
    recording.pulse?.stop()
    return recording.writer.close()
  }

  ipcMain.handle('capture:start', async ({ sender }) => {
    const path = getPath()
    if (active || !path) throw new Error('No available recording destination.')
    const notify = (event) => {
      if (!sender.isDestroyed()) sender.send('capture:event', event)
    }
    const writer = wavWriter(path, notify)
    const recording = { owner: sender, writer, paused: false }
    active = recording
    sender.once('destroyed', stop)
    sender.once('render-process-gone', stop)
    recording.write = (data) => {
      if (recording.failed) return
      try {
        writer.write(data)
      } catch (error) {
        recording.failed = true
        notify({ warning: 'Audio stopped saving. ' + error.message })
      }
    }
    if (linux) {
      try {
        recording.pulse = pulseCapture(recording.write, notify)
        await recording.pulse.ready
      } catch (error) {
        if (active === recording) stop()
        throw error
      }
    }
  })
  ipcMain.on('capture:write', ({ sender }, pcm) => {
    if (linux || active?.owner !== sender || active.paused) return
    if (
      pcm instanceof ArrayBuffer &&
      pcm.byteLength <= bytesPerSecond &&
      pcm.byteLength % frameBytes === 0
    ) {
      active.write(Buffer.from(pcm))
    }
  })
  ipcMain.on('capture:pause', ({ sender }, paused) => {
    if (active?.owner !== sender) return
    active.paused = Boolean(paused)
    active.pulse?.pause(active.paused)
  })
  ipcMain.handle('capture:stop', ({ sender }) => {
    if (active?.owner === sender) return stop()
    return 0
  })
  return stop
}

module.exports = { installCapture, recover }
