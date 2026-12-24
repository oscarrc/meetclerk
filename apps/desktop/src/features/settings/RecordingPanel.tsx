import { Card, Selector, Switch } from '@astryxdesign/core'
import { AudioLines, Bell, Captions, HardDrive, Mic } from 'lucide-react'
import type { Run, Settings } from '../../shared/types'
import { Button } from '../../components/Button'
import { Setting } from '../../components/Setting'
import { RecordingShortcut } from './RecordingShortcut'

const retentionOptions = [
  { value: '0', label: 'Until I remove it' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
]

type RecordingPanelProps = {
  settings: Settings
  run: Run
  test: () => void
  busy: boolean
  clearError: () => void
}

export function RecordingPanel({ settings, run, test, busy, clearError }: RecordingPanelProps) {
  return (
    <>
      <h3>Capture</h3>
      <Card padding={0} className="prefs-box">
        <Setting
          icon={AudioLines}
          label="Audio test"
          description="Check the microphone and system playback in a private recording."
        >
          <Button icon={Mic} onClick={test} disabled={busy}>
            Start private audio test
          </Button>
        </Setting>
        <Setting
          icon={Captions}
          label="Live transcript"
          description="Transcribe on this device while recording. Turn off to wait until the meeting ends."
        >
          <Switch
            label="Transcribe while recording"
            isLabelHidden
            value={settings.liveTranscription !== false}
            onChange={(liveTranscription) => run('configure', { liveTranscription })}
          />
        </Setting>
        <Setting
          icon={Bell}
          label="Recording reminder"
          description="Show a reminder to tell participants when recording starts."
        >
          <Switch
            label="Show a reminder when recording starts"
            isLabelHidden
            value={!settings.hideRecordingNotice}
            onChange={(v) => run('configure', { hideRecordingNotice: !v })}
          />
        </Setting>
        <RecordingShortcut settings={settings} run={run} clearError={clearError} />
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
            options={retentionOptions}
            value={settings.retention || '0'}
            onChange={(retention) => run('configure', { retention })}
          />
        </Setting>
      </Card>
      <p>Closing the window keeps Meetclerk running in the system tray.</p>
    </>
  )
}
