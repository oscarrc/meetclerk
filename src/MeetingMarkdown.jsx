import React, { lazy, Suspense, useRef, useState } from 'react'
import { Markdown, TextArea } from '@astryxdesign/core'
import { B, call } from './ui'

const NotesEditor = lazy(() => import('./NotesEditor'))

const components = {
  image: ({ alt }) => <span>{alt || 'Image'}</span>,
}

export function MeetingMarkdown({ text, seek }) {
  const timestamps = [
    {
      pattern: /\[(\d+):([0-5]\d)\]/g,
      render: ([label, minutes, seconds], key) =>
        seek ? (
          <button
            key={key}
            className="stamp"
            onClick={() => seek(Number(minutes) * 60 + Number(seconds))}
          >
            {label}
          </button>
        ) : (
          label
        ),
    },
  ]
  return (
    <div className="meeting-markdown">
      <Markdown
        density="compact"
        components={components}
        inlinePlugins={timestamps}
        headingLevelStart={2}
        onLinkClick={(href) => {
          void call('openLink', href)
          return false
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}

export function MarkdownEditor({ tab, initial, seek, save, cancel }) {
  const notes = useRef(null)
  const [draft, setDraft] = useState(initial)
  const read = () => notes.current?.getMarkdown() ?? draft
  const [preview, setPreview] = useState(false)
  return (
    <div className="markdown-editor">
      <div className="line">
        <B
          size="sm"
          variant={preview ? 'ghost' : 'secondary'}
          aria-pressed={!preview}
          onClick={() => setPreview(false)}
        >
          Write
        </B>
        <B
          size="sm"
          variant={preview ? 'secondary' : 'ghost'}
          aria-pressed={preview}
          onClick={() => {
            setDraft(read())
            setPreview(true)
          }}
        >
          Preview
        </B>
        <span className="grow" />
        <B size="sm" variant="ghost" onClick={cancel}>
          Cancel
        </B>
        <B size="sm" primary onClick={() => save(read())}>
          Save
        </B>
      </div>
      {preview && <MeetingMarkdown text={draft} seek={seek} />}
      {tab === 'Notes' ? (
        <div className="notes-editor" hidden={preview} style={{ minWidth: 0 }}>
          <Suspense fallback={<p>Loading editor…</p>}>
            <NotesEditor initial={initial} ref={notes} />
          </Suspense>
        </div>
      ) : (
        !preview && (
          <TextArea
            label={tab}
            isLabelHidden
            hasAutoFocus
            rows={10}
            value={draft}
            onChange={setDraft}
            placeholder="Use ## for headings, **bold** for emphasis, or - for lists."
          />
        )
      )}
    </div>
  )
}
