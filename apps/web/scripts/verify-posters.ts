import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
function pixels(file: string) {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      'public/media/' + file,
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      '-',
    ],
    { maxBuffer: 10_000_000 },
  )
}
for (const width of [1150, 1840]) {
  assert(
    pixels('tour-' + width + '.mp4').equals(pixels('today-' + width + '.webp')),
    'Poster mismatch at ' + width,
  )
}
