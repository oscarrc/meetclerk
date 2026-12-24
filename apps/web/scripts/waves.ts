import { writeFileSync } from 'node:fs'

// Match the 110 rounded bars in the desktop onboarding Wave.
const bars = Array.from({ length: 110 }, (_, i) => {
  const height = 2 + Math.abs(Math.sin(i * 0.091) ** 2 * Math.sin(i * 0.034) * Math.cos(i * 0.41)) * 48
  return `M${2 + i * 4} ${(59 - height).toFixed(2)}v${(2 * height).toFixed(2)}`
})
writeFileSync(
  'public/media/wave.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 118" preserveAspectRatio="none"><path d="${bars.join('')}" stroke="#b397ec" stroke-width="2.1" stroke-linecap="round"/></svg>\n`,
)
