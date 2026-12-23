// Render a pair of ribbons once at build-authoring time. No canvas or WebGL at runtime.
import { execFileSync } from 'node:child_process'
const w = 3200,
  h = 1320
const rgb = Buffer.alloc(w * h * 3)
const exp = (n: number) => Math.exp(-n * n)
let seed = 8433
function random() {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
for (let x = 0; x < w; x++) {
  const u = x / w
  const lines = new Float32Array(h)
  const ridge = (t: number) =>
    0.44 +
    0.17 * Math.sin(10 * u - 1.6 + t * 0.9) +
    0.064 * Math.cos(18 * u + t * 4) +
    0.04 * Math.sin(t * 5 + u * 5)
  for (let i = 0; i < 176; i++) {
    const t = i / 175
    const center = h * (ridge(t) + t * 0.16)
    const power = (0.24 + 0.6 * exp((t - 0.18) * 8)) * (0.85 + 0.15 * Math.sin(t * 86))
    for (let y = Math.max(0, Math.floor(center - 36)); y < Math.min(h, center + 36); y++) {
      const d = y - center
      lines[y] += power * (exp(d / 1.1) + 0.022 * exp(d / 14))
    }
  }
  for (let y = 0; y < h; y++) {
    const v = y / h
    const haze = 0.58 * exp((v - ridge(0.18)) * 6) + 0.52 * exp((v - 0.52) * 3.4)
    const a = lines[y]
    const b = exp((v - 0.52) * 4)
    const noise = (random() - 0.5) * 8 * b + (random() > 0.9993 ? random() * 140 * b : 0)
    const tint = 0.5 + 0.5 * Math.cos(u * 8 + v * 3)
    const idx = 3 * (y * w + x)
    const power = [
      (34 + 32 * tint) * haze + (123 + 45 * tint) * a,
      24 * haze + 101 * a,
      101 * haze + 230 * a,
    ]
    for (let c = 0; c < 3; c++)
      rgb[idx + c] = Math.max(0, Math.min(255, [9, 8, 14][c] + power[c] + noise))
  }
}
for (const width of [1200, 2560])
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-s',
      w + 'x' + h,
      '-i',
      '-',
      '-vf',
      'scale=' + width + ':-2',
      '-q:v',
      '91',
      'public/media/wave-' + width + '.webp',
    ],
    { input: rgb },
  )
