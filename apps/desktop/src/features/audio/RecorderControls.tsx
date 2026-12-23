import { useEffect, useState } from 'react'
import { Pause, Play, Square, Minimize2, Maximize2 } from 'lucide-react'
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

export function RecorderControls({ recorder }: { recorder: Recorder }) {
  const { active, compact, feed, pending, warning, showNotice, reminder } = recorder
  return (
    <>
      {active && (
        <div
          className="audio-bar recorder"
          role="group"
          aria-label={active.paused ? 'Paused' : 'Recording'}
          title={active.title}
        >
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
