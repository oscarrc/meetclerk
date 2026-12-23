import React, { useEffect, useState } from 'react'
import { RotateCcw, RotateCw, Pause, Play } from 'lucide-react'
import { B, call, duration } from './ui'
import { Waveform } from './Waveform'

export function Player({ meeting, player, position }) {
  const [track, setTrack] = useState()
  const [error, setError] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(position ?? 0)
  const length = meeting.duration
  useEffect(() => {
    let closed = false
    call('play', meeting.id)
      .then((result) => {
        if (!closed) setTrack(result)
      })
      .catch(() => {
        if (!closed) setError(true)
      })
    return () => {
      closed = true
    }
  }, [meeting.id])
  function seek(seconds) {
    const t = Math.max(0, Math.min(length, seconds))
    player.current.currentTime = t
    setCurrent(t)
  }
  function toggle() {
    const audio = player.current
    if (audio.paused)
      audio.play().catch((e) => {
        if (e.name !== 'AbortError') setError(true)
      })
    else audio.pause()
  }
  if (error)
    return (
      <p role="alert">This recording could not be played. Check that the audio file is available.</p>
    )
  if (!track) return <p>Loading audio…</p>
  return (
    <>
      <audio
        ref={player}
        src={track.url}
        onLoadedMetadata={() => seek(position ?? 0)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => setError(true)}
      />
      <div className="audio-bar player" role="group" aria-label="Recording playback">
        <div className="line">
          <B only icon={RotateCcw} onClick={() => seek(current - 10)}>
            Back 10 seconds
          </B>
          <B only primary icon={playing ? Pause : Play} onClick={toggle}>
            {playing ? 'Pause playback' : 'Play recording'}
          </B>
          <B only icon={RotateCw} onClick={() => seek(current + 10)}>
            Forward 10 seconds
          </B>
        </div>
        <div className="scrubber" style={{ '--progress': (100 * current) / (length || 1) + '%' }}>
          <Waveform samples={track.samples} />
          <div className="played" aria-hidden="true">
            <Waveform samples={track.samples} />
          </div>
          <input
            type="range"
            min="0"
            max={length}
            step="0.1"
            value={current}
            aria-label="Playback position"
            aria-valuetext={duration(current) + ' of ' + duration(length)}
            onChange={(e) => seek(e.target.valueAsNumber)}
          />
        </div>
        <time>
          {duration(current)}
          <small>/ {duration(length)}</small>
        </time>
      </div>
    </>
  )
}
