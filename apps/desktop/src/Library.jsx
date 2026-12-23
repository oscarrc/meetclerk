import React, { useEffect, useRef, useState } from 'react'
import { DropdownMenu, Switch } from '@astryxdesign/core'
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  FileText,
  LockKeyhole,
  Mic,
  Play,
  Search,
  Settings2,
  SquarePen,
  Sun,
  Trash2,
} from 'lucide-react'
import { MeetingMarkdown, MarkdownEditor } from './MeetingMarkdown'
import { MeetingSearch } from './MeetingSearch'
import { TimelineRail } from './TimelineRail'
import { Player } from './Player'
import { B, Logo, date, time, day, duration } from './ui'
import { Preferences } from './Preferences'
import { useRecorder } from './Recorder'

function Month({ selected, select, items }) {
  const first = new Date(selected.getFullYear(), selected.getMonth(), 1)
  const days = new Set(items.map((m) => day(m.start)))
  function move(n) {
    select(new Date(first.getFullYear(), first.getMonth() + n, 1))
  }
  return (
    <section className="calendar-card">
      <div className="line">
        <h3 className="grow">{first.toLocaleDateString('en', { month: 'long', year: 'numeric' })}</h3>
        <B only icon={ChevronLeft} onClick={() => move(-1)}>
          Previous month
        </B>
        <B only icon={ChevronRight} onClick={() => move(1)}>
          Next month
        </B>
      </div>
      <div className="month">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
          <small key={d}>{d}</small>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const d = new Date(first)
          d.setDate(i + 1 - ((first.getDay() + 6) % 7))
          return (
            <button
              key={i}
              aria-label={date(d)}
              aria-pressed={day(selected) === day(d)}
              onClick={() => select(d)}
              className={d.getMonth() === first.getMonth() ? '' : 'outside'}
            >
              {d.getDate()}
              {days.has(day(d)) && <i />}
            </button>
          )
        })}
      </div>
    </section>
  )
}
function ExpandingButton({ glyph: Icon, label, ...props }) {
  return (
    <B primary className="expand-action" aria-label={label} {...props}>
      <span className="expand-content">
        <Icon size={17} aria-hidden="true" />
        <span>{label}</span>
      </span>
    </B>
  )
}
function DownloadMenu({ meeting, run }) {
  const options = [
    ['md', 'Full meeting', 'MD', FileText],
    ['summary', 'Summary', 'MD', FileText],
    ['txt', 'Transcript', 'TXT', FileText],
    ['notes', 'Notes', 'MD', SquarePen],
  ]
  if (meeting.audio) options.push(['wav', 'Recording', 'WAV', AudioLines])
  return (
    <DropdownMenu
      className="download-menu"
      alignment="end"
      menuWidth={230}
      renderTrigger={(props) => <ExpandingButton {...props} glyph={Download} label="Download" />}
      items={options.map(([id, label, ext, Icon]) => ({
        id,
        label,
        icon: <Icon size={16} />,
        endContent: <small>{ext}</small>,
        isDisabled:
          id === 'txt'
            ? !meeting.segments.length
            : ['summary', 'notes'].includes(id) && !meeting[id]?.trim(),
        onClick: () => run('export', meeting.id, id),
      }))}
    />
  )
}

