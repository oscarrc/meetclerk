import { useEffect, useMemo, useState, type RefObject } from 'react'
import { Mic } from 'lucide-react'
import { ExpandingButton } from '../../components/ExpandingButton'
import { date, day } from '../../shared/format'
import type { AppState, Run, Fail } from '../../shared/types'
import { RecorderControls } from '../audio/RecorderControls'
import { useRecorder } from '../audio/useRecorder'
import { MeetingDetail } from '../meetings/MeetingDetail'
import { Preferences } from '../settings/Preferences'
import { Agenda } from './Agenda'
import { EventDetail } from './EventDetail'
import { indexMeetings } from './history'
import { LibrarySidebar } from './LibrarySidebar'
import { Month } from './Month'
import { RecordingList } from './RecordingList'
import { TimelineRail } from './TimelineRail'
import { useLibraryNavigation } from './useLibraryNavigation'
import { useAppUpdate } from './useAppUpdate'

interface LibraryProps {
  data: AppState
  run: Run
  fail: Fail
  test: RefObject<boolean>
  error: string
  clearError: () => void
}

export function Library({ data, run, fail, test, error, clearError }: LibraryProps) {
  const { calendar, meetings } = data

  const navigation = useLibraryNavigation()
  const { settings, setSettings, page, detail, main, go, show, back } = navigation
  const [selected, select] = useState(new Date())
  const [now, tick] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const rec = useRecorder({
    data,
    now,
    run,
    fail,
    onFinish: (id) => {
      setSettings(null)
      go('Today')
      show(id)
    },
  })
  useEffect(() => {
    if (test.current) {
      test.current = false
      rec.start(null, true)
    }
  }, [])
  const current = meetings.find((m) => m.id === detail?.id)
  const event = detail && !current && calendar.events.find((e) => e.id === detail.id)
  const today = page === 'Today',
    month = page === 'Calendar'
  const { linked, saved, history } = useMemo(
    () => indexMeetings(meetings, calendar.events),
    [meetings, calendar.events],
  )
  const selectedDay = day(month ? selected : now)
  const dayEvents = useMemo(
    () => calendar.events.filter((e) => day(e.start) === selectedDay),
    [calendar.events, selectedDay],
  )
  const events = month ? dayEvents : dayEvents.filter((e) => e.end > now)
  const rows = month
    ? saved.filter((m) => day(m.start) === selectedDay && !dayEvents.some((e) => e.id === m.eventId))
    : history.filter((item) => 'status' in item || item.end <= now)

  const controls = <RecorderControls recorder={rec} />
  const update = useAppUpdate(
    rec.busy ? 'Finish recording first'
      : detail ? 'Close the meeting first'
      : settings ? 'Close settings first'
      : data.models.some((m) => m.progress != null) ? 'Waiting for models'
      : meetings.some((m) => m.status === 'Processing') ? 'Waiting for processing'
      : '',
    fail,
  )
  if (rec.compact) return controls
  return (
    <div className="shell">
      {settings && (
        <Preferences
          data={data}
          run={run}
          initial={settings}
          close={() => setSettings(null)}
          test={() => {
            setSettings(null)
            rec.start(null, true)
          }}
          busy={rec.busy}
          error={error}
          clearError={clearError}
        />
      )}

      <LibrarySidebar
        navigation={navigation}
        active={current || event ? undefined : page}
        meetings={meetings}
        models={data.models}
        update={update}
        embedder={data.settings.embedder}
      />
      <main ref={main}>
        {!current && !event && page === 'Timeline' && rows.length > 1 && <TimelineRail rows={rows} />}
        <div className="content">
          {controls}
          {current && detail ? (
            <MeetingDetail
              key={detail.key}
              meeting={current}
              run={run}
              back={back}
              position={detail.position}
              recording={rec.busy}
            />
          ) : event ? (
            <EventDetail
              event={event}
              back={back}
              record={event.end > now && !rec.busy ? () => rec.start(event) : undefined}
            />
          ) : (
            <>
              <header className="line">
                <div className="grow">
                  <h1>{page}</h1>
                  {today && <p>{date(now)}</p>}
                </div>
                {!rec.busy && <ExpandingButton glyph={Mic} label="Record" onClick={() => rec.start()} />}
              </header>
              {month && (
                <Month selected={selected} select={select} items={[...meetings, ...calendar.events]} />
              )}

              {(today || month) && (
                <Agenda
                  events={events}
                  linked={linked}
                  now={now}
                  show={show}
                  connected={calendar.sources.length > 0}
                  selected={month ? selected : undefined}
                  connect={() => setSettings('Calendars')}
                  recorder={rec}
                />
              )}
              {(!month || rows.length > 0) && (
                <RecordingList
                  rows={rows}
                  page={page}
                  now={now}
                  show={show}
                  viewAll={() => go('Timeline')}
                />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  )
}
