const { parentPort, workerData } = require('node:worker_threads')
const ical = require('node-ical')

function attendees(value) {
  return [value]
    .flat()
    .filter(Boolean)
    .map((person) => person.params?.CN || String(person.val ?? person).replace(/^mailto:/i, ''))
}

function parse({ text, from, to }) {
  text = text.trim()
  if (!/^BEGIN:VCALENDAR\s*$/im.test(text) || !/^END:VCALENDAR\s*$/im.test(text)) {
    throw Error('Expected iCalendar data')
  }
  const calendar = ical.sync.parseICS(text)
  const events = []
  if (/^CANCEL$/i.test(calendar.vcalendar?.method)) return events

  for (const base of Object.values(calendar)) {
    if (base.type !== 'VEVENT' || /^CANCELLED$/i.test(base.status) || !base.start) continue
    const range = base.rrule
      ? { from, to, expandOngoing: true }
      : { from: base.start, to: base.end ?? base.start }
    for (const instance of ical.expandRecurringEvent(base, range)) {
      const { event, start, end, summary, isRecurring, isFullDay } = instance
      if (/^CANCELLED$/i.test(event.status)) continue
      const occurrence = isRecurring ? +(event.recurrenceid ?? start) : ''
      events.push({
        key: [base.uid, occurrence],
        title: summary?.val || summary || 'Untitled meeting',
        start: +start,
        end: +end,
        allDay: isFullDay,
        private: /^(PRIVATE|CONFIDENTIAL)$/i.test(event.class || base.class),
        participants: attendees(event.attendee ?? base.attendee),
      })
      if (events.length > 10000) throw Error('Too many calendar events')
    }
  }
  return events
}

parentPort.postMessage(parse(workerData))
