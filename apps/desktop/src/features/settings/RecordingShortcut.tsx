import { useEffect, useState, type KeyboardEvent } from 'react'
import { Keyboard, RotateCcw } from 'lucide-react'
import { call, platform } from '../../shared/bridge'
import type { Run, Settings } from '../../shared/types'
import { Button } from '../../components/Button'
import { Setting } from '../../components/Setting'

type ShortcutProps = {
  settings: Settings
  run: Run
  clearError: () => void
}

export function RecordingShortcut({ settings, run, clearError }: ShortcutProps) {
  const [listening, listen] = useState(false)
  const [hint, setHint] = useState('')
  const mac = platform === 'darwin'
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
  function apply(value: string) {
    listen(false)
    clearError()
    void run('changeShortcut', value)
  }
  function capture(e: KeyboardEvent<HTMLButtonElement>) {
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
          <Button only size="sm" icon={RotateCcw} onClick={() => apply(settings.defaultShortcut)}>
            Reset shortcut
          </Button>
        )}
      </div>
    </Setting>
  )
}
