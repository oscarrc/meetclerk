import React, { useEffect, useRef, useState } from 'react'
import { TextInput, Switch } from '@astryxdesign/core'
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
import { B, Logo, call, date, time, day, duration } from './ui'
import { Preferences } from './Preferences'
import { useRecorder } from './Recorder'

function Month({ selected, select, items }) {
  const first = new Date(selected.getFullYear(), selected.getMonth(), 1)
  const days = new Set(items.map((m) => day(m.start)))
  function move(n) {
    select(new Date(first.getFullYear(), first.getMonth() + n, 1))
  }
  return (
    <section>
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
function Detail({ m, run, back, position }) {
  const [discard, ask] = useState(false)
  const player = useRef(),
    [src, setSrc] = useState(),
    [tab, setTab] = useState(position != null ? 'Transcript' : 'Summary'),
    [editing, setEditing] = useState(false),
    [draft, setDraft] = useState(''),
    [title, setTitle] = useState(m.title),
    [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (m.audio) call('play', m.id).then(setSrc)
  }, [m.audio, m.id])
  function seek(t) {
    if (player.current) {
      player.current.currentTime = t
      player.current.play().catch(() => {})
    }
  }
  function edit() {
    setDraft(tab === 'Notes' ? m.notes : m.summary)
    setEditing(true)
  }
  return (
    <>
      <div className="line">
        <B variant="ghost" icon={ArrowLeft} onClick={back}>
          Back
        </B>
        <span className="grow" />
        {!m.pending && (
          <>
            <B icon={Download} onClick={() => run('export', m.id, 'md')}>
              Markdown
            </B>
            <B onClick={() => run('export', m.id, 'txt')}>Transcript</B>
          </>
        )}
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
        {src && m.audio && (
          <audio
            controls
            ref={player}
            src={src}
            onLoadedMetadata={() => {
              if (position != null) player.current.currentTime = position
            }}
          />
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
            {tab !== 'Transcript' && !editing && m.status !== 'Processing' && (
              <B icon={SquarePen} variant="ghost" onClick={edit}>
                Edit
              </B>
            )}
          </div>
          <article>
            {editing ? (
              <>
                <textarea
                  autoFocus
                  aria-label={tab}
                  rows={10}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <div className="line">
                  <B
                    primary
                    onClick={() => {
                      run('edit', m.id, { [tab.toLowerCase()]: draft })
                      setEditing(false)
                    }}
                  >
                    Save
                  </B>
                  <B onClick={() => setEditing(false)}>Cancel</B>
                </div>
              </>
            ) : tab === 'Transcript' ? (
              m.segments.length ? (
                m.segments.map((s, i) => (
                  <button className="segment" key={i} disabled={!m.audio} onClick={() => seek(s.start)}>
                    <time>{duration(s.start)}</time>
                    {s.text}
                  </button>
                ))
              ) : (
                <p>No transcript yet.</p>
              )
            ) : tab === 'Summary' ? (
              m.summary ? (
                m.summary.split(/(\[\d+:\d\d\])/).map((s, i) =>
                  /^\[\d+:\d\d\]$/.test(s) ? (
                    <button
                      key={i}
                      className="stamp"
                      disabled={!m.audio}
                      onClick={() => {
                        let [a, b] = s.slice(1, -1).split(':')
                        seek(60 * a + Number(b))
                      }}
                    >
                      {s}
                    </button>
                  ) : (
                    s
                  ),
                )
              ) : (
                <p>
                  {m.status === 'Processing'
                    ? 'Processing on this device…'
                    : 'No summary yet. Choose an installed model in Settings or add your own summary.'}
                </p>
              )
            ) : (
              m.notes || <p>Add notes about this conversation.</p>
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

export function Library({ data, run, fail, query, setQuery, test }) {
  const { calendar, meetings } = data
  const [page, setPage] = useState('Today'),
    [selected, select] = useState(new Date()),
    [detail, open] = useState(),
    [now, tick] = useState(Date.now())
  const search = useRef()
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000)
    function key(e) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        search.current?.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', key)
    }
  }, [])
  function go(next) {
    setPage(next)
    setQuery('')
    open(null)
  }
  function show(id, position) {
    open({ id, position })
  }
  const rec = useRecorder({
    data,
    now,
    run,
    fail,
    onFinish: (id) => {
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
    (m) => m.status !== 'Recording' && (query || !month || day(m.start) === day(selected)),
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
      <aside>
        <Logo />
        <div className="search">
          <TextInput
            ref={search}
            label="Search meetings"
            isLabelHidden
            startIcon={<Search size={16} />}
            value={query}
            onChange={(v) => {
              open(null)
              setQuery(v)
            }}
            hasClear
            placeholder="Search"
            size="lg"
          />
          {!query && <kbd>Ctrl K</kbd>}
        </div>
        <nav>
          {nav.map(([name, Icon]) => (
            <button
              className="line"
              key={name}
              onClick={() => go(name)}
              aria-current={!query && !current && page === name ? 'page' : undefined}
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
      <main>
        <div className="content">
          {rec.controls}
          {current ? (
            <Detail
              key={current.id}
              m={current}
              run={run}
              back={() => open(null)}
              position={detail.position}
            />
          ) : (
            <>
              <header className="line">
                <div className="grow">
                  <h1>{query ? 'Search results' : page}</h1>
                  {!query && today && <p>{date(now)}</p>}
                </div>
                {!rec.busy && (
                  <B primary className="record" icon={Mic} onClick={() => rec.start()}>
                    Record
                  </B>
                )}
              </header>
              {!query && page === 'Settings' ? (
                <Preferences data={data} run={run} test={() => rec.start(null, true)} busy={rec.busy} />
              ) : (
                <>
                  {!query && month && (
                    <Month
                      selected={selected}
                      select={select}
                      items={[...meetings, ...calendar.events]}
                    />
                  )}
                  {!query && (today || month) && (
                    <section>
                      <div className="line heading">
                        <h3 className="grow">{month ? date(selected) : 'Up next'}</h3>
                        <B variant="ghost" icon={CalendarPlus} onClick={() => go('Settings')}>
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
                    {(today || month || query) && (
                      <div className="line heading">
                        <h3 className="grow">
                          {query ? rows.length + ' matches' : today ? 'Recent recordings' : 'Recordings'}
                        </h3>
                        {today && !query && (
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
                          <strong>{query ? 'No matching meetings' : 'No recordings yet'}</strong>
                          <p>
                            {query
                              ? 'Try a title, participant or spoken phrase.'
                              : 'Press Record to capture your microphone and system audio.'}
                          </p>
                        </div>
                      </div>
                    )}
                    {rows.slice(0, today && !query ? 6 : undefined).map((m, i) => {
                      const hit =
                        query &&
                        m.segments.find((s) => s.text.toLowerCase().includes(query.toLowerCase().trim()))
                      return (
                        <React.Fragment key={m.id}>
                          {!query && !today && !month && day(rows[i - 1]?.start) !== day(m.start) && (
                            <h3 className="group">{date(m.start)}</h3>
                          )}
                          <button className="line row meeting" onClick={() => show(m.id, hit?.start)}>
                            <span className="play">
                              <Play size={15} fill="currentColor" />
                            </span>
                            <span className="grow">
                              <strong>
                                {m.title} {m.private && <LockKeyhole size={13} />}
                              </strong>
                              <small>
                                {hit
                                  ? hit.text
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
            </>
          )}
        </div>
      </main>
    </div>
  )
}
