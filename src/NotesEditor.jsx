import React, { useState } from 'react'
import { RichTextEditor, RichTextEditorToolbar } from '@astryxdesign/richtext'
import { markdownToEditorStateJSON } from '@astryxdesign/richtext/markdown'
import '@astryxdesign/richtext/richtext.css'

export default function NotesEditor({ initial, ref }) {
  const [value] = useState(() => markdownToEditorStateJSON(initial))
  return (
    <RichTextEditor
      ref={ref}
      label="Notes"
      isLabelHidden
      hasAutoFocus
      hasMarkdownShortcuts
      defaultValue={value}
      placeholder="Write meeting notes…"
      minHeight={160}
      toolbar={<RichTextEditorToolbar />}
    />
  )
}
