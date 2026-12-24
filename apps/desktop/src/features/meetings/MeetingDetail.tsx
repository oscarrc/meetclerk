import { useRef, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { Button } from '../../components/Button'
import { date, time, duration } from '../../shared/format'
import type { Meeting, PlayerCommand, Run } from '../../shared/types'
import { Player } from '../audio/Player'
import { DeleteMeeting } from './DeleteMeeting'
import { DownloadMenu } from './DownloadMenu'
import { DraftDecision } from './DraftDecision'
import { MeetingContent } from './MeetingContent'

interface MeetingDetailProps {
  meeting: Meeting
  run: Run
  back: () => void
  position?: number
  recording: boolean
}

export function MeetingDetail({ meeting, run, back, position, recording }: MeetingDetailProps) {
  const player = useRef<PlayerCommand | null>(null)
  const [title, setTitle] = useState(meeting.title)
  const canPlay = meeting.audio && !recording
  function seek(t: number) {
    player.current?.('play', t)
  }
  return (
    <>
      <header className="line meeting-header">
        <Button only className="back-action" icon={ChevronLeft} onClick={back}>
          Back
        </Button>
        <div className="grow">
          <input
            className="title"
            value={title}
            aria-label="Meeting title"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              setTitle(title.trim() || meeting.title)
              run('edit', meeting.id, { title })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
          <p>
            {date(meeting.start)} · {time(meeting.start)} · {duration(meeting.duration)} ·{' '}
            {meeting.status}
          </p>
        </div>
        {!meeting.pending && <DownloadMenu meeting={meeting} run={run} />}
        {!meeting.pending && <DeleteMeeting meeting={meeting} run={run} onDeleted={back} />}
      </header>
      {meeting.participants.length > 0 && (
        <p className="participants">{meeting.participants.join(', ')}</p>
      )}
      {canPlay && (
        <Player
          key={meeting.id + meeting.pending}
          meeting={meeting}
          player={player}
          position={position}
        />
      )}
      {meeting.error && <p role="alert">{meeting.error}</p>}
      {meeting.pending ? (
        <DraftDecision meeting={meeting} run={run} back={back} />
      ) : (
        <MeetingContent
          meeting={meeting}
          run={run}
          position={position}
          seek={canPlay ? seek : undefined}
        />
      )}
    </>
  )
}
