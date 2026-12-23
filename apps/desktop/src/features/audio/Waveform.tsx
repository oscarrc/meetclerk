import type { WaveSample } from '../../shared/types'

export function Waveform({ samples }: { samples: WaveSample[] }) {
  function bars(channel: 0 | 1) {
    return samples
      .map((pair, i) => {
        const amplitude = Math.max(0.7, Math.min(37, pair[channel] ** 1.25 * 37))
        return 'M' + (i * 5 + 2 + channel) + ' ' + (40 - amplitude) + 'v' + 2 * amplitude
      })
      .join(' ')
  }
  return (
    <div className="signals" title="Blue: microphone · Purple: system audio">
      <svg
        viewBox="0 0 540 80"
        preserveAspectRatio="none"
        role="img"
        aria-label="Microphone and system audio levels"
      >
        <path className="system" d={bars(1)} />
        <path className="mic" d={bars(0)} />
      </svg>
    </div>
  )
}
