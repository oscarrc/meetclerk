import { CalendarDays, CalendarPlus, Mic } from 'lucide-react'
import { Button } from '../../components/Button'
import { date, time } from '../../shared/format'
import type { CalendarEvent } from '../../shared/types'
import type { Recorder } from '../audio/useRecorder'

interface AgendaProps {
  events: CalendarEvent[]
  connected: boolean
  selected?: Date
  connect: () => void
  recorder: Pick<Recorder, 'start' | 'busy'>
}

export function Agenda({ events, connected, selected, connect, recorder }: AgendaProps) {
  return (
    <section>
      <div className="line heading">
        <h3 className="grow">{selected ? date(selected) : 'Up next'}</h3>
        <Button variant="ghost" icon={CalendarPlus} onClick={connect}>
          Connect calendar
        </Button>
      </div>
      {events.length ? (
        events.map((e) => (
          <div className="row line" key={e.id}>
            <time>{e.allDay ? 'All day' : time(e.start)}</time>
            <div className="grow">
              <strong>{e.title}</strong>
              <small>
                {e.allDay
                  ? 'Calendar event'
                  : Math.ceil((e.end - e.start) / 60000) + ' min · Ends ' + time(e.end)}
              </small>
            </div>
            <Button icon={Mic} disabled={recorder.busy} onClick={() => recorder.start(e)}>
              Record
            </Button>
          </div>
        ))
      ) : (
        <div className="empty line">
          <CalendarDays size={23} />
          <div>
            <strong>{connected ? 'No more calls scheduled' : 'See your meetings here'}</strong>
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
