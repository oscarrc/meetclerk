import { Fragment, useEffect, useRef, useState } from 'react'
import { Switch } from '@astryxdesign/core'
import type { RichTextEditorRef } from '@astryxdesign/richtext'
import { SquarePen, Trash2 } from 'lucide-react'
import { Button } from '../../components/Button'
import { duration } from '../../shared/format'
import type { Meeting, Run } from '../../shared/types'
import { Speaker } from './Speaker'
import { MeetingMarkdown, MarkdownEditor } from './MeetingMarkdown'

interface MeetingContentProps {
  meeting: Meeting
  run: Run
  position?: number
  seek?: (seconds: number) => void
}

const tabs = ['Summary', 'Transcript', 'Notes'] as const

export function MeetingContent({ meeting, run, position, seek }: MeetingContentProps) {
  const [tab, setTab] = useState<(typeof tabs)[number]>('Summary')
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const editor = useRef<RichTextEditorRef>(null)
  const matched = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (tab === 'Transcript') matched.current?.scrollIntoView({ block: 'center' })
  }, [tab])
  const field = tab === 'Notes' ? 'notes' : 'summary'
  return (
    <>
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t} disabled={editing} aria-pressed={t === tab} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
        <span className="grow" />
        {editing ? (
          <div className="line">
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              primary
              onClick={async () => {
                if (!editor.current) return
                if (await run('edit', meeting.id, { [field]: editor.current.getMarkdown() }))
                  setEditing(false)
              }}
            >
              Save
            </Button>
          </div>
        ) : (
          tab !== 'Transcript' &&
          meeting.status !== 'Processing' && (
            <Button icon={SquarePen} variant="ghost" onClick={() => setEditing(true)}>
              Edit
            </Button>
          )
        )}
      </div>
      <article>
        {editing && tab !== 'Transcript' ? (
          <MarkdownEditor ref={editor} tab={tab} initial={meeting[field]} />
        ) : tab === 'Transcript' ? (
          meeting.segments.length ? (
            <>
              {meeting.speakerFallback && (
                <p>Speaker detection was unavailable. The transcript uses audio sources instead.</p>
              )}
              {meeting.segments.map((s, i) => (
                <Fragment key={i}>
                  {s.speaker && s.speaker !== meeting.segments[i - 1]?.speaker && (
                    <Speaker
                      key={s.speaker}
                      meeting={meeting}
                      speaker={s.speaker}
                      name={s.speakerName}
                      run={run}
                    />
                  )}
                  <button
                    ref={position === s.start ? matched : undefined}
                    className={position === s.start ? 'segment matched' : 'segment'}
                    disabled={!seek}
                    onClick={() => seek?.(s.start)}
                  >
                    <time>{duration(s.start)}</time>
                    {s.text}
                  </button>
                </Fragment>
              ))}
            </>
          ) : (
            <p>No transcript yet.</p>
          )
        ) : meeting[field] ? (
          <MeetingMarkdown text={meeting[field]} seek={seek} />
        ) : tab === 'Notes' ? (
          <p>Add notes about this conversation.</p>
        ) : (
          <p>
            {meeting.status === 'Processing'
              ? 'Processing on this device…'
              : 'No summary yet. Choose an installed model in Settings or add your own summary.'}
          </p>
        )}
      </article>
      <div className="line wrap">
        <Switch
          label="Private meeting"
          value={meeting.private}
          onChange={(v) => run('edit', meeting.id, { private: v })}
        />
        <span className="grow" />
        {meeting.audio && meeting.status !== 'Processing' && (
          <>
            <Button onClick={() => run('retry', meeting.id)}>
              Reprocess
            </Button>
            <Button icon={Trash2} onClick={() => setConfirm(true)}>
              Remove audio
            </Button>
          </>
        )}
      </div>
      {confirm && (
        <div className="line wrap">
          <p>Permanently remove audio and keep the text?</p>
          <Button
            variant="destructive"
            onClick={() => {
              run('removeAudio', meeting.id)
              setConfirm(false)
            }}
          >
            Remove permanently
          </Button>
          <Button onClick={() => setConfirm(false)}>Cancel</Button>
        </div>
      )}
    </>
  )
}
