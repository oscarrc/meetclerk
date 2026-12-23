import { Fragment } from 'react'
import { ArrowRight, AudioLines, ChevronRight, LockKeyhole, Play } from 'lucide-react'
import { Button } from '../../components/Button'
import { date, time, day, duration } from '../../shared/format'
import type { Meeting } from '../../shared/types'
import type { Page } from './useLibraryNavigation'

interface RecordingListProps {
  rows: Meeting[]
  page: Page
  now: number
  show: (id: string) => void
  viewAll: () => void
}

export function RecordingList({ rows, page, now, show, viewAll }: RecordingListProps) {
  const today = page === 'Today'
  return (
    <section>
      {page !== 'Timeline' && (
        <div className="line heading">
          <h3 className="grow">{today ? 'Recent recordings' : 'Recordings'}</h3>
          {today && (
            <Button variant="ghost" endContent={<ArrowRight size={15} />} onClick={viewAll}>
              View all
            </Button>
          )}
        </div>
      )}
      {!rows.length && (
        <div className="empty line">
          <AudioLines size={24} />
          <div>
            <strong>No recordings yet</strong>
            <p>Press Record to capture your microphone and system audio.</p>
          </div>
        </div>
      )}
      {rows.slice(0, today ? 6 : undefined).map((m, i) => {
        const previous = rows[i - 1]
        return (
          <Fragment key={m.id}>
            {page === 'Timeline' && (!previous || day(previous.start) !== day(m.start)) && (
              <h3 className="group">{date(m.start)}</h3>
            )}
            <button className="line row meeting" onClick={() => show(m.id)}>
              <span className="play">
                <Play size={15} fill="currentColor" />
              </span>
              <span className="grow">
                <strong>
                  {m.title} {m.private && <LockKeyhole size={13} />}
                </strong>
                <small title={page === 'Timeline' ? m.excerpt : undefined}>
                  {page === 'Timeline' && m.excerpt
                    ? time(m.start) + ' · ' + m.excerpt
                    : (day(m.start) === day(now) ? 'Today' : date(m.start)) + ' · ' + time(m.start)}
                </small>
              </span>
              {m.status !== 'Ready' && <small>{m.status}</small>}
              <time>{duration(m.duration)}</time>
              <ChevronRight size={16} />
            </button>
          </Fragment>
        )
      })}
    </section>
  )
}
