import React, { useState } from 'react'
import { Selector, Switch, TextInput } from '@astryxdesign/core'
import { RefreshCw, Mic, Plus, Trash2, Copy } from 'lucide-react'
import { B, Models, date, time } from './ui'
const options = (rows) => rows.map(([value, label]) => ({ value, label }))
const languages = options([
  ['auto', 'Automatic'],
  ['en', 'English'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['it', 'Italian'],
  ['pt', 'Portuguese'],
  ['ja', 'Japanese'],
  ['zh', 'Chinese'],
])
export function Preferences({ data, run, test, busy }) {
  const { settings: s, calendar, clients, activity } = data
  const [type, choose] = useState('file'),
    [value, set] = useState(''),
    [name, rename] = useState(''),
    [transcripts, scope] = useState(false),
    [waiting, wait] = useState(false),
    [copied, copy] = useState(false)
  const config = (patch) => run('configure', patch)
  const toggle = (key, id) =>
    config({ [key]: s[key].includes(id) ? s[key].filter((x) => x !== id) : [...s[key], id] })
  async function connect() {
    wait(true)
    await run('addSource', type, value.trim())
    wait(false)
    set('')
  }
  return (
    <div className="prefs">
      <section>
        <div className="line">
          <h3 className="grow">Calendars</h3>
          <B icon={RefreshCw} onClick={() => run('refresh')}>
            Refresh
          </B>
        </div>
        {calendar.sources.map((c) => (
          <div key={c.id} className="source">
            <div className="line">
              <strong className="grow">{c.name}</strong>
              <B only icon={Trash2} onClick={() => run('removeSource', c.id)}>
                Disconnect
              </B>
            </div>
            {c.error && <p>{c.error}</p>}
            {c.temporary && <p>Session only. System keyring unavailable.</p>}
            <Switch
              label="Automatically record when meetings start"
              value={s.auto.includes(c.id)}
              onChange={() => toggle('auto', c.id)}
            />
            <Switch
              label="Exclude this calendar from MCP"
              value={s.excluded.includes(c.id)}
              onChange={() => toggle('excluded', c.id)}
            />
          </div>
        ))}
        <Selector
          label="Calendar source"
          value={type}
          onChange={(v) => {
            choose(v)
            set('')
          }}
          options={options([
            ['file', 'iCalendar file (.ics)'],
            ['webcal', 'Webcal subscription'],
            ['google', 'Google Calendar'],
            ['microsoft', 'Outlook'],
          ])}
        />
        {type !== 'file' && (
          <TextInput
            type="password"
            label={
              {
                webcal: 'Private Webcal or HTTPS link',
                google: 'Google desktop OAuth client JSON or ID',
                microsoft: 'Microsoft desktop client ID',
              }[type]
            }
            value={value}
            onChange={set}
          />
        )}
        <B icon={Plus} disabled={waiting || (type !== 'file' && !value.trim())} onClick={connect}>
          {waiting ? 'Connecting…' : type === 'file' ? 'Import calendar' : 'Connect'}
        </B>
      </section>
      <section>
        <h3>Recording</h3>
        <p>
          Meetclerk captures microphone and playback audio. Tell everyone before recording. Close the
          window to keep recording in the tray.
        </p>
        <Switch
          label="Show a reminder when recording starts"
          value={!s.hideRecordingNotice}
          onChange={(v) => config({ hideRecordingNotice: !v })}
        />
        <B icon={Mic} onClick={test} disabled={busy}>
          Start private audio test
        </B>
        <p>Press Ctrl or Command + Shift + R for a quick recording.</p>
        <Selector
          label="Keep audio"
          options={options([
            ['0', 'Until I remove it'],
            ['7', '7 days'],
            ['30', '30 days'],
            ['90', '90 days'],
          ])}
          value={s.retention || '0'}
          onChange={(retention) => config({ retention })}
        />
        <small>
          On startup, remove older audio after successful processing. Keep the text and any unprocessed
          drafts.
        </small>
      </section>
      <section>
        <h3>Local models</h3>
        <Models data={data} run={run} />
        <Selector
          label="Spoken language"
          options={languages}
          value={s.language}
          onChange={(language) => config({ language })}
        />
        {s.summarizer.startsWith('qwen') && (
          <Selector
            label="Overview language"
            options={languages}
            value={s.summaryLanguage || 'auto'}
            onChange={(summaryLanguage) => config({ summaryLanguage })}
          />
        )}
      </section>
      <section>
        <h3>Assistant access (MCP)</h3>
        <p>
          {clients.length ? 'Read-only access enabled.' : 'Access is off.'} Clients can read non-private
          meeting details, summaries and upcoming events. Summaries can quote speech. External clients
          may send this content to cloud models.
        </p>
        {clients.map((c) => (
          <div key={c.id} className="line">
            <strong className="grow">
              {c.name}
              {c.transcripts ? ' · Includes transcripts' : ''}
            </strong>
            <B onClick={() => run('revoke', c.id)}>Revoke</B>
          </div>
        ))}
        <TextInput
          label="Client name"
          value={name}
          onChange={(v) => {
            rename(v)
            copy(false)
          }}
        />
        <Switch label="Include transcript search and excerpts" value={transcripts} onChange={scope} />
        <B
          disabled={!name.trim()}
          icon={Copy}
          onClick={async () => {
            await run('grant', name.trim(), transcripts)
            rename('')
            copy(true)
          }}
        >
          Allow and copy configuration
        </B>
        {copied && <p>Paste into your client's MCP settings. Keep the access token private.</p>}
        {activity.map((a, i) => (
          <small key={i}>
            {date(a.at)} · {time(a.at)} · {a.client} · {a.tool}
          </small>
        ))}
      </section>
    </div>
  )
}
