import { useEffect, useRef, useState } from 'react'
import { call, onUpdate } from '../../shared/bridge'
import type { AppState, CalendarEvent, Fail, Result, Run, Segment, WaveSample } from '../../shared/types'
import { startAudio } from './audio'

interface Feed {
  samples: WaveSample[]
  draw: ((samples: WaveSample[]) => void) | null
}

interface Transcript {
  saved: Segment[]
  draft: Segment[]
  deferred?: boolean
}

interface Recording {
  title: string
  end?: number
  paused: boolean
  elapsed: number
  since: number
}

interface RecorderOptions {
  data: AppState
  now: number
  run: Run
  fail: Fail
  onFinish: (id: string) => void
}

const historySize = 108

export function useRecorder({ data, now, run, fail, onFinish }: RecorderOptions) {
  const [active, setActive] = useState<Recording>(),
    [transcript, setTranscript] = useState<Transcript>(),
    feed = useRef<Feed>({ samples: [], draw: null }),
    [showNotice, setNotice] = useState(false),
    [warning, warn] = useState(''),
    [compact, setCompact] = useState(false),
    [reminder, remind] = useState<CalendarEvent | 'end'>(),
    [pending, wait] = useState(false)
  const handle = useRef<Awaited<ReturnType<typeof startAudio>> | 'starting' | null>(null),
    seen = useRef(new Map<string, number>()),
    busy = !!active || pending
  useEffect(() => {
    if (!busy) return
    const preventReload = (e: KeyboardEvent) => {
      if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) e.preventDefault()
    }
    window.addEventListener('keydown', preventReload, true)
    return () => window.removeEventListener('keydown', preventReload, true)
  }, [busy])
  useEffect(() => {
    if (!showNotice) return
    const timer = setTimeout(() => setNotice(false), 9000)
    return () => clearTimeout(timer)
  }, [showNotice])
  async function start(event?: CalendarEvent | null, test = false) {
    if (handle.current || busy) return
    handle.current = 'starting'
    wait(true)
    warn('')
    remind(undefined)
    let m: Result<'begin'> | undefined
    try {
      m = await call('begin', {
        title: test ? 'Audio test' : event?.title || 'Quick recording',
        event,
        test,
      })
      const stream = feed.current
      stream.samples = Array<WaveSample>(historySize).fill([0, 0])
      setTranscript(
        !test && data.settings.liveTranscription !== false ? { saved: [], draft: [] } : undefined,
      )
      handle.current = await startAudio(
        m.id,
        (update) => {
          setTranscript((previous) => {
            if (!previous) return
            if ('deferred' in update) return { ...previous, deferred: true, draft: [] }
            return update.committed
              ? { saved: previous.saved.concat(update.segments), draft: [] }
              : { ...previous, draft: update.segments }
          })
        },
        (mic, system) => {
          stream.samples = [...stream.samples.slice(1), [mic, system]]
          stream.draw?.(stream.samples)
        },
        warn,
      )
      setNotice(!data.settings.hideRecordingNotice)
      setActive({ title: m.title, end: m.end, since: Date.now(), elapsed: 0, paused: false })
    } catch (e) {
      handle.current = null
      setTranscript(undefined)
      if (m) await run('finish')
      fail(e)
    } finally {
      wait(false)
    }
  }
  async function finish(quit = false) {
    if (!active || pending || !handle.current || handle.current === 'starting') return
    wait(true)
    try {
      await handle.current.stop().catch(fail)
      const id = await run('finish')
      handle.current = null
      setNotice(false)
      setCompact(false)
      setActive(undefined)
      setTranscript(undefined)
      remind(undefined)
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
    if (!active || !handle.current || handle.current === 'starting') return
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
  function resize(small: boolean) {
    setCompact(small)
    call('compact', small)
  }
  useEffect(() =>
    onUpdate((msg) => {
      if (msg === 'shortcut') start()
      if (msg === 'quit') finish(true)
    }),
  )
  useEffect(() => {
    if (reminder && reminder !== 'end' && reminder.end <= now) remind(undefined)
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

  function dismissNotice(permanent = false) {
    setNotice(false)
    if (permanent) void run('configure', { hideRecordingNotice: true })
  }

  function dismissReminder() {
    if (reminder === 'end' && active) setActive({ ...active, end: undefined })
    remind(undefined)
  }

  function snoozeReminder() {
    if (reminder === 'end') {
      if (active) setActive({ ...active, end: now + 600000 })
    } else if (reminder) {
      seen.current.set(reminder.id, now + 120000)
    }
    remind(undefined)
  }

  const elapsed = active
    ? (active.elapsed + (active.paused ? 0 : Math.max(0, now - active.since))) / 1000
    : 0
  return {
    active,
    busy,
    compact,
    elapsed,
    feed,
    pending,
    reminder,
    showNotice,
    transcript,
    warning,
    dismissNotice,
    dismissReminder,
    finish,
    pause,
    resize,
    snoozeReminder,
    start,
  }
}

export type Recorder = ReturnType<typeof useRecorder>
