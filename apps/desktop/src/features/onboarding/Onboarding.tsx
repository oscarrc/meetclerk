import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ShieldCheck, Mic, Trash2 } from 'lucide-react'
import { Button } from '../../components/Button'
import { Logo, Wave } from '../../components/Brand'
import { downloadSize } from '../../shared/format'
import type { AppState, Run } from '../../shared/types'
import { Models } from '../models/Models'
import { CalendarConnection, useCalendarForm } from '../settings/CalendarsPanel'

interface OnboardingProps {
  data: AppState
  run: Run
  requestTest: () => void
}
export function Onboarding({ data, run, requestTest }: OnboardingProps) {
  const [calendar, setCalendar] = useState(false)
  const form = useCalendarForm(run)
  const heading = useRef<HTMLHeadingElement>(null)
  const sources = data.calendar.sources
  const downloads = data.models.filter(
    (m) =>
      (m.kind === 'detector' || (m.kind !== 'speaker' && m.id === data.settings[m.kind])) &&
      !m.installed &&
      m.progress == null,
  )
  const bytes = downloads.reduce((total, m) => total + (m.bytes ?? 0), 0)

  useEffect(() => {
    heading.current?.focus()
  }, [calendar])

  function next(install: boolean) {
    if (install) {
      for (const model of downloads) void run('download', model.id)
    } else if (downloads.some((m) => m.kind === 'embedder')) {
      void run('configure', { embedder: 'keyword' })
    }
    setCalendar(true)
  }

  async function finish(check = false) {
    if (check) requestTest()
    await run('configure', { onboarded: true })
  }
  return (
    <div className="setup">
      <div className="cover">
        <Logo />
        <div>
          <Wave />
          <h1>
            Your meetings,
            <br />
            on your device.
          </h1>
          <p>Record both sides of a call. Find a decision in the transcript and play it back.</p>
        </div>
        <div className="line">
          <ShieldCheck size={18} />
          No bot joins your calls.
        </div>
      </div>
      <div className="choices">
        <div className="setup-step">
          <small>Step {calendar ? 2 : 1} of 2</small>
          <span aria-hidden="true" className={calendar ? 'complete' : ''} />
        </div>
        <h2 tabIndex={-1} ref={heading}>
          {calendar ? 'Connect a calendar' : 'Choose your local models'}
        </h2>
        {!calendar ? (
          <>
            <p>
              Recording and keyword search work right away. Download models for transcription, summaries
              and semantic search.
            </p>
            <Models data={data} run={run} setup />
            <Button
              primary
              width="100%"
              endContent={<ArrowRight size={17} />}
              onClick={() => next(true)}
            >
              {bytes ? 'Download ' + downloadSize(bytes) + ' and continue' : 'Continue'}
            </Button>
            {bytes > 0 && (
              <Button variant="ghost" onClick={() => next(false)}>
                Continue without downloads
              </Button>
            )}
            <small>Models download from Hugging Face. You can record while they download.</small>
          </>
        ) : (
          <>
            <p>
              See upcoming meetings and start recording from an event. Automatic recording is off by
              default.
            </p>
            {data.models.some((m) => m.progress != null) && (
              <small>Downloading models in the background…</small>
            )}
            {sources.length ? (
              <div className="setup-calendar" role="status">
                {sources.map((source) => (
                  <div className="line" key={source.id}>
                    <Check size={18} />
                    <div className="grow">
                      <strong>{source.name}</strong>
                      <p>
                        {source.error ||
                          (source.temporary
                            ? 'Connected for this session only. System keyring unavailable.'
                            : 'Connected')}
                      </p>
                    </div>
                    <Button only icon={Trash2} onClick={() => run('removeSource', source.id)}>
                      Disconnect
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <CalendarConnection form={form} setup />
            )}
            <Button
              primary
              width="100%"
              disabled={form.waiting}
              endContent={<ArrowRight size={17} />}
              onClick={() => finish()}
            >
              {sources.length ? 'Open Meetclerk' : 'Skip calendar and finish'}
            </Button>
            <Button icon={Mic} variant="ghost" disabled={form.waiting} onClick={() => finish(true)}>
              Finish with a private audio test
            </Button>
            <Button
              icon={ArrowLeft}
              variant="ghost"
              disabled={form.waiting}
              onClick={() => setCalendar(false)}
            >
              Back to models
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
