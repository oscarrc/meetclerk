import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { indexMeetings } from '../src/features/library/history.ts'
import type { CalendarEvent, Meeting } from '../src/shared/types.ts'

const event: CalendarEvent = {
  id: 'friday',
  sourceId: 'work',
  title: 'Review',
  start: 100,
  end: 200,
  participants: [],
  allDay: false,
  private: false,
}
const first: Meeting = {
  ...event,
  eventId: event.id,
  id: 'part-one',
  start: 110,
  status: 'Notes only',
  test: false,
  pending: false,
  audio: false,
  duration: 30,
  notes: '',
  summary: '',
  excerpt: '',
  segments: [],
}
const second = { ...first, id: 'part-two', start: 150, status: 'Ready', audio: true }

test('a calendar occurrence reappears after its last saved meeting is deleted', () => {
  const events = [event, { ...event, id: 'saturday', start: 300, end: 400 }]
  const both = indexMeetings([second, first], events)
  assert.deepEqual(
    both.history.map((item) => item.id),
    ['saturday', 'part-two', 'part-one'],
  )
  assert.deepEqual(both.linked.get('friday'), [second, first])
  assert.deepEqual(indexMeetings([first], events).history, [events[1], first])
  const deleted = indexMeetings([], events)
  assert.deepEqual(deleted.history, [events[1], event])
  assert.equal(deleted.saved.length, 0)
  assert.equal(deleted.linked.size, 0)
})

test('title matches do not merge quick recordings or hide unrelated events', () => {
  const quick = { ...first, eventId: undefined }
  const active = { ...second, status: 'Recording' }
  assert.deepEqual(indexMeetings([quick, active], [event]).history, [quick, event])
  assert.deepEqual(indexMeetings([first], []).history, [first])
})
