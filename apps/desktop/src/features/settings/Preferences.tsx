import { useState } from 'react'
import { Dialog, SideNav, SideNavSection, SideNavItem, Heading } from '@astryxdesign/core'
import { X, Mic, BrainCircuit, CalendarDays, Plug } from 'lucide-react'
import type { AppState, Run } from '../../shared/types'
import { Button } from '../../components/Button'
import { RecordingPanel } from './RecordingPanel'
import { ModelsPanel } from './ModelsPanel'
import { CalendarsPanel, useCalendarForm } from './CalendarsPanel'
import { AssistantPanel, useClientForm } from './AssistantPanel'

const panels = [
  {
    label: 'Recording',
    icon: Mic,
    group: 'Preferences',
    description: 'Manage capture, reminders and audio storage.',
  },
  {
    label: 'Local models',
    icon: BrainCircuit,
    group: 'Preferences',
    description: 'Choose how Meetclerk transcribes and summarizes on this device.',
  },
  {
    label: 'Calendars',
    icon: CalendarDays,
    group: 'Connections',
    description: 'Connect calendars and choose which meetings to record automatically.',
  },
  {
    label: 'Assistant access',
    icon: Plug,
    group: 'Connections',
    description: 'Manage read-only access for MCP clients.',
  },
] as const
export type Panel = (typeof panels)[number]['label']

type PreferencesProps = {
  data: AppState
  run: Run
  test: () => void
  busy: boolean
  initial: Panel
  close: () => void
  error: string
  clearError: () => void
}

export function Preferences({
  data,
  run,
  test,
  busy,
  initial,
  close,
  error,
  clearError,
}: PreferencesProps) {
  const [active, setActive] = useState(() => panels.find((p) => p.label === initial) ?? panels[0])
  const panel = active.label

  // Keep unfinished forms alive while the user switches settings panels.
  const calendarForm = useCalendarForm(run)
  const clientForm = useClientForm(run)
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
        >
          {['Preferences', 'Connections'].map((group) => {
            const items = panels.filter((p) => p.group === group)
            return (
              items.length > 0 && (
                <SideNavSection key={group} title={group}>
                  {items.map((item) => (
                    <SideNavItem
                      key={item.label}
                      label={item.label}
                      icon={<item.icon size={16} />}
                      isSelected={panel === item.label}
                      onClick={() => setActive(item)}
                    />
                  ))}
                </SideNavSection>
              )
            )
          })}
        </SideNav>
        <div className="prefs-pane" key={panel}>
          <div className="prefs-close">
            <Button only icon={X} onClick={close}>
              Close settings
            </Button>
          </div>
          <div className="prefs-heading">
            <Heading level={2}>{panel}</Heading>
            <p>{active.description}</p>
          </div>
          {error && (
            <div className="line" role="alert">
              <span className="grow">{error}</span>
              <Button only icon={X} onClick={clearError}>
                Dismiss
              </Button>
            </div>
          )}
          {busy && (
            <div className="line">
              <strong className="grow">Recording session active</strong>
              <Button onClick={close}>Show recorder</Button>
            </div>
          )}

          {panel === 'Recording' && (
            <RecordingPanel
              settings={data.settings}
              run={run}
              test={test}
              busy={busy}
              clearError={clearError}
            />
          )}
          {panel === 'Local models' && <ModelsPanel data={data} run={run} />}
          {panel === 'Calendars' && (
            <CalendarsPanel
              settings={data.settings}
              sources={data.calendar.sources}
              run={run}
              form={calendarForm}
            />
          )}
          {panel === 'Assistant access' && (
            <AssistantPanel
              clients={data.clients}
              activity={data.activity}
              run={run}
              form={clientForm}
            />
          )}
        </div>
      </div>
    </Dialog>
  )
}