function Detail({ m, run, back, position, recording }) {
  const [discard, ask] = useState(false)
  const player = useRef(),
    [tab, setTab] = useState('Summary'),
    [editing, setEditing] = useState(false),
    [title, setTitle] = useState(m.title),
    [confirm, setConfirm] = useState(false)
  const editor = useRef(null)
  const matched = useRef(null)
  useEffect(() => {
    if (tab === 'Transcript') matched.current?.scrollIntoView({ block: 'center' })
  }, [tab])
  function seek(t) {
    if (player.current) {
      player.current.currentTime = t
      player.current.play().catch(() => {})
    }
  }
  const field = tab.toLowerCase()
  const seekText = m.audio && !recording ? seek : undefined
  return (
    <>
      <div className="line">
        <B variant="ghost" icon={ArrowLeft} onClick={back}>
          Back
        </B>
        <span className="grow" />
        {!m.pending && <DownloadMenu meeting={m} run={run} />}
      </div>
      <section>
        <input
          className="title"
          value={title}
          aria-label="Meeting title"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            setTitle(title.trim() || m.title)
            run('edit', m.id, { title })
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.target.blur()
          }}
        />
        <p>
          {date(m.start)} · {time(m.start)} · {duration(m.duration)} · {m.status}
        </p>
        {m.participants.length > 0 && <p>{m.participants.join(', ')}</p>}
        {m.audio && !recording && (
          <Player key={String(m.pending)} meeting={m} player={player} position={position} />
        )}
        {m.error && <p role="alert">{m.error}</p>}
      </section>
      {m.pending ? (
        <section className="decision">
          <h2>{m.status === 'Processing' ? 'Preparing your notes…' : 'What would you like to keep?'}</h2>
          <p>
            {m.status === 'Processing'
              ? 'Audio will be removed once the transcript and summary are saved.'
              : 'This draft is stored temporarily on this device. Keeping only text removes the audio after processing succeeds.'}
          </p>
          <Switch
            label="Private meeting"
            value={m.private}
            onChange={(v) => run('edit', m.id, { private: v })}
          />
          {m.status !== 'Processing' &&
            (discard ? (
              <div className="line wrap">
                <strong>Delete this draft permanently?</strong>
                <B onClick={() => ask(false)}>Cancel</B>
                <B
                  variant="destructive"
                  onClick={async () => {
                    await run('resolveDraft', m.id, 'discard')
                    back()
                  }}
                >
                  Delete draft
                </B>
              </div>
            ) : (
              <div className="line wrap">
                <B primary icon={AudioLines} onClick={() => run('resolveDraft', m.id, 'audio')}>
                  Keep audio
                </B>
                <B icon={FileText} onClick={() => run('resolveDraft', m.id, 'text')}>
                  Keep text only
                </B>
                <B variant="ghost" onClick={() => ask(true)}>
                  Discard
                </B>
              </div>
            ))}
        </section>
      ) : (
        <>
          <div className="tabs">
            {['Summary', 'Transcript', 'Notes'].map((t) => (
              <button key={t} disabled={editing} aria-pressed={t === tab} onClick={() => setTab(t)}>
                {t}
              </button>
            ))}
            <span className="grow" />
            {editing ? (
              <div className="line">
                <B size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </B>
                <B
                  size="sm"
                  primary
                  onClick={async () => {
                    if (!editor.current) return
                    if (await run('edit', m.id, { [field]: editor.current.getMarkdown() }))
                      setEditing(false)
                  }}
                >
                  Save
                </B>
              </div>
            ) : (
              tab !== 'Transcript' &&
              m.status !== 'Processing' && (
                <B icon={SquarePen} variant="ghost" onClick={() => setEditing(true)}>
                  Edit
                </B>
              )
            )}
          </div>
          <article>
            {editing ? (
              <MarkdownEditor ref={editor} tab={tab} initial={m[field]} />
            ) : tab === 'Transcript' ? (
              m.segments.length ? (
                m.segments.map((s, i) => (
                  <button
                    ref={position === s.start ? matched : undefined}
                    className={position === s.start ? 'segment matched' : 'segment'}
                    key={i}
                    disabled={!m.audio || recording}
                    onClick={() => seek(s.start)}
                  >
                    <time>{duration(s.start)}</time>
                    {s.text}
                  </button>
                ))
              ) : (
                <p>No transcript yet.</p>
              )
            ) : m[field] ? (
              <MeetingMarkdown text={m[field]} seek={seekText} />
            ) : tab === 'Notes' ? (
              <p>Add notes about this conversation.</p>
            ) : (
              <p>
                {m.status === 'Processing'
                  ? 'Processing on this device…'
                  : 'No summary yet. Choose an installed model in Settings or add your own summary.'}
              </p>
            )}
          </article>
          <div className="line wrap">
            <Switch
              label="Private meeting"
              value={m.private}
              onChange={(v) => run('edit', m.id, { private: v })}
            />
            <span className="grow" />
            {m.audio && m.status !== 'Processing' && (
              <>
                <B onClick={() => run('retry', m.id)}>Reprocess</B>
                <B icon={Trash2} onClick={() => setConfirm(true)}>
                  Remove audio
                </B>
              </>
            )}
          </div>
          {confirm && (
            <div className="line wrap">
              <p>Permanently remove audio and keep the text?</p>
              <B
                variant="destructive"
                onClick={() => {
                  run('removeAudio', m.id)
                  setConfirm(false)
                }}
              >
                Remove permanently
              </B>
              <B onClick={() => setConfirm(false)}>Cancel</B>
            </div>
          )}
        </>
      )}
    </>
  )
}

