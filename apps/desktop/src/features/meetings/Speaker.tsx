import { useState } from 'react'
import { Check, Pencil, X } from 'lucide-react'
import type { Meeting, Run } from '../../shared/types'

interface Props {
  meeting: Meeting
  speaker: string
  name?: string
  run: Run
}

export function Speaker({ meeting, speaker, name, run }: Props) {
  const [editing, setEditing] = useState(false)
  if (!editing) {
    return (
      <button
        className="speaker-name"
        aria-label={'Rename ' + (name || speaker)}
        disabled={meeting.status === 'Processing'}
        onClick={() => setEditing(true)}
      >
        {name || speaker} <Pencil size={12} />
      </button>
    )
  }
  return (
    <form
      className="speaker-edit"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setEditing(false)
      }}
      onSubmit={async (e) => {
        e.preventDefault()
        const value = new FormData(e.currentTarget).get('name')
        const renameSpeaker = { speaker, name: String(value ?? '').trim() }
        if (await run('edit', meeting.id, { renameSpeaker })) setEditing(false)
      }}
    >
      <input
        name="name"
        defaultValue={name}
        placeholder={speaker}
        maxLength={80}
        aria-label={'Name for ' + speaker}
        title={'Updates every “' + speaker + '” line in this meeting'}
        autoFocus
      />
      <button type="submit" aria-label="Save name" title="Save name">
        <Check size={14} />
      </button>
      <button type="button" aria-label="Cancel" title="Cancel" onClick={() => setEditing(false)}>
        <X size={14} />
      </button>
    </form>
  )
}
