import { lazy, Suspense, type ComponentProps } from 'react'
import { Markdown, type MarkdownComponents, type MarkdownInlinePlugin } from '@astryxdesign/core'
import { call } from '../../shared/bridge'

const MeetingEditor = lazy(() => import('./MeetingEditor'))

const components: MarkdownComponents = {
  image: ({ alt }) => <span>{alt || 'Image'}</span>,
}

export function MeetingMarkdown({ text, seek }: { text: string; seek?: (seconds: number) => void }) {
  const timestamps: MarkdownInlinePlugin[] = [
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

export function MarkdownEditor(props: ComponentProps<typeof MeetingEditor>) {
  return (
    <div className="meeting-editor">
      <Suspense fallback={<p>Loading editor…</p>}>
        <MeetingEditor {...props} />
      </Suspense>
    </div>
  )
}
