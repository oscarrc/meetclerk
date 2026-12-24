import { CalendarDays, CalendarPlus, ChevronRight, Mic } from 'lucide-react'
import { Button } from '../../components/Button'
import { date, duration, time } from '../../shared/format'
import type { CalendarEvent, Meeting } from '../../shared/types'
import type { Recorder } from '../audio/useRecorder'

interface AgendaProps {
  events: CalendarEvent[]
  linked: Map<string, Meeting[]>
  now: number
  show: (id: string) => void
  connected: boolean
  selected?: Date
  connect: () => void
  recorder: Pick<Recorder, 'start' | 'busy'>
}

export function Agenda({
  events,
  linked,
  now,
  show,
  connected,
  selected,
  connect,
  recorder,
}: AgendaProps) {
  return (
    <section>
      <div className="line heading">
        <h3 className="grow">{selected ? date(selected) : 'Up next'}</h3>
        <Button variant="ghost" icon={CalendarPlus} onClick={connect}>
          Connect calendar
        </Button>
      </div>
      {events.length ? (
        events.flatMap((e) => {
          const recordings = linked.get(e.id)
          const when = e.allDay ? 'All day' : time(e.start)
          if (selected && (e.end <= now || recordings)) {
            return (recordings ?? [e]).map((item) => (
              <button key={item.id} className="row line meeting" onClick={() => show(item.id)}>
                <time>{when}</time>
                <span className="grow">
                  <strong>{e.title}</strong>
                  <small>
                    {'status' in item
                      ? item.title !== e.title
                        ? item.title
                        : item.excerpt || item.status
                      : 'No recording'}
                  </small>
                </span>
                {'status' in item && <time>{duration(item.duration)}</time>}
                <ChevronRight size={16} />
              </button>
            ))
          }
          return (
            <div className="row line" key={e.id}>
              <time>{when}</time>
              <button className="grow meeting" onClick={() => show(recordings?.[0]?.id ?? e.id)}>
                <strong>{e.title}</strong>
                <small>
                  {e.allDay
                    ? 'Calendar event'
                    : Math.ceil((e.end - e.start) / 60000) + ' min · Ends ' + time(e.end)}
                </small>
              </button>
              <Button icon={Mic} disabled={recorder.busy} onClick={() => recorder.start(e)}>
                Record
              </Button>
            </div>
          )
        })
      ) : (
        <div className="empty line">
          <CalendarDays size={23} />
          <div>
            <strong>
              {connected
                ? selected
                  ? 'No events scheduled'
                  : 'No more calls scheduled'
                : 'See your meetings here'}
            </strong>
            <p>
              {connected
                ? 'Start an unscheduled recording whenever you need.'
                : 'Connect a calendar or import an iCalendar file.'}
            </p>
          </div>
        </div>
      )}
    </section>
  )
}
