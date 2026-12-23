const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { createCalendar, readCalendar } = require('../desktop/calendar.cjs')

const keyring = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (text) => Buffer.from(text),
  decryptString: (data) => data.toString('utf8'),
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meetclerk-cal-'))
  t.after(() => fs.rmSync(dir, { recursive: true }))
  return dir
}

function ics(entries) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    ...entries.map((lines) => 'BEGIN:VEVENT\n' + lines + '\nEND:VEVENT'),
    'END:VCALENDAR',
  ]
    .join('\n')
    .replaceAll('\n', '\r\n')
}

const meeting = 'UID:daily\nDTSTART:20261223T103000Z\nDTEND:20261223T110000Z\nSUMMARY:Office hours'
test('file import applies DST, reschedules and cancellations without losing occurrence identities', async (t) => {
  const dir = fixture(t)
  const value = path.join(dir, 'board.ics')
  const calendar = createCalendar(dir)
  const year = new Date().getFullYear() + (new Date().getMonth() >= 5 ? 1 : 0)
  const sunday = 31 - new Date(Date.UTC(year, 2, 31)).getUTCDay()
  const date = (offset) =>
    new Date(Date.UTC(year, 2, sunday + offset)).toISOString().slice(0, 10).replaceAll('-', '')
  const series = [
    'UID:sync',
    'DTSTART;TZID=Europe/Madrid:' + date(-1) + 'T100000',
    'DTEND;TZID=Europe/Madrid:' + date(-1) + 'T110000',
    'RRULE:FREQ=DAILY;COUNT=5',
    'EXDATE;TZID=Europe/Madrid:' + date(3) + 'T100000',
    'ATTENDEE;CN=Sam:mailto:s@example.org',
    'ATTENDEE:mailto:p@example.org',
    'CLASS:PRIVATE',
    'SUMMARY:Sync',
  ].join('\n')
  fs.writeFileSync(value, ics([series]))
  const first = await calendar.add({ type: 'file', value })
  await assert.rejects(calendar.add({ type: 'file', value }), /already connected/)
  assert.equal(first.events.length, 4)
  assert.deepEqual(
    first.events.map((e) => new Date(e.start).getUTCHours()),
    [9, 8, 8, 8],
  )
  fs.writeFileSync(
    value,
    ics([
      series,
      'UID:sync\nRECURRENCE-ID;TZID=Europe/Madrid:' + date(1) + 'T100000\nSTATUS:CANCELLED',
      'UID:sync\nRECURRENCE-ID;TZID=Europe/Madrid:' +
        date(2) +
        'T100000\nDTSTART:' +
        date(2) +
        'T150000Z\nDTEND:' +
        date(2) +
        'T160000Z\nSUMMARY:Moved',
      meeting + '\nSTATUS:CANCELLED',
    ]),
  )
  const updated = await calendar.refresh()
  assert.deepEqual(
    updated.events.map((e) => e.title),
    ['Sync', 'Sync', 'Moved'],
  )
  const moved = updated.events[2]
  assert.equal(moved.id, first.events[3].id)
  assert.equal(new Date(moved.start).getUTCHours(), 15)
  assert.equal(moved.end - moved.start, 3600000)
  assert.equal(moved.private, true)
  assert.deepEqual(moved.participants, ['Sam', 'p@example.org'])
  fs.unlinkSync(value)
  const offline = await createCalendar(dir).refresh()
  assert.ok(offline.sources[0].error)
  assert.deepEqual(offline.events, updated.events)
  assert.deepEqual(readCalendar(dir), offline)
  await calendar.remove(first.sources[0].id)
  assert.deepEqual(readCalendar(dir), { sources: [], events: [] })
})

test('Webcal keeps links out of views and disk, caches through outages and accepts an empty feed', async (t) => {
  const dir = fixture(t)
  const value = 'webcal://example.test/PRIVATE_FEED_KEY'
  const calendar = createCalendar(dir, keyring)
  let data = ics([meeting])
  t.mock.method(global, 'fetch', async (url) => {
    assert.equal(url.href, 'https://example.test/PRIVATE_FEED_KEY')
    return new Response(data)
  })
  const snapshot = await calendar.add({ type: 'webcal', value })
  await assert.rejects(calendar.add({ type: 'webcal', value }), /already connected/)
  assert.equal(snapshot.events[0].title, 'Office hours')
  assert.doesNotMatch(JSON.stringify(snapshot), /PRIVATE_FEED_KEY|encrypted/)
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'calendars.json'), 'utf8'), /PRIVATE_FEED_KEY/)
  data = 'Gateway not available'
  const offline = await createCalendar(dir, keyring).refresh()
  assert.ok(offline.sources[0].error)
  assert.deepEqual(offline.events, snapshot.events)
  data = ics([])
  const refreshed = await calendar.refresh()
  assert.equal(refreshed.sources[0].error, undefined)
  assert.deepEqual(refreshed.events, [])
})

