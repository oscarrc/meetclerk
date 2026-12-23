import React, { useMemo } from 'react'
import { CommandPalette } from '@astryxdesign/core'
import { call, date, time } from './ui'

export function MeetingSearch({ meetings, show, close }) {
  const source = useMemo(() => {
    const library = new Map(meetings.map((m) => [m.id, m]))
    return {
      bootstrap: () => [],
      async search(query) {
        const matches = await call('search', query.trim())
        return matches
          .filter((hit) => library.has(hit.id))
          .map((hit) => {
            const m = library.get(hit.id)
            const passage = hit.start != null && m.segments.find((s) => s.start === hit.start)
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
        if (value) show(...JSON.parse(value))
      }}
      emptySearchText="No matching meetings"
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
