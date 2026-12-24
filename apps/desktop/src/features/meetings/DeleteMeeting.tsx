import { useState } from 'react'
import { Dialog } from '@astryxdesign/core'
import { Trash2 } from 'lucide-react'
import { Button } from '../../components/Button'
import type { Meeting, Run } from '../../shared/types'

interface DeleteMeetingProps {
  meeting: Meeting
  run: Run
  onDeleted: () => void
}

export function DeleteMeeting({ meeting, run, onDeleted }: DeleteMeetingProps) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function remove() {
    setBusy(true)
    const deleted = await run('deleteMeeting', meeting.id)
    if (deleted) onDeleted()
    else {
      setBusy(false)
      setOpen(false)
    }
  }

  return (
    <>
      <Button
        only
        icon={Trash2}
        disabled={meeting.status === 'Processing'}
        onClick={() => setOpen(true)}
      >
        Delete meeting
      </Button>
      {open && (
        <Dialog
          isOpen
          onOpenChange={(value) => {
            if (!busy) setOpen(value)
          }}
          purpose="form"
          width={440}
          aria-labelledby="delete-title"
          aria-describedby="delete-description"
        >
          <div className="delete-meeting">
            <h2 id="delete-title">Delete “{meeting.title}”?</h2>
            <p id="delete-description">
              This permanently deletes the {meeting.audio ? 'recording, ' : ''}transcript, summary and
              notes from Meetclerk.
              {meeting.eventId && ' The calendar event stays in your calendar.'}
            </p>
            <div className="line">
              <Button disabled={busy} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button disabled={busy} variant="destructive" onClick={remove}>
                Delete meeting
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  )
}
