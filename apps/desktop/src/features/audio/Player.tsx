import { useEffect, useState, type CSSProperties, type RefObject } from 'react'
import type { Meeting, PlaybackAction, PlayerCommand, Result } from '../../shared/types'
import { RotateCcw, RotateCw, Pause, Play } from 'lucide-react'
import { call } from '../../shared/bridge'
import { duration } from '../../shared/format'
import { Button } from '../../components/Button'
import { Waveform } from './Waveform'

interface PlayerProps {
  meeting: Meeting
  player: RefObject<PlayerCommand | null>
  position?: number
}

// Keep native calls in order across navigation, including the previous view's stop.
let pending: Promise<unknown> = Promise.resolve()
function playback(id: string, command: PlaybackAction | 'stop', seconds?: number) {
  const request = pending.then(() => call('playback', id, command, seconds))
  pending = request.catch(() => {})
  return request
}

export function Player({ meeting, player, position }: PlayerProps) {
  const [track, setTrack] = useState<Result<'play'>>()
  const [error, setError] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(position ?? 0)
  const { id, duration: length } = meeting
  useEffect(() => {
    let closed = false
    let revision = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    function fail() {
      if (closed) return
      clearTimeout(timer)
      setError(true)
      playback(id, 'stop')
    }
    call('play', id)
      .then((result) => {
        if (!closed) setTrack(result)
      })
      .catch(fail)

    const command: PlayerCommand = async (action, seconds) => {
      clearTimeout(timer)
      const request = ++revision
      try {
        const state = await playback(id, action, seconds)
        if (closed || request !== revision) return
        if (!state) return fail()
        setPlaying(state.playing)
        if (state.current != null) setCurrent(state.current)
        if (state.playing) timer = setTimeout(() => command('status'), 100)
      } catch {
        if (request === revision) fail()
      }
    }
    player.current = command
    return () => {
      closed = true
      clearTimeout(timer)
      player.current = null
      playback(id, 'stop')
    }
  }, [id, player])
  function seek(seconds: number) {
    const t = Math.max(0, Math.min(length, seconds))
    setCurrent(t)
    if (playing) player.current?.('seek', t)
  }
  function toggle() {
    if (playing) player.current?.('pause')
    else player.current?.('play', current)
  }
  if (error)
    return (
      <p role="alert">This recording could not be played. Check that the audio file is available.</p>
    )
  if (!track) return <p>Loading audio…</p>
  const progress: CSSProperties & { '--progress': string } = {
    '--progress': (100 * current) / (length || 1) + '%',
  }
  return (
    <div className="audio-bar player" role="group" aria-label="Recording playback">
      <div className="line">
        <Button only icon={RotateCcw} onClick={() => seek(current - 10)}>
          Back 10 seconds
        </Button>
        <Button only primary icon={playing ? Pause : Play} onClick={toggle}>
          {playing ? 'Pause playback' : 'Play recording'}
        </Button>
        <Button only icon={RotateCw} onClick={() => seek(current + 10)}>
          Forward 10 seconds
        </Button>
      </div>
      <div className="scrubber" style={progress}>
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
  )
}
