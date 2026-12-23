import { useState } from 'react'
import { Switch } from '@astryxdesign/core'
import { AudioLines, FileText } from 'lucide-react'
import { Button } from '../../components/Button'
import type { Meeting, Run } from '../../shared/types'

interface DraftDecisionProps {
  meeting: Meeting
  run: Run
  back: () => void
}

export function DraftDecision({ meeting, run, back }: DraftDecisionProps) {
  const [discard, ask] = useState(false)
  return (
    <section className="decision">
      <h2>
        {meeting.status === 'Processing' ? 'Preparing your notes…' : 'What would you like to keep?'}
      </h2>
      <p>
        {meeting.status === 'Processing'
          ? 'Audio will be removed once the transcript and summary are saved.'
          : 'This draft is stored temporarily on this device. Keeping only text removes the audio after processing succeeds.'}
      </p>
      <Switch
        label="Private meeting"
        value={meeting.private}
        onChange={(v) => run('edit', meeting.id, { private: v })}
      />
      {meeting.status !== 'Processing' &&
        (discard ? (
          <div className="line wrap">
            <strong>Delete this draft permanently?</strong>
            <Button onClick={() => ask(false)}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={async () => {
                await run('resolveDraft', meeting.id, 'discard')
                back()
              }}
            >
              Delete draft
            </Button>
          </div>
        ) : (
          <div className="line wrap">
            <Button primary icon={AudioLines} onClick={() => run('resolveDraft', meeting.id, 'audio')}>
              Keep audio
            </Button>
            <Button icon={FileText} onClick={() => run('resolveDraft', meeting.id, 'text')}>
              Keep text only
            </Button>
            <Button variant="ghost" onClick={() => ask(true)}>
              Discard
            </Button>
          </div>
        ))}
    </section>
  )
}
