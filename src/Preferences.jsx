import React, { useState, useEffect } from 'react'
import {
  Dialog,
  SideNav,
  SideNavSection,
  SideNavItem,
  Card,
  Heading,
  Selector,
  Switch,
  TextInput,
} from '@astryxdesign/core'
import {
  X,
  Bell,
  HardDrive,
  Keyboard,
  AudioLines,
  RotateCcw,
  Search,
  CalendarDays,
  BrainCircuit,
  Plug,
  RefreshCw,
  Mic,
  Plus,
  Trash2,
  Copy,
} from 'lucide-react'
import { call, B, Models, date, time } from './ui'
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
const panels = [
  {
    label: 'Recording',
    icon: Mic,
    group: 'Preferences',
    description: 'Manage capture, reminders and audio storage.',
    keywords: 'test microphone playback quick shortcut private retention keep audio',
  },
  {
    label: 'Local models',
    icon: BrainCircuit,
    group: 'Preferences',
    description: 'Choose how Meetclerk transcribes and summarizes on this device.',
    keywords: 'whisper qwen download AI spoken language summary transcription',
  },
  {
    label: 'Calendars',
    icon: CalendarDays,
    group: 'Connections',
    description: 'Connect calendars and choose which meetings to record automatically.',
    keywords: 'webcal import google outlook ics automatic refresh',
  },
  {
    label: 'Assistant access',
    icon: Plug,
    group: 'Connections',
    description: 'Manage read-only access for MCP clients.',
    keywords: 'MCP permissions activity token revoke',
  },
]
function Setting({ icon: Icon, label, description, children }) {
  return (
    <div className="setting">
      <Icon size={16} aria-hidden="true" />
      <div className="grow">
        <strong>{label}</strong>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  )
}
function Shortcut({ settings, run, clearError }) {
  const [listening, listen] = useState(false)
  const [hint, setHint] = useState('')
  const mac = window.capture.platform === 'darwin'
  const label = settings.shortcut
    .replace('CommandOrControl', mac ? '⌘' : 'Ctrl')
    .split('+')
    .join(' + ')
  useEffect(() => {
    if (!listening) return
    void call('captureShortcut', true)
    return () => {
      void call('captureShortcut', false)
    }
  }, [listening])
  function apply(value) {
    listen(false)
    clearError()
    void run('changeShortcut', value)
  }
  function capture(e) {
    if (!listening || e.key === 'Tab') return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') return listen(false)
    if (e.repeat || ['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) return
    const primary = mac ? e.metaKey : e.ctrlKey
    const key = e.code.replace(/^(Key|Digit)/, '')
    if (
      (mac ? e.ctrlKey : e.metaKey) ||
      (!primary && !e.altKey) ||
      !/^([A-Z0-9]|F([1-9]|1[0-2]))$/.test(key)
    ) {
      setHint('Use ' + (mac ? '⌘' : 'Ctrl') + ' or Alt with a letter, number or F1–F12.')
      return
    }
    apply(
      [primary && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift', key]
        .filter(Boolean)
        .join('+'),
    )
  }
  return (
    <Setting
      icon={Keyboard}
      label="Quick recording"
      description={
        listening
          ? hint
          : settings.shortcutAvailable
            ? 'Start recording from any app.'
            : 'Shortcut unavailable. Choose another combination.'
      }
    >
      <div className="line">
        <button
          className="shortcut"
          aria-label="Change quick recording shortcut"
          onClick={() => {
            setHint('Press a combination or Esc to cancel.')
            listen(!listening)
          }}
          onKeyDown={capture}
          onBlur={() => listen(false)}
        >
          {listening ? 'Press keys…' : label}
        </button>
        {settings.shortcut !== settings.defaultShortcut && (
          <B only size="sm" icon={RotateCcw} onClick={() => apply(settings.defaultShortcut)}>
            Reset shortcut
          </B>
        )}
      </div>
    </Setting>
  )
}
export function Preferences({ data, run, test, busy, initial, close, error, clearError }) {
  const [panel, setPanel] = useState(initial)
  const [query, search] = useState('')
  const active = panels.find((p) => p.label === panel)
  const matches = panels.filter((p) =>
    [p.label, p.description, p.keywords].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  function select(name) {
    setPanel(name)
    search('')
  }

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
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) close()
      }}
      purpose="form"
      width={980}
      maxHeight="calc(100dvh - 2rem)"
      padding={0}
      aria-labelledby="prefs-title"
    >
      <div className="prefs">
        <SideNav
          aria-label="Settings sections"
          className="prefs-nav"
          header={
            <Heading level={4} accessibilityLevel={1} id="prefs-title">
              Settings
            </Heading>
          }
          topContent={
            <div className="search">
              <TextInput
                startIcon={<Search size={16} />}
                hasClear
                label="Search settings"
                isLabelHidden
                placeholder="Search"
                value={query}
                onChange={search}
                onEnter={() => matches[0] && select(matches[0].label)}
              />
              {!query && <kbd>{window.capture.platform === 'darwin' ? '⌘' : 'Ctrl'} + K</kbd>}
            </div>
          }
        >
          {['Preferences', 'Connections'].map((group) => {
            const items = matches.filter((p) => p.group === group)
            return (
              items.length > 0 && (
                <SideNavSection key={group} title={group}>
                  {items.map(({ label, icon: Icon }) => (
                    <SideNavItem
                      key={label}
                      label={label}
                      icon={<Icon size={16} />}
                      isSelected={panel === label}
                      onClick={() => select(label)}
                    />
                  ))}
                </SideNavSection>
              )
            )
          })}
          {!matches.length && <p>No settings found.</p>}
        </SideNav>
        <div className="prefs-pane" key={panel}>
          <div className="prefs-close">
            <B only icon={X} onClick={close}>
              Close settings
            </B>
          </div>
          <div className="prefs-heading">
            <Heading level={2}>{panel}</Heading>
            <p>{active.description}</p>
          </div>
          {error && (
            <div className="line" role="alert">
              <span className="grow">{error}</span>
              <B only icon={X} onClick={clearError}>
                Dismiss
              </B>
            </div>
          )}
          {busy && (
            <div className="line">
              <strong className="grow">Recording session active</strong>
              <B onClick={close}>Show recorder</B>
            </div>
          )}
          {panel === 'Calendars' && (
            <>
              <div className="line">
                <h3 className="grow">Connected calendars</h3>
                <B icon={RefreshCw} onClick={() => run('refresh')}>
                  Refresh
                </B>
              </div>
              {!calendar.sources.length && <p>No calendars connected.</p>}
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
              <Card className="prefs-box" padding={4}>
                <div className="prefs-stack">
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
                  <B
                    icon={Plus}
                    disabled={waiting || (type !== 'file' && !value.trim())}
                    onClick={connect}
                  >
                    {waiting ? 'Connecting…' : type === 'file' ? 'Import calendar' : 'Connect'}
                  </B>
                </div>
              </Card>
            </>
          )}
          {panel === 'Recording' && (
            <>
              <h3>Capture</h3>
              <Card padding={0} className="prefs-box">
                <Setting
                  icon={AudioLines}
                  label="Audio test"
                  description="Check the microphone and system playback in a private recording."
                >
                  <B icon={Mic} onClick={test} disabled={busy}>
                    Start private audio test
                  </B>
                </Setting>
                <Setting
                  icon={Bell}
                  label="Recording reminder"
                  description="Show a reminder to tell participants when recording starts."
                >
                  <Switch
                    label="Show a reminder when recording starts"
                    isLabelHidden
                    value={!s.hideRecordingNotice}
                    onChange={(v) => config({ hideRecordingNotice: !v })}
                  />
                </Setting>
                <Shortcut settings={s} run={run} clearError={clearError} />
              </Card>
              <h3>Storage</h3>
              <Card padding={0} className="prefs-box">
                <Setting
                  icon={HardDrive}
                  label="Keep audio"
                  description="Remove older audio on startup after successful processing. Text and unsaved drafts stay on this device."
                >
                  <Selector
                    label="Keep audio"
                    isLabelHidden
                    width={192}
                    options={options([
                      ['0', 'Until I remove it'],
                      ['7', '7 days'],
                      ['30', '30 days'],
                      ['90', '90 days'],
                    ])}
                    value={s.retention || '0'}
                    onChange={(retention) => config({ retention })}
                  />
                </Setting>
              </Card>
              <p>Closing the window keeps Meetclerk running in the system tray.</p>
            </>
          )}
          {panel === 'Local models' && (
            <>
              <h3>Models</h3>
              <Card className="prefs-box" padding={4}>
                <Models data={data} run={run} />
              </Card>
              <h3>Language</h3>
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
            </>
          )}
          {panel === 'Assistant access' && (
            <>
              <p>
                {clients.length ? 'Read-only access enabled.' : 'Access is off.'} Clients can read
                non-private meeting details, summaries and upcoming events. Summaries can quote speech.
                External clients may send this content to cloud models.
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
              <Switch
                label="Include transcript search and excerpts"
                value={transcripts}
                onChange={scope}
              />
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
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}
