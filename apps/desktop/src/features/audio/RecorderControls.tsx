import { useEffect, useRef, useState } from 'react'
import { Captions, Pause, Play, Square, Minimize2, Maximize2 } from 'lucide-react'
import { duration } from '../../shared/format'
import { Button } from '../../components/Button'
import type { Recorder } from './useRecorder'
import { Waveform } from './Waveform'

function LiveWaveform({ feed, paused }: { feed: Recorder['feed']; paused: boolean }) {
  const [samples, update] = useState(feed.current.samples)
  useEffect(() => {
    if (!paused) feed.current.draw = update
    return () => {
      feed.current.draw = null
    }
  }, [feed, paused])
  return <Waveform samples={samples} />
}

function LiveTranscript({ transcript }: { transcript: NonNullable<Recorder['transcript']> }) {
  const panel = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const { saved, draft, deferred } = transcript
  useEffect(() => {
    const node = panel.current
    if (node && follow.current) node.scrollTop = node.scrollHeight
  }, [transcript])
  return (
    <div
      className="live-transcript"
      ref={panel}
      role="log"
      aria-label="Live transcript"
      tabIndex={0}
      onScroll={({ currentTarget: node }) => {
        follow.current = node.scrollHeight - node.clientHeight - node.scrollTop < 28
      }}
    >
      {saved.concat(draft).map((s, i) => (
        <div key={i} className={i >= saved.length ? 'provisional' : ''}>
          <time>{duration(s.start)}</time>
          <span>
            <strong>{s.speaker}</strong> {s.text}
          </span>
        </div>
      ))}
      {deferred ? (
        <small>
          Recording continues. To transcribe after stopping, make sure Whisper is installed in Local
          models.
        </small>
      ) : !saved.length && !draft.length ? (
        <small>Listening for speech…</small>
      ) : (
        draft.length > 0 && <small>Latest words may change</small>
      )}
    </div>
  )
}

export function RecorderControls({ recorder }: { recorder: Recorder }) {
  const { active, compact, feed, pending, warning, showNotice, reminder, transcript } = recorder
  const [expanded, setExpanded] = useState(true)
  const captions = transcript && !compact
  return (
    <>
      {active && (
        <div
          className="audio-bar recorder"
          role="group"
          aria-label={active.paused ? 'Paused' : 'Recording'}
          title={active.title}
        >
          {captions && expanded && !showNotice && <LiveTranscript transcript={transcript} />}
          <div className="line">
            <Button
              only
              icon={compact ? Maximize2 : Minimize2}
              onClick={() => recorder.resize(!compact)}
            >
              {compact ? 'Expand' : 'Compact recorder'}
            </Button>
            <Button only icon={active.paused ? Play : Pause} disabled={pending} onClick={recorder.pause}>
              {active.paused ? 'Resume' : 'Pause'}
            </Button>
            <Button
              only
              className="stop"
              icon={Square}
              disabled={pending}
              onClick={() => recorder.finish()}
            >
              Stop
            </Button>
          </div>
          <LiveWaveform feed={feed} paused={active.paused} />
          {captions && (
            <Button
              only
              icon={Captions}
              aria-expanded={expanded && !showNotice}
              onClick={() => {
                if (showNotice) recorder.dismissNotice()
                setExpanded(showNotice || !expanded)
              }}
            >
              {expanded && !showNotice ? 'Hide live transcript' : 'Show live transcript'}
            </Button>
          )}
          <time>
            <i className={active.paused ? 'dot paused' : 'dot'} />
            {duration(recorder.elapsed)}
          </time>
        </div>
      )}
      {active && warning && (
        <div role="alert" className="source-warning">
          {warning}
        </div>
      )}
      {active && showNotice && (
        <div className="toast recording-notice" role="status">
          <span>Let everyone know you’re recording.</span>
          <div className="line">
            <Button primary size="md" onClick={() => recorder.dismissNotice()}>
              OK, got it
            </Button>
            <Button variant="secondary" size="md" onClick={() => recorder.dismissNotice(true)}>
              Do not ask again
            </Button>
          </div>
        </div>
      )}
      {reminder === 'end' ? (
        <div className="notice line wrap">
          <strong>Scheduled end reached. Still recording.</strong>
          <Button onClick={() => recorder.dismissReminder()}>Continue recording</Button>
          <Button onClick={() => recorder.snoozeReminder()}>Remind me in 10 minutes</Button>
          <Button primary onClick={() => recorder.finish()}>
            Stop and summarize
          </Button>
        </div>
      ) : (
        reminder && (
          <div className="notice line wrap">
            <strong className="grow">{reminder.title}</strong>
            <Button onClick={() => recorder.dismissReminder()}>Dismiss</Button>
            <Button onClick={recorder.snoozeReminder}>Remind me later</Button>
            <Button primary onClick={() => recorder.start(reminder)}>
              Start recording
            </Button>
          </div>
        )
      )}
    </>
  )
}
