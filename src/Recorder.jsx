import React, { useEffect, useRef, useState } from 'react'
import { Pause, Play, Square, Minimize2, Maximize2 } from 'lucide-react'
import { B, call, duration } from './ui'
import { startAudio } from './audio'
const historySize = 108
function Waveforms({ feed, paused }) {
  const [samples, update] = useState(feed.current.samples)
  useEffect(() => {
    if (!paused) feed.current.draw = update
    return () => {
      feed.current.draw = null
    }
  }, [feed, paused])
  function bars(channel) {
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
        aria-label="Recent microphone and system audio levels"
      >
        <path className="system" d={bars(1)} />
        <path className="mic" d={bars(0)} />
      </svg>
    </div>
  )
}
export function useRecorder({ data, now, run, fail, onFinish }) {
  const [active, setActive] = useState(),
    feed = useRef({}),
    [showNotice, setNotice] = useState(false),
    [warning, warn] = useState(''),
    [compact, setCompact] = useState(false),
    [reminder, remind] = useState(),
    [pending, wait] = useState(false)
  const handle = useRef(),
    seen = useRef(new Map()),
    busy = !!active || pending
  useEffect(() => {
    if (!showNotice) return
    const timer = setTimeout(() => setNotice(false), 9000)
    return () => clearTimeout(timer)
  }, [showNotice])
  async function start(event, test = false) {
    if (handle.current || busy) return
    handle.current = 'starting'
    wait(true)
    warn('')
    remind()
    let m
    try {
      m = await call('begin', {
        title: test ? 'Audio test' : event?.title || 'Quick recording',
        event,
        test,
      })
      const stream = feed.current
      stream.samples = Array(historySize).fill([0, 0])
      handle.current = await startAudio((mic, system) => {
        stream.samples = [...stream.samples.slice(1), [mic, system]]
        stream.draw?.(stream.samples)
      }, warn)
      setNotice(!data.settings.hideRecordingNotice)
      setActive({ ...m, since: Date.now(), elapsed: 0 })
    } catch (e) {
      handle.current = null
      if (m) await run('finish')
      fail(e)
    } finally {
      wait(false)
    }
  }
  async function finish(quit = false) {
    if (!active || pending) return
    wait(true)
    try {
      await handle.current.stop().catch(fail)
      const id = await run('finish')
      handle.current = null
      setNotice(false)
      setCompact(false)
      setActive()
      remind()
      if (quit) {
        await call('quit')
        return
      }
      if (id) onFinish(id)
      else fail(Error('No audio captured. Check the recording devices.'))
    } catch (e) {
      fail(e)
    } finally {
      wait(false)
    }
  }
  function pause() {
    if (active.paused) {
      handle.current.resume()
      setActive({ ...active, paused: false, since: Date.now() })
      call('tray', 'Recording')
    } else {
      handle.current.pause()
      setActive({ ...active, paused: true, elapsed: active.elapsed + Date.now() - active.since })
      call('tray', 'Paused')
    }
  }
  function resize(small) {
    setCompact(small)
    call('compact', small)
  }
  useEffect(() =>
    window.meet.on((msg) => {
      if (msg === 'shortcut') start()
      if (msg === 'quit') finish(true)
    }),
  )
  useEffect(() => {
    if (reminder?.end <= now) remind()
    if (pending || reminder) return
    if (active) {
      if (active.end && now >= active.end) {
        remind('end')
        call('notify', 'Scheduled time is up. Recording continues.')
      }
      return
    }
    const e = data.calendar.events.find(
      (e) =>
        !e.allDay &&
        !data.recordedEvents.includes(e.id) &&
        e.start <= now &&
        e.end > now &&
        now >= (seen.current.get(e.id) ?? e.start) &&
        (seen.current.has(e.id) || now - e.start < 600000),
    )
    if (!e) return
    seen.current.set(e.id, Infinity)
    if (data.settings.auto.includes(e.sourceId) && !e.private) start(e)
    else {
      remind(e)
      call('notify', 'A meeting is starting. Open Meetclerk to record.')
    }
  }, [now, active, pending, reminder, data.calendar])
  const controls = (
    <>
      {active && (
        <div
          className="recorder"
          role="group"
          aria-label={active.paused ? 'Paused' : 'Recording'}
          title={active.title}
        >
          <div className="line">
            <B only icon={compact ? Maximize2 : Minimize2} onClick={() => resize(!compact)}>
              {compact ? 'Expand' : 'Compact recorder'}
            </B>
            <B only icon={active.paused ? Play : Pause} disabled={pending} onClick={pause}>
              {active.paused ? 'Resume' : 'Pause'}
            </B>
            <B only className="stop" icon={Square} disabled={pending} onClick={() => finish()}>
              Stop
            </B>
          </div>
          <Waveforms feed={feed} paused={active.paused} />
          <time>
            <i className={active.paused ? 'dot paused' : 'dot'} />
            {duration((active.elapsed + (active.paused ? 0 : Math.max(0, now - active.since))) / 1000)}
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
            <B primary size="md" onClick={() => setNotice(false)}>
              OK, got it
            </B>
            <B
              variant="secondary"
              size="md"
              onClick={() => {
                setNotice(false)
                run('configure', { hideRecordingNotice: true })
              }}
            >
              Do not ask again
            </B>
          </div>
        </div>
      )}
      {reminder === 'end' ? (
        <div className="notice line wrap">
          <strong>Scheduled end reached. Still recording.</strong>
          <B onClick={() => setActiveAndDismiss()}>Continue recording</B>
          <B onClick={() => setActiveAndDismiss(now + 600000)}>Remind me in 10 minutes</B>
          <B primary onClick={() => finish()}>
            Stop and summarize
          </B>
        </div>
      ) : (
        reminder && (
          <div className="notice line wrap">
            <strong className="grow">{reminder.title}</strong>
            <B onClick={() => remind()}>Dismiss</B>
            <B
              onClick={() => {
                seen.current.set(reminder.id, now + 120000)
                remind()
              }}
            >
              Remind me later
            </B>
            <B primary onClick={() => start(reminder)}>
              Start recording
            </B>
          </div>
        )
      )}
    </>
  )
  function setActiveAndDismiss(end) {
    setActive({ ...active, end })
    remind()
  }
  return { controls, compact, start, busy }
}
