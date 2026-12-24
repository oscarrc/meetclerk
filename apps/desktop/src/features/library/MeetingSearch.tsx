import { useMemo } from 'react'
import { CommandPalette } from '@astryxdesign/core'
import { call } from '../../shared/bridge'
import { date, time } from '../../shared/format'
import type { Meeting } from '../../shared/types'

interface SearchProps {
  meetings: Meeting[]
  missingModel: boolean
  show: (id: string, position?: number) => void
  close: () => void
}

export function MeetingSearch({ meetings, show, close, missingModel }: SearchProps) {
  const source = useMemo(() => {
    const library = new Map(meetings.map((m) => [m.id, m]))
    return {
      bootstrap: () => [],
      async search(query: string) {
        const matches = await call('search', query.trim())
        return matches.flatMap((hit) => {
          const m = library.get(hit.id)
          if (!m) return []
          const passage = hit.start == null ? undefined : m.segments.find((s) => s.start === hit.start)
          return {
            id: JSON.stringify([m.id, hit.start]),
            label: m.title,
            text: passage?.text || m.excerpt,
            when: date(m.start) + ' · ' + time(m.start),
            auxiliaryData: { group: hit.related ? 'Related meetings' : 'Matches' },
          }
        })
      },
    }
  }, [meetings])
  return (
    <CommandPalette
      isOpen
      label="Search meetings"
      className="meeting-search"
      searchSource={source}
      onOpenChange={(open) => {
        if (!open) close()
      }}
      onValueChange={(value) => {
        if (!value) return
        const hit: unknown = JSON.parse(value)
        if (Array.isArray(hit) && typeof hit[0] === 'string') {
          show(hit[0], typeof hit[1] === 'number' ? hit[1] : undefined)
        }
      }}
      emptySearchText={
        missingModel
          ? 'No keyword matches. Add semantic search in Settings → Local models.'
          : 'No matching meetings'
      }
      renderItem={(item) => (
        <div className="result">
          <div className="line">
            <strong className="grow">{item.label}</strong>
            <small>{item.when}</small>
          </div>
          {item.text && <small>{item.text}</small>}
        </div>
      )}
    />
  )
}
