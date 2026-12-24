import { useState } from 'react'
import { Card, Selector, Switch, TextInput } from '@astryxdesign/core'
import {
  CalendarDays,
  FileText,
  Link2,
  KeyRound,
  Mic,
  ShieldCheck,
  RefreshCw,
  Trash2,
  Plug,
  Plus,
} from 'lucide-react'
import type { CalendarKind, CalendarSource, Run, Settings } from '../../shared/types'
import { Button } from '../../components/Button'
import { Setting } from '../../components/Setting'

const calendarOptions: { value: CalendarKind; label: string }[] = [
  { value: 'file', label: 'iCalendar file (.ics)' },
  { value: 'webcal', label: 'Webcal subscription' },
  { value: 'google', label: 'Google Calendar' },
  { value: 'microsoft', label: 'Outlook' },
]
const calendarFields = {
  webcal: 'Private Webcal or HTTPS link',
  google: 'Google desktop OAuth client JSON or ID',
  microsoft: 'Microsoft desktop client ID',
}

export function useCalendarForm(run: Run) {
  const [type, setType] = useState<CalendarKind>('file')
  const [value, setValue] = useState('')
  const [waiting, setWaiting] = useState(false)

  async function connect() {
    setWaiting(true)
    try {
      if (await run('addSource', type, value.trim())) setValue('')
    } finally {
      setWaiting(false)
    }
  }
  return { type, setType, value, setValue, waiting, connect }
}

type CalendarsPanelProps = {
  sources: CalendarSource[]
  settings: Settings
  run: Run
  form: ReturnType<typeof useCalendarForm>
}

export function CalendarsPanel({ sources, settings, run, form }: CalendarsPanelProps) {
  function toggle(key: 'auto' | 'excluded', id: string) {
    const ids = settings[key]
    return run('configure', { [key]: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] })
  }
  return (
    <>
      <h3>Connected calendars</h3>
      <Card padding={0} className="prefs-box">
        <Setting
          icon={CalendarDays}
          label={sources.length ? 'Calendar sync' : 'No calendars connected'}
          description={
            sources.length
              ? 'Check for updated events.'
              : 'Add a calendar below to see upcoming meetings.'
          }
        >
          <Button icon={RefreshCw} onClick={() => run('refresh')} disabled={!sources.length}>
            Refresh
          </Button>
        </Setting>
      </Card>
      {sources.map((c) => (
        <Card key={c.id} padding={0} className="prefs-box">
          <Setting
            icon={CalendarDays}
            label={c.name}
            description={[c.error, c.temporary && 'Session only. System keyring unavailable.']
              .filter(Boolean)
              .join(' ')}
          >
            <Button only icon={Trash2} onClick={() => run('removeSource', c.id)}>
              Disconnect
            </Button>
          </Setting>
          <Setting icon={Mic} label="Automatically record when meetings start">
            <Switch
              label="Automatically record when meetings start"
              isLabelHidden
              value={settings.auto.includes(c.id)}
              onChange={() => toggle('auto', c.id)}
            />
          </Setting>
          <Setting icon={ShieldCheck} label="Exclude this calendar from MCP">
            <Switch
              label="Exclude this calendar from MCP"
              isLabelHidden
              value={settings.excluded.includes(c.id)}
              onChange={() => toggle('excluded', c.id)}
            />
          </Setting>
        </Card>
      ))}
      <h3>Add a calendar</h3>
      <CalendarConnection form={form} />
    </>
  )
}

export function CalendarConnection({
  form,
  setup = false,
}: {
  form: ReturnType<typeof useCalendarForm>
  setup?: boolean
}) {
  const { type, setType, value, setValue, waiting, connect } = form
  const selector = (
    <Selector
      label="Calendar source"
      isLabelHidden={!setup}
      width={setup ? undefined : 192}
      value={type}
      onChange={(v) => {
        const source = calendarOptions.find((option) => option.value === v)
        if (!source || waiting) return
        setType(source.value)
        setValue('')
      }}
      options={calendarOptions}
    />
  )
  const input = type !== 'file' && (
    <TextInput
      type="password"
      label={calendarFields[type]}
      isLabelHidden={!setup}
      width={setup ? undefined : 192}
      value={value}
      onChange={setValue}
    />
  )
  const action = (
    <Button
      icon={type === 'file' ? FileText : Plus}
      disabled={waiting || (type !== 'file' && !value.trim())}
      onClick={connect}
    >
      {waiting ? 'Connecting…' : type === 'file' ? 'Choose .ics file' : 'Connect calendar'}
    </Button>
  )
  const description =
    type === 'file'
      ? 'Keep the file in place so Meetclerk can refresh it.'
      : type === 'webcal'
        ? 'Meetclerk reads events from this private link.'
        : 'Use your own OAuth client and sign in through your browser to read your primary calendar.'
  if (setup)
    return (
      <div className="setup-calendar">
        {selector}
        {input}
        <small>{description}</small>
        {action}
      </div>
    )
  return (
    <Card className="prefs-box" padding={0}>
      <Setting icon={CalendarDays} label="Calendar source">
        {selector}
      </Setting>
      {type !== 'file' && (
        <Setting icon={type === 'webcal' ? Link2 : KeyRound} label={calendarFields[type]}>
          {input}
        </Setting>
      )}
      <Setting
        icon={type === 'file' ? FileText : Plug}
        label={type === 'file' ? 'Import events' : 'Connect calendar'}
        description={description}
      >
        {action}
      </Setting>
    </Card>
  )
}
