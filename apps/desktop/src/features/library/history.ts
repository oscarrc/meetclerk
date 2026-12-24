import type { CalendarEvent, Meeting } from '../../shared/types'

export type HistoryItem = Meeting | CalendarEvent

export function indexMeetings(meetings: Meeting[], events: CalendarEvent[]) {
  const linked = new Map<string, Meeting[]>()
  const saved = meetings.filter((m) => m.status !== 'Recording')
  for (const meeting of saved) {
    if (!meeting.eventId) continue
    const group = linked.get(meeting.eventId) ?? []
    group.push(meeting)
    linked.set(meeting.eventId, group)
  }

  const history: HistoryItem[] = [...saved, ...events.filter((e) => !linked.has(e.id))]
  history.sort((a, b) => b.start - a.start)
  return { linked, saved, history }
}
