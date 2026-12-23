import { useState, type Ref } from 'react'
import { RichTextEditor, RichTextEditorToolbar, type RichTextEditorRef } from '@astryxdesign/richtext'
import { markdownToEditorStateJSON } from '@astryxdesign/richtext/markdown'
import '@astryxdesign/richtext/richtext.css'

interface EditorProps {
  initial: string
  ref: Ref<RichTextEditorRef>
  tab: 'Summary' | 'Notes'
}

export default function MeetingEditor({ initial, ref, tab }: EditorProps) {
  const [value] = useState(() => markdownToEditorStateJSON(initial))
  return (
    <RichTextEditor
      ref={ref}
      label={tab}
      isLabelHidden
      hasAutoFocus
      hasMarkdownShortcuts
      defaultValue={value}
      placeholder={tab === 'Notes' ? 'Write meeting notes…' : 'Write a meeting summary…'}
      minHeight={160}
      toolbar={
        <div className="format-bar">
          <RichTextEditorToolbar />
        </div>
      }
    />
  )
}
