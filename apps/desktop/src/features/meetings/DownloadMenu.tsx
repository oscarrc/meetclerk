import { DropdownMenu } from '@astryxdesign/core'
import { type LucideIcon, AudioLines, Download, FileText, SquarePen } from 'lucide-react'
import { ExpandingButton } from '../../components/ExpandingButton'
import type { ExportFormat, Meeting, Run } from '../../shared/types'

export function DownloadMenu({ meeting, run }: { meeting: Meeting; run: Run }) {
  const options: [ExportFormat, string, string, LucideIcon][] = [
    ['md', 'Full meeting', 'MD', FileText],
    ['summary', 'Summary', 'MD', FileText],
    ['txt', 'Transcript', 'TXT', FileText],
    ['notes', 'Notes', 'MD', SquarePen],
  ]
  if (meeting.audio) options.push(['wav', 'Recording', 'WAV', AudioLines])
  return (
    <DropdownMenu
      className="download-menu"
      alignment="end"
      menuWidth={230}
      renderTrigger={(props) => <ExpandingButton {...props} glyph={Download} label="Download" />}
      items={options.map(([id, label, ext, Icon]) => ({
        id,
        label,
        icon: <Icon size={16} />,
        endContent: <small>{ext}</small>,
        isDisabled:
          id === 'txt'
            ? !meeting.segments.length
            : (id === 'summary' || id === 'notes') && !meeting[id]?.trim(),
        onClick: () => run('export', meeting.id, id),
      }))}
    />
  )
}
