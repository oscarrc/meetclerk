import { CalendarDays, ChevronLeft, Mic } from 'lucide-react'
import { Button } from '../../components/Button'
import { date, time } from '../../shared/format'
import type { CalendarEvent } from '../../shared/types'

interface EventDetailProps {
  event: CalendarEvent
  back: () => void
  record?: () => void
}

export function EventDetail({ event, back, record }: EventDetailProps) {
  return (
    <>
      <header className="line meeting-header">
        <Button only className="back-action" icon={ChevronLeft} onClick={back}>
          Back
        </Button>
        <div className="grow">
          <h1>{event.title}</h1>
          <p>
            {date(event.start)} ·{' '}
            {event.allDay ? 'All day' : time(event.start) + ' – ' + time(event.end)}
          </p>
        </div>
        {record && (
          <Button icon={Mic} onClick={record}>
            Record
          </Button>
        )}
      </header>
      {event.participants.length > 0 && <p className="participants">{event.participants.join(', ')}</p>}
      <section className="empty line">
        <CalendarDays size={23} />
        <div>
          <strong>No recording saved</strong>
          <p>Only the calendar details are available for this meeting.</p>
        </div>
      </section>
    </>
  )
}
