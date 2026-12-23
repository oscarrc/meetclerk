const fs = require('node:fs/promises')

async function waveform(path) {
  const file = await fs.open(path, 'r')
  try {
    const frames = Math.max(0, Math.floor(((await file.stat()).size - 44) / 4))
    const points = []
    const buffer = Buffer.alloc(16000)
    for (let i = 0; i < 108; i++) {
      const first = Math.floor((frames * i) / 108)
      const end = Math.floor((frames * (i + 1)) / 108)
      // Sample at most a quarter second per column, even on multi-hour calls.
      const size = Math.min(buffer.length, (end - first) * 4)
      const offset = first * 4 + Math.floor(((end - first) * 4 - size) / 8) * 4
      const { bytesRead } = await file.read(buffer, 0, size, 44 + offset)
      let mic = 0,
        system = 0
      for (let j = 0; j + 3 < bytesRead; j += 4) {
        mic = Math.max(mic, Math.abs(buffer.readInt16LE(j)))
        system = Math.max(system, Math.abs(buffer.readInt16LE(j + 2)))
      }
      points.push([Math.sqrt(mic / 32768), Math.sqrt(system / 32768)])
    }
    return points
  } finally {
    await file.close()
  }
}
module.exports = { waveform }