export function Library({ data, run, fail, test, error, clearError }) {
  const { calendar, meetings } = data
  const [settings, setSettings] = useState(null),
    [page, setPage] = useState('Today'),
    [selected, select] = useState(new Date()),
    [detail, open] = useState(),
    [now, tick] = useState(Date.now())
  const [searching, setSearching] = useState(false)
  const main = useRef()
  const previousScroll = useRef(0)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000)
    function key(e) {
      if (e.defaultPrevented || e.target.isContentEditable || e.target.closest?.('.meeting-editor'))
        return
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        if (!settings) setSearching(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', key)
    }
  }, [settings])
  function go(next) {
    if (next === 'Settings') {
      setSettings('Recording')
      return
    }
    main.current?.scrollTo(0, 0)
    setPage(next)
    setSearching(false)
    open(null)
  }
  function show(id, position) {
    previousScroll.current = main.current?.scrollTop || 0
    main.current?.scrollTo(0, 0)
    open({ id, position, key: crypto.randomUUID() })
  }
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
  const today = page === 'Today',
    month = page === 'Calendar'
  const rows = meetings.filter(
    (m) => m.status !== 'Recording' && (!month || day(m.start) === day(selected)),
  )
  const events = calendar.events.filter((e) =>
    month ? day(e.start) === day(selected) : e.end > now && day(e.start) === day(now),
  )
  const nav = [
    ['Today', Sun],
    ['Timeline', Clock3],
    ['Calendar', CalendarDays],
    ['Settings', Settings2],
  ]
  if (rec.compact) return rec.controls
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
      <aside>
        <Logo />
        <button
          type="button"
          className="search line"
          aria-label="Search meetings"
          aria-haspopup="dialog"
          onClick={() => setSearching(true)}
        >
          <Search size={16} />
          Search
          <kbd>{window.capture.platform === 'darwin' ? '⌘' : 'Ctrl'} + K</kbd>
        </button>
        {searching && (
          <MeetingSearch meetings={meetings} show={show} close={() => setSearching(false)} />
        )}
        <nav>
          {nav.map(([name, Icon]) => (
            <button
              className="line"
              key={name}
              onClick={() => go(name)}
              aria-current={!current && page === name ? 'page' : undefined}
            >
              <Icon size={18} />
              {name}
            </button>
          ))}
        </nav>
        {data.models
          .filter((m) => m.progress != null)
          .map((m) => (
            <small key={m.id}>
              {m.name} · {Math.round(m.progress * 100)}%
            </small>
          ))}
        <div className="local line">
          <LockKeyhole size={15} />
          Stored locally
        </div>
      </aside>
      <main ref={main}>
        {!current && page === 'Timeline' && rows.length > 1 && <TimelineRail rows={rows} />}
        <div className="content">
          {rec.controls}
          {current ? (
            <Detail
              key={detail.key}
              m={current}
              run={run}
              back={() => {
                open(null)
                requestAnimationFrame(() => main.current?.scrollTo(0, previousScroll.current))
              }}
              position={detail.position}
              recording={rec.busy}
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
                <section>
                  <div className="line heading">
                    <h3 className="grow">{month ? date(selected) : 'Up next'}</h3>
                    <B variant="ghost" icon={CalendarPlus} onClick={() => setSettings('Calendars')}>
                      Connect calendar
                    </B>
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
                        <B icon={Mic} disabled={rec.busy} onClick={() => rec.start(e)}>
                          Record
                        </B>
                      </div>
                    ))
                  ) : (
                    <div className="empty line">
                      <CalendarDays size={23} />
                      <div>
                        <strong>
                          {calendar.sources.length
                            ? 'No more calls scheduled'
                            : 'See your meetings here'}
                        </strong>
                        <p>
                          {calendar.sources.length
                            ? 'Start an unscheduled recording whenever you need.'
                            : 'Connect a calendar or import an iCalendar file.'}
                        </p>
                      </div>
                    </div>
                  )}
                </section>
              )}
              <section>
                {(today || month) && (
                  <div className="line heading">
                    <h3 className="grow">{today ? 'Recent recordings' : 'Recordings'}</h3>
                    {today && (
                      <B
                        variant="ghost"
                        endContent={<ArrowRight size={15} />}
                        onClick={() => go('Timeline')}
                      >
                        View all
                      </B>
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
                  return (
                    <React.Fragment key={m.id}>
                      {!today && !month && day(rows[i - 1]?.start) !== day(m.start) && (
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
                              : (day(m.start) === day(now) ? 'Today' : date(m.start)) +
                                ' · ' +
                                time(m.start)}
                          </small>
                        </span>
                        {m.status !== 'Ready' && <small>{m.status}</small>}
                        <time>{duration(m.duration)}</time>
                        <ChevronRight size={16} />
                      </button>
                    </React.Fragment>
                  )
                })}
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