test('removing a calendar during refresh cannot restore it', async (t) => {
  const dir = fixture(t)
  const calendar = createCalendar(dir, keyring)
  let respond
  t.mock.method(
    global,
    'fetch',
    () =>
      new Promise((resolve) => {
        respond = resolve
      }),
  )
  const pending = calendar.add({ type: 'webcal', value: 'webcal://example.test/calendar' })
  respond(new Response(ics([meeting])))
  const { sources } = await pending
  const updating = calendar.refresh()
  await calendar.remove(sources[0].id)
  respond(new Response(ics([meeting])))
  await updating
  assert.deepEqual(readCalendar(dir), { sources: [], events: [] })
})

test('a missing keyring keeps Webcal data in memory across refreshes and out of the disk cache', async (t) => {
  const dir = fixture(t)
  const calendar = createCalendar(dir, { isEncryptionAvailable: () => false })
  let data = ics([meeting])
  t.mock.method(global, 'fetch', async () => new Response(data))
  const added = await calendar.add({ type: 'webcal', value: 'webcal://example.test/key' })
  assert.equal(added.sources[0].temporary, true)
  assert.equal(added.events[0].title, 'Office hours')
  data = ics([meeting.replace('Office hours', 'Rescheduled')])
  const refreshed = await calendar.refresh()
  assert.equal(refreshed.events[0].title, 'Rescheduled')
  assert.deepEqual(readCalendar(dir), { sources: [], events: [] })
  await calendar.remove(added.sources[0].id)
  assert.deepEqual(await calendar.list(), { sources: [], events: [] })
})

for (const type of ['google', 'microsoft']) {
  test(
    type + ' desktop sign-in validates state and PKCE, follows pages, renews offline access',
    async (t) => {
      const dir = fixture(t)
      const realFetch = global.fetch
      const google = type === 'google'
      let challenge
      let refreshed = false
      const calendar = createCalendar(dir, keyring, {
        async openExternal(address) {
          const url = new URL(address)
          assert.equal(url.hostname, google ? 'accounts.google.com' : 'login.microsoftonline.com')
          const params = url.searchParams
          assert.equal(params.get('client_id'), 'app-id')
          assert.match(params.get('scope'), google ? /calendar.events.readonly/ : /Calendars.Read/)
          assert.equal(params.get('code_challenge_method'), 'S256')
          challenge = params.get('code_challenge')
          const redirect = new URL(params.get('redirect_uri'))
          assert.equal(redirect.hostname, google ? '127.0.0.1' : 'localhost')
          redirect.hostname = '127.0.0.1'
          redirect.search = '?code=demo&state=wrong'
          assert.equal((await realFetch(redirect)).status, 400)
          redirect.searchParams.set('state', params.get('state'))
          assert.equal((await realFetch(redirect)).status, 200)
        },
      })
      t.mock.method(global, 'fetch', async (address, request) => {
        const url = new URL(address)
        if (request.method === 'POST') {
          const params = request.body
          if (params.get('grant_type') === 'authorization_code') {
            assert.equal(params.get('code'), 'demo')
            assert.equal(
              createHash('sha256').update(params.get('code_verifier')).digest('base64url'),
              challenge,
            )
            return Response.json({ access_token: 'first', refresh_token: 'stored-secret' })
          }
          assert.equal(params.get('refresh_token'), 'stored-secret')
          refreshed = true
          return Response.json({ access_token: 'second' })
        }
        assert.equal(request.headers.Authorization, refreshed ? 'Bearer second' : 'Bearer first')
        const secondPage = url.searchParams.get('pageToken')
        if (google) {
          assert.equal(url.searchParams.get('singleEvents'), 'true')
          return Response.json(
            secondPage
              ? {
                  items: [
                    {
                      id: 'google-id',
                      summary: 'Meeting',
                      start: { dateTime: '2026-01-01T10:00:00+01:00' },
                      end: { dateTime: '2026-01-01T11:00:00+01:00' },
                      attendees: [{ displayName: 'Sam' }],
                      visibility: 'private',
                    },
                  ],
                }
              : { items: [{ status: 'cancelled' }], nextPageToken: 'next' },
          )
        }
        return Response.json(
          secondPage
            ? {
                value: [
                  {
                    id: 'ms-id',
                    subject: 'Meeting',
                    start: { dateTime: '2026-01-01T09:00:00.0000000', timeZone: 'UTC' },
                    end: { dateTime: '2026-01-01T10:00:00.0000000', timeZone: 'UTC' },
                    attendees: [{ emailAddress: { name: 'Sam' } }],
                    sensitivity: 'private',
                  },
                ],
              }
            : {
                value: [{ isCancelled: true }],
                '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/calendarView?pageToken=next',
              },
        )
      })
      const snapshot = await calendar.add({ type, value: 'app-id' })
      assert.equal(snapshot.events.length, 1)
      assert.equal(snapshot.events[0].start, Date.parse('2026-01-01T09:00:00Z'))
      assert.equal(snapshot.events[0].private, true)
      assert.deepEqual(snapshot.events[0].participants, ['Sam'])
      assert.doesNotMatch(JSON.stringify(snapshot), /stored-secret|encrypted/)
      assert.deepEqual(await createCalendar(dir, keyring).refresh(), snapshot)
      assert.equal(refreshed, true)
    },
  )
}
